package com.kuhy.ksiegowosc_app

import android.Manifest
import android.accounts.Account
import android.app.Activity
import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import org.json.JSONArray
import java.time.LocalDate
import java.time.ZoneOffset

/** One all-day event of the calendar: `id` is stable from load to load; `first` and `last` are both included. */
data class CalEvent(val id: String, val title: String, val first: LocalDate, val last: LocalDate, val text: String)

/**
 * The app's calendar (lib/phone_calendar.dart): its events in the phone's Google calendar, so Google Calendar shows
 * them everywhere (CalendarSync says where). "sync" {events} makes the calendar hold exactly those
 * events (JSON [{id, title, start, end, text}], days yyyy-mm-dd): a new id is added, a known one is changed, one that
 * is gone is deleted. It asks once for the right to change calendars; until it is given the events wait and go in
 * as soon as it is (MainActivity passes the answer to [onPermission]). Answers true once they are in.
 */
class PhoneCalendarChannel(private val activity: Activity) : MethodChannel.MethodCallHandler {
    private var waiting: Pair<List<CalEvent>, MethodChannel.Result>? = null

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        if (call.method != "sync") return result.notImplemented()
        val events = parse(call.argument<String>("events") ?: "[]")
            ?: return result.error("bad_events", "events are not a list", null)
        if (granted(activity)) return result.success(CalendarSync.write(activity, events))
        waiting?.second?.success(false)
        waiting = events to result
        ActivityCompat.requestPermissions(activity, PERMISSIONS, REQUEST)
    }

    /** The answer to the question above. */
    fun onPermission(requestCode: Int) {
        if (requestCode != REQUEST) return
        val (events, result) = waiting ?: return
        waiting = null
        result.success(granted(activity) && CalendarSync.write(activity, events))
    }

    companion object {
        const val REQUEST = 8
        val PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)

        fun granted(c: Context) = PERMISSIONS.all {
            ContextCompat.checkSelfPermission(c, it) == PackageManager.PERMISSION_GRANTED
        }

        /** The list; a bad event is left out, a text that is no list gives null. */
        fun parse(json: String): List<CalEvent>? {
            val a = runCatching { JSONArray(json) }.getOrNull() ?: return null
            return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.mapNotNull { o ->
                runCatching {
                    val first = LocalDate.parse(o.getString("start"))
                    val last = LocalDate.parse(o.optString("end", o.getString("start")))
                    CalEvent(o.getString("id"), o.getString("title"), first, maxOf(first, last), o.optString("text"))
                }.getOrNull()
            }
        }
    }
}

/**
 * Where the events go. With a Google account on the phone: into its own calendar (the one it owns), as any app adds
 * an event, so Android sends them to Google and Google Calendar shows them on the web and each device too; each one
 * carries a last line "ksiegowosc-id: <id>" in its text, by which the app finds its own again (an app may not set the
 * sync id of a Google event), and the app's calendar on the phone goes, so nothing shows twice. With no Google
 * account: in the app's own calendar on the phone only ([NAME], no account).
 */
object CalendarSync {
    const val NAME = "Ksiegowosc"
    const val GOOGLE = "com.google"
    const val MARK = "ksiegowosc-id: "
    private val ACCOUNT = Account(NAME, CalendarContract.ACCOUNT_TYPE_LOCAL)

    /** Writes through the sync-adapter door: the only one that may make a calendar and set an event's own id. */
    private fun door(uri: Uri): Uri = uri.buildUpon()
        .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
        .appendQueryParameter(Calendars.ACCOUNT_NAME, ACCOUNT.name)
        .appendQueryParameter(Calendars.ACCOUNT_TYPE, ACCOUNT.type)
        .build()

    private val mine = "${Calendars.ACCOUNT_NAME}=? AND ${Calendars.ACCOUNT_TYPE}=?"

    /** The Google account's own calendar (its owner is the account; the first one, with two accounts), or null. */
    fun googleId(c: Context): Long? = c.contentResolver.query(
        Calendars.CONTENT_URI, arrayOf(Calendars._ID),
        "${Calendars.ACCOUNT_TYPE}=? AND ${Calendars.OWNER_ACCOUNT}=${Calendars.ACCOUNT_NAME}", arrayOf(GOOGLE),
        "${Calendars._ID} ASC",
    )?.use { if (it.moveToFirst()) it.getLong(0) else null }

    /** The app's calendar on the phone; made on the first call. */
    fun calendarId(c: Context): Long? {
        c.contentResolver.query(Calendars.CONTENT_URI, arrayOf(Calendars._ID), mine, arrayOf(ACCOUNT.name, ACCOUNT.type), null)
            ?.use { if (it.moveToFirst()) return it.getLong(0) }
        val v = ContentValues().apply {
            put(Calendars.ACCOUNT_NAME, ACCOUNT.name)
            put(Calendars.ACCOUNT_TYPE, ACCOUNT.type)
            put(Calendars.NAME, NAME)
            put(Calendars.CALENDAR_DISPLAY_NAME, "Księgowość: do zrobienia")
            put(Calendars.CALENDAR_COLOR, 0xFFC08A2B.toInt())
            put(Calendars.CALENDAR_ACCESS_LEVEL, Calendars.CAL_ACCESS_OWNER)
            put(Calendars.OWNER_ACCOUNT, ACCOUNT.name)
            put(Calendars.CALENDAR_TIME_ZONE, "UTC")
            put(Calendars.VISIBLE, 1)
            put(Calendars.SYNC_EVENTS, 1)
        }
        return c.contentResolver.insert(door(Calendars.CONTENT_URI), v)?.let { ContentUris.parseId(it) }
    }

    private fun millis(d: LocalDate) = d.atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli()

    /** All-day, by the calendar's rule: the day UTC starts it, the day after the last one ends it. In Google's
     *  calendar the id goes in the text; in the app's own, in the sync id. */
    private fun values(cal: Long, e: CalEvent, google: Boolean) = ContentValues().apply {
        put(Events.CALENDAR_ID, cal)
        if (google) put(Events.DESCRIPTION, "${e.text}\n\n$MARK${e.id}")
        else { put(Events._SYNC_ID, e.id); put(Events.DESCRIPTION, e.text) }
        put(Events.TITLE, e.title)
        put(Events.ALL_DAY, 1)
        put(Events.EVENT_TIMEZONE, "UTC")
        put(Events.DTSTART, millis(e.first))
        put(Events.DTEND, millis(e.last.plusDays(1)))
        put(Events.HAS_ALARM, 0)
    }

    /** The id in an event's text: its line after [MARK]. */
    fun idOf(text: String?): String? = text?.lineSequence()?.lastOrNull { it.startsWith(MARK) }?.removePrefix(MARK)

    /** Makes the calendar hold exactly [events] of the app; false when Android would not give a calendar. */
    fun write(c: Context, events: List<CalEvent>): Boolean = runCatching {
        val google = googleId(c)
        if (google != null) c.contentResolver.delete(door(Calendars.CONTENT_URI), mine, arrayOf(ACCOUNT.name, ACCOUNT.type))
        val cal = google ?: calendarId(c) ?: return false
        sync(c, cal, events, google != null)
    }.getOrDefault(false)

    private fun sync(c: Context, cal: Long, events: List<CalEvent>, google: Boolean): Boolean {
        val r = c.contentResolver
        fun at(row: Long): Uri = ContentUris.withAppendedId(Events.CONTENT_URI, row).let { if (google) it else door(it) }
        val known = HashMap<String, Long>()
        val (cols, where, args) = if (google) {
            Triple(arrayOf(Events._ID, Events.DESCRIPTION),
                "${Events.CALENDAR_ID}=? AND ${Events.DELETED}=0 AND ${Events.DESCRIPTION} LIKE ?", arrayOf("$cal", "%$MARK%"))
        } else {
            Triple(arrayOf(Events._ID, Events._SYNC_ID), "${Events.CALENDAR_ID}=?", arrayOf("$cal"))
        }
        r.query(Events.CONTENT_URI, cols, where, args, null)?.use {
            while (it.moveToNext()) {
                val id = if (google) idOf(it.getString(1)) else it.getString(1)
                known[id ?: ""] = it.getLong(0)
            }
        }
        val wanted = events.associateBy { it.id }
        for ((id, row) in known) if (id !in wanted) r.delete(at(row), null, null)
        for (e in wanted.values) {
            val row = known[e.id]
            if (row == null) r.insert(if (google) Events.CONTENT_URI else door(Events.CONTENT_URI), values(cal, e, google))
            else r.update(at(row), values(cal, e, google), null, null)
        }
        return true
    }
}
