package com.kuhy.ksiegowosc_app

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.kuhy.calendar_handoff.TodaysTasks
import org.json.JSONArray
import java.time.LocalDate
import java.util.concurrent.TimeUnit

// Notes with the PC off (docs/offline.md): the app hands Android what is due, from its copy of the PC's answers
// (lib/push.dart keepDue). LocalCheck runs every 6 hours, with or without a network; when no note check (NoteCheck)
// has reached the server for 20 hours, it shows those lines itself, once a day, marked TODAY / LATE as the PC's own note
// is (remind.ts, plan-notes.ts). As there, it names only what the Tasks app has for today, and what is due today or late.

/** The lines from the app, the last time the server answered a note check, the last day a note of ours showed. */
object LocalStore {
    private fun prefs(c: Context) = c.getSharedPreferences("notes", Context.MODE_PRIVATE)

    fun rows(c: Context): String = prefs(c).getString("local", null) ?: "[]"
    fun ok(c: Context): Long = prefs(c).getLong("ok", 0)
    fun day(c: Context): String? = prefs(c).getString("local_day", null)
    fun setRows(c: Context, v: String) = prefs(c).edit().putString("local", v).apply()
    fun setOk(c: Context, v: Long) = prefs(c).edit().putLong("ok", v).apply()
    fun setDay(c: Context, v: String) = prefs(c).edit().putString("local_day", v).apply()
}

/** One schedule, kept across restarts of the phone: a second start keeps the first. */
object LocalSchedule {
    const val WORK = "note_local"

    fun start(c: Context) {
        val req = PeriodicWorkRequestBuilder<LocalCheck>(6, TimeUnit.HOURS).build()
        WorkManager.getInstance(c).enqueueUniquePeriodicWork(WORK, ExistingPeriodicWorkPolicy.KEEP, req)
    }
}

class LocalCheck(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        check(applicationContext, System.currentTimeMillis(), LocalDate.now())
        return Result.success()
    }

    companion object {
        /** The server's note counts for this long after a check reached it. */
        const val QUIET = 20 * 60 * 60 * 1000L
        const val TITLE = "Offline"

        /** Each row whose key is one of [tasks] (what the Tasks app has for today), and each due today or late, by its
         *  day: "TODAY 2026-12-20 ZUS 11/2026 1 234,56 zł". Rows are JSON [{key, from, due, line}], from and due
         *  yyyy-mm-dd or null; a bad row or list gives nothing. */
        fun lines(rows: String, today: LocalDate, tasks: Set<String>): List<String> {
            val a = runCatching { JSONArray(rows) }.getOrNull() ?: return emptyList()
            val now = today.toString()
            val tomorrow = today.plusDays(1).toString()
            fun day(o: org.json.JSONObject, k: String) = if (o.isNull(k)) null else o.optString(k).ifEmpty { null }
            return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.mapNotNull { o ->
                val line = o.optString("line").ifEmpty { return@mapNotNull null }
                val due = day(o, "due")
                val from = day(o, "from")
                if ((due ?: "9") > now && o.optString("key") !in tasks) return@mapNotNull null
                val mark = when {
                    due == null -> ""
                    due < now -> "LATE "
                    due == now -> "TODAY "
                    due == tomorrow -> "TOMORROW "
                    else -> ""
                }
                val on = due ?: from ?: now
                on to "$mark$on $line"
            }.sortedBy { it.first }.map { it.second }
        }

        /** The keys of what the Tasks app has for today; none when it can't tell. */
        fun todays(c: Context): Set<String> = TodaysTasks.of(c).orEmpty().map { it.id }.toSet()

        /** Shows the note when the server has been quiet for [QUIET] and none of ours showed [today]; true if shown. */
        fun check(c: Context, now: Long, today: LocalDate, tasks: (Context) -> Set<String> = ::todays): Boolean {
            if (now - LocalStore.ok(c) < QUIET || LocalStore.day(c) == today.toString()) return false
            val lines = lines(LocalStore.rows(c), today, tasks(c))
            if (lines.isEmpty()) return false
            val urgent = lines.any { it.startsWith("LATE ") || it.startsWith("TODAY ") || it.startsWith("TOMORROW ") }
            val body = (lines + "Z kopii na telefonie: sprawdź, gdy komputer odpowie.").joinToString("\n")
            if (!Notes.show(c, TITLE, body, urgent)) return false
            LocalStore.setDay(c, today.toString())
            return true
        }
    }
}
