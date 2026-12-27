package com.kuhy.ksiegowosc_app

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

// Phone notes (docs/push.md): the app fetches the PC's note itself, with no push service and no other app.
// The PC's daily `remind` keeps its note on the server. Every few hours, when there is a network, Android's
// WorkManager runs NoteCheck: it asks GET /api/note with this phone's own key and shows a note it has not shown yet.
// WorkManager keeps the schedule across restarts of the phone; the app need not be open. The same run then brings the
// owner's calendar up to date (CalendarCheck.kt).

/** What the check needs, kept in the app's private storage: the server, the phone's key, the last note shown. */
object NoteStore {
    private fun prefs(c: Context) = c.getSharedPreferences("notes", Context.MODE_PRIVATE)

    fun base(c: Context): String? = prefs(c).getString("base", null)
    fun key(c: Context): String? = prefs(c).getString("key", null)
    fun shown(c: Context): String? = prefs(c).getString("shown", null)
    /** Whether the app was signed in at its last start; true on a phone whose app has not said it yet. */
    fun signedIn(c: Context): Boolean = prefs(c).getBoolean("signed_in", true)
    fun setSignedIn(c: Context, v: Boolean) = prefs(c).edit().putBoolean("signed_in", v).apply()
    fun setBase(c: Context, v: String) = prefs(c).edit().putString("base", v).apply()
    fun setKey(c: Context, v: String) = prefs(c).edit().putString("key", v).apply()
    fun setShown(c: Context, v: String) = prefs(c).edit().putString("shown", v).apply()
    fun clearKey(c: Context) = prefs(c).edit().remove("key").apply()
    fun clear(c: Context) = prefs(c).edit().clear().apply()
}

/** The check every 3 hours (Android may run it later to save battery), only with a network. One schedule: a second
 *  start keeps the first, and adds one check at once. */
object NoteSchedule {
    const val WORK = "note_check"
    const val NOW = "note_check_now"

    /** Marks the check at a start of the app. */
    const val APP_OPEN = "app_open"

    fun start(c: Context) {
        val req = PeriodicWorkRequestBuilder<NoteCheck>(3, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
        // One check now too, at each start of the app: WorkManager skips a run of the periodic check before its
        // 3 hours are up, so a note kept since the last check shows when you open the app.
        now(c, appOpen = true)
    }

    /** One check as soon as there is a network. With the app shut it brings the calendar up to date too. */
    fun now(c: Context, appOpen: Boolean) {
        val req = OneTimeWorkRequestBuilder<NoteCheck>()
            .setInputData(workDataOf(APP_OPEN to appOpen))
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(c).enqueueUniqueWork(NOW, ExistingWorkPolicy.REPLACE, req)
    }
}

/** The app was updated, and is shut: one whole check now, so what the new version writes to the calendar is there
 *  without the app being opened. A phone with no key yet has nothing to ask. */
class UpdatedReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        if (i.action == Intent.ACTION_MY_PACKAGE_REPLACED && NoteStore.key(c) != null) NoteSchedule.now(c, appOpen = false)
    }
}

/** A GET with the phone's key: the status and, on 200, the body. */
typealias NoteGet = (url: String, key: String) -> Pair<Int, String>

fun httpGet(url: String, key: String): Pair<Int, String> {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 15_000
    conn.readTimeout = 15_000
    conn.setRequestProperty("Authorization", "Bearer $key")
    try {
        val code = conn.responseCode
        return code to if (code == 200) conn.inputStream.bufferedReader().use { it.readText() } else ""
    } finally {
        conn.disconnect()
    }
}

class NoteCheck(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val note = check(applicationContext, ::httpGet)
        // The open app hands its events to the calendar itself (lib/push.dart keepDue).
        if (note != Result.success() || inputData.getBoolean(NoteSchedule.APP_OPEN, false)) return note
        return CalendarCheck.check(applicationContext, ::httpGet)
    }

    companion object {
        /** The only paths a note's button may POST (the server's routes for the phone's key). */
        const val ACT = "/api/note/act/"

        /** No server or key yet: nothing to do. 401: the key is gone (the next sign-in gets a new one). Another
         *  error or no network: try again later. A note shows once; with notes turned off it waits for the next check. */
        fun check(c: Context, get: NoteGet): Result {
            val base = NoteStore.base(c)
            val key = NoteStore.key(c)
            if (base == null || key == null) return Result.success()
            val (status, body) = try {
                get("${base.trimEnd('/')}/api/note", key)
            } catch (_: IOException) {
                return Result.retry()
            }
            if (status == 401) {
                NoteStore.clearKey(c)
                return Result.success()
            }
            if (status != 200) return Result.retry()
        LocalStore.setOk(c, System.currentTimeMillis())
            val n = runCatching { JSONObject(body).optJSONObject("note") }.getOrNull() ?: return Result.success()
            val id = n.optString("id")
            if (id.isEmpty() || id == NoteStore.shown(c)) return Result.success()
            val acts = n.optJSONArray("actions")?.let { a -> (0 until a.length()).mapNotNull { a.optJSONObject(it) } }.orEmpty()
                .map { it.optString("label") to it.optString("path") }.filter { it.first.isNotEmpty() && it.second.startsWith(ACT) }
            if (Notes.show(c, n.optString("title", "Księgowość"), n.optString("body"), n.optBoolean("urgent"), acts)) NoteStore.setShown(c, id)
            return Result.success()
        }
    }
}

/** A POST of {} with the phone's key: the status and the body, also of an error. */
fun httpPost(url: String, key: String): Pair<Int, String> {
    val conn = URL(url).openConnection() as HttpURLConnection
    conn.connectTimeout = 15_000
    conn.readTimeout = 60_000 // signing and sending the mail takes a few seconds
    conn.requestMethod = "POST"
    conn.doOutput = true
    conn.setRequestProperty("Authorization", "Bearer $key")
    conn.setRequestProperty("Content-Type", "application/json")
    try {
        conn.outputStream.use { it.write("{}".toByteArray()) }
        val code = conn.responseCode
        return code to ((if (code < 400) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: "")
    } finally {
        conn.disconnect()
    }
}

/** A note's button ("Podpisz i wyślij spis"): Android asks to unlock the phone first, then this POSTs the button's
 *  path with the phone's key, off the main thread, and the note shows the server's answer. When it did not go,
 *  the button stays for another try. */
class NoteActReceiver(private val post: NoteGet = ::httpPost) : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val path = i.getStringExtra(PATH) ?: return
        val label = i.getStringExtra(LABEL).orEmpty()
        val done = goAsync()
        thread {
            try {
                act(c.applicationContext, label, path, post)
            } finally {
                done?.finish()
            }
        }
    }

    companion object {
        const val PATH = "path"
        const val LABEL = "label"

        fun act(c: Context, label: String, path: String, post: NoteGet) {
            val base = NoteStore.base(c)
            val key = NoteStore.key(c)
            val (ok, said) = if (base == null || key == null) false to "Zaloguj się w aplikacji, a potem spróbuj jeszcze raz." else try {
                val (code, body) = post("${base.trimEnd('/')}$path", key)
                val j = runCatching { JSONObject(body) }.getOrNull()
                (code == 200) to (j?.optString("said")?.ifEmpty { null } ?: j?.optString("error")?.ifEmpty { null } ?: "Serwer odpowiedział $code.")
            } catch (_: IOException) {
                false to "Brak połączenia z komputerem: spróbuj jeszcze raz."
            }
            Notes.show(c, "Księgowość", said, !ok, if (ok) emptyList() else listOf(label to path))
        }
    }
}

/** lib/push.dart's calls: "start" {base, signedIn} keeps both, asks once for the right to show notes, and says whether
 *  this phone has its key (then the check is scheduled); "key" {key} keeps the key the server gave and schedules;
 *  "local" {rows} keeps what is due for the note with the PC off (LocalNotes.kt) and schedules its check. */
class NoteChannel(
    private val activity: Activity,
    private val schedule: (Context) -> Unit = NoteSchedule::start,
    private val local: (Context) -> Unit = LocalSchedule::start,
) : MethodChannel.MethodCallHandler {
    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "start" -> {
                askPermission()
                call.argument<String>("base")?.let { NoteStore.setBase(activity, it) }
                call.argument<Boolean>("signedIn")?.let { NoteStore.setSignedIn(activity, it) }
                val has = NoteStore.key(activity) != null
                if (has) schedule(activity)
                result.success(has)
            }
            "key" -> {
                val key = call.argument<String>("key") ?: return result.error("no_key", "no key", null)
                NoteStore.setKey(activity, key)
                schedule(activity)
                result.success(null)
            }
            "local" -> {
                LocalStore.setRows(activity, call.argument<String>("rows") ?: "[]")
                local(activity)
                result.success(null)
            }
            else -> result.notImplemented()
        }
    }

    private fun askPermission() {
        val perm = Manifest.permission.POST_NOTIFICATIONS
        if (ContextCompat.checkSelfPermission(activity, perm) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(activity, arrayOf(perm), PERMISSION_REQUEST)
        }
    }

    companion object {
        const val PERMISSION_REQUEST = 7
    }
}

/** The note itself: one at a time (the newest replaces the last), a tap opens the app; each action (label to path)
 *  is a button for NoteActReceiver, which wants the phone unlocked. */
object Notes {
    const val CHANNEL = "due_v1"
    const val URGENT = "urgent_v1"
    const val ID = 1

    /** False when the user turned notes off (or refused the permission): nothing is shown then. */
    @SuppressLint("MissingPermission") // areNotificationsEnabled is false without the permission
    fun show(context: Context, title: String, body: String, urgent: Boolean, actions: List<Pair<String, String>> = emptyList()): Boolean {
        val nm = NotificationManagerCompat.from(context)
        if (!nm.areNotificationsEnabled()) return false
        nm.createNotificationChannelsCompat(
            listOf(
                NotificationChannelCompat.Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_DEFAULT).setName("Terminy").build(),
                NotificationChannelCompat.Builder(URGENT, NotificationManagerCompat.IMPORTANCE_HIGH).setName("Pilne terminy").build(),
            ),
        )
        val open = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        val note = NotificationCompat.Builder(context, if (urgent) URGENT else CHANNEL)
            .setSmallIcon(R.drawable.ic_note)
            .setContentTitle(title)
            .setContentText(body.lineSequence().first())
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(open)
            .setAutoCancel(true)
        actions.forEachIndexed { i, (label, path) ->
            val act = PendingIntent.getBroadcast(
                context, i + 1,
                Intent(context, NoteActReceiver::class.java).putExtra(NoteActReceiver.PATH, path).putExtra(NoteActReceiver.LABEL, label),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
            )
            note.addAction(NotificationCompat.Action.Builder(0, label, act).setAuthenticationRequired(true).build())
        }
        nm.notify(ID, note.build())
        return true
    }
}
