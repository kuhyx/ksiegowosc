package com.kuhy.ksiegowosc_app

import android.content.Context
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.work.ListenableWorker.Result
import io.flutter.FlutterInjector
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.embedding.engine.dart.DartExecutor
import io.flutter.plugin.common.MethodChannel
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/** The owner's calendar kept up to date with the app shut (docs/push.md): after the note, NoteCheck asks what is due
 *  and gives it to the app's own Dart code (lib/phone_calendar.dart calendarJob), run with no screen. So the events
 *  are made in one place, and a run here and an open app write the same ones. */
object CalendarCheck {
    const val PATH = "/api/note/calendar"
    const val CHANNEL = "ksiegowosc/calendar_job"
    const val LIBRARY = "package:ksiegowosc_app/phone_calendar.dart"
    const val ENTRY = "calendarJob"
    private const val CALENDAR = "content://com.kuhy.google_calendar_client.keep"
    private const val PAUSE_MS = 2_000L
    private const val TRIES = 30

    /** Signed out: the calendar stays empty. No network or an error: again later. A server with no such list (404),
     *  or a phone with no calendar app: nothing to do. */
    fun check(
        c: Context,
        get: NoteGet,
        state: (Context) -> Bundle? = ::calendarState,
        pause: Long = PAUSE_MS,
        hand: (Context, String) -> Boolean = ::handOver,
    ): Result {
        val base = NoteStore.base(c)
        val key = NoteStore.key(c)
        if (base == null || key == null || !NoteStore.signedIn(c)) return Result.success()
        val (status, body) = try {
            get("${base.trimEnd('/')}$PATH", key)
        } catch (_: IOException) {
            return Result.retry()
        }
        if (status == 401 || status == 404) return Result.success()
        if (status != 200) return Result.retry()
        // Signed out while the server answered: hand over nothing.
        if (!NoteStore.signedIn(c) || !runCatching { JSONObject(body).has("due") }.getOrDefault(false)) return Result.success()
        val since = System.currentTimeMillis()
        if (hand(c, body)) {
            val sent = howItWent(since, pause) { state(c) } ?: return Result.success()
            // Only for the server's log, so no reason to do it all again.
            runCatching { get("${base.trimEnd('/')}$PATH/sent?$sent", key) }
        }
        return Result.success()
    }

    /** The calendar app has the events, and brings them to Google in a run of its own right after. Waits for that run
     *  and gives its numbers as a query; ran=0: none came yet. Null: the calendar app is too old to say. */
    private fun howItWent(since: Long, pause: Long, state: () -> Bundle?): String? {
        var s = state() ?: return null
        for (i in 1..TRIES) {
            if (s.getLong("at") >= since) break
            Thread.sleep(pause)
            s = state() ?: return null
        }
        val ran = if (s.getLong("at") >= since) 1 else 0
        val signedIn = if (s.getBoolean("signedIn")) 1 else 0
        return "ran=$ran&signedIn=$signedIn&waiting=${s.getInt("waiting")}&left=${s.getInt("left")}&notices=${s.getInt("notices")}"
    }

    /** What the calendar app says of its last run (KeepEventsProvider.kt there): numbers, no events. */
    private fun calendarState(c: Context): Bundle? =
        runCatching { c.contentResolver.call(Uri.parse(CALENDAR), "state", null, null) }.getOrNull()

    /** Runs calendarJob in an engine of its own and waits for it, a minute at most: Android may have to start the
     *  calendar app first. True once that app has the events. Not for the main thread, which the engine needs. */
    fun handOver(c: Context, lists: String): Boolean {
        val main = Handler(Looper.getMainLooper())
        val done = CountDownLatch(1)
        val kept = AtomicBoolean()
        var engine: FlutterEngine? = null // only the main thread touches it
        main.post {
            val e = FlutterEngine(c).also { engine = it }
            MethodChannel(e.dartExecutor.binaryMessenger, CHANNEL).setMethodCallHandler { call, result ->
                when (call.method) {
                    "lists" -> result.success(lists)
                    "done" -> {
                        kept.set(call.arguments == true)
                        result.success(null)
                        done.countDown()
                    }
                    else -> result.notImplemented()
                }
            }
            val bundle = FlutterInjector.instance().flutterLoader().findAppBundlePath()
            e.dartExecutor.executeDartEntrypoint(DartExecutor.DartEntrypoint(bundle, LIBRARY, ENTRY))
        }
        done.await(1, TimeUnit.MINUTES)
        main.post { engine?.destroy() }
        return kept.get()
    }
}
