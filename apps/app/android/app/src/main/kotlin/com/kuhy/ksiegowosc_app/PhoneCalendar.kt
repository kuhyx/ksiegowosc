package com.kuhy.ksiegowosc_app

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import androidx.core.content.ContextCompat
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * Takes out what versions before 0.1.4 wrote into the phone's calendars: the events now go to the owner's own calendar
 * app (lib/phone_calendar.dart). "clear" answers true once nothing of them is left. It adds nothing and asks for
 * nothing: a phone that never gave the right to change calendars has none of them.
 */
class PhoneCalendarChannel(private val context: Context) : MethodChannel.MethodCallHandler {
    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        if (call.method != "clear") return result.notImplemented()
        result.success(!granted(context) || OldEvents.clear(context))
    }

    companion object {
        val PERMISSIONS = arrayOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)

        fun granted(c: Context) = PERMISSIONS.all {
            ContextCompat.checkSelfPermission(c, it) == PackageManager.PERMISSION_GRANTED
        }
    }
}

/**
 * The events of old versions. With a Google account on the phone they are in its calendar, each with a line
 * "ksiegowosc-id: <id>" in its text; with none, in a calendar of the app's own ([NAME], no account).
 */
object OldEvents {
    const val NAME = "Ksiegowosc"
    const val MARK = "ksiegowosc-id: "

    /** The sync-adapter door: only through it does a calendar with no account go for good. */
    private val own: Uri = Calendars.CONTENT_URI.buildUpon()
        .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
        .appendQueryParameter(Calendars.ACCOUNT_NAME, NAME)
        .appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
        .build()

    /** Whether an event's text has the app's line: a [MARK] inside another line is not the app's. */
    fun isMine(text: String?): Boolean = text?.lineSequence()?.any { it.startsWith(MARK) } ?: false

    /** False when the phone's calendar store fails; the next load tries again. */
    fun clear(c: Context): Boolean = runCatching {
        val r = c.contentResolver
        r.delete(own, "${Calendars.ACCOUNT_NAME}=? AND ${Calendars.ACCOUNT_TYPE}=?", arrayOf(NAME, CalendarContract.ACCOUNT_TYPE_LOCAL))
        val rows = mutableListOf<Long>()
        r.query(
            Events.CONTENT_URI, arrayOf(Events._ID, Events.DESCRIPTION),
            "${Events.DELETED}=0 AND ${Events.DESCRIPTION} LIKE ?", arrayOf("%$MARK%"), null,
        )?.use { while (it.moveToNext()) if (isMine(it.getString(1))) rows += it.getLong(0) }
        // As any app deletes an event: Android then tells Google.
        for (row in rows) r.delete(ContentUris.withAppendedId(Events.CONTENT_URI, row), null, null)
    }.isSuccess
}
