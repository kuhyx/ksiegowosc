package com.kuhy.ksiegowosc_app

import android.app.Application
import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * PhoneCalendar.kt: what old versions wrote into the phone's calendars goes (the app's own calendar, and the marked
 * events in Google's), nobody else's event does, and nothing is added or asked for.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PhoneCalendarTest {
    /** The phone's calendar store as the test sees it: its events (id, text), and each delete. */
    class FakeCalendar : ContentProvider() {
        override fun onCreate() = true
        override fun getType(u: Uri): String? = null
        override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?): Cursor {
            check(!broken) { "no calendar store" }
            return MatrixCursor(p).also { c -> events.forEach { c.addRow(arrayOf<Any?>(it.key, it.value)) } }
        }
        override fun insert(u: Uri, v: ContentValues?): Uri = error("adds nothing")
        override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?): Int = error("changes nothing")
        override fun delete(u: Uri, s: String?, a: Array<String>?): Int = 1.also { deleted += u; which += a?.toList() }
        companion object {
            val events = mutableMapOf<Long, String?>()
            val deleted = mutableListOf<Uri>()
            val which = mutableListOf<List<String>?>()
            var broken = false
        }
    }

    private val app: Application get() = RuntimeEnvironment.getApplication()

    @Before
    fun fresh() {
        with(FakeCalendar) { events.clear(); deleted.clear(); which.clear(); broken = false }
        Robolectric.setupContentProvider(FakeCalendar::class.java, CalendarContract.AUTHORITY)
    }

    private fun call(method: String) = mockk<MethodChannel.Result>(relaxed = true).also {
        PhoneCalendarChannel(app).onMethodCall(MethodCall(method, null), it)
    }

    @Test
    fun takesOutTheAppsCalendarAndItsMarkedEventsOnly() {
        shadowOf(app).grantPermissions(*PhoneCalendarChannel.PERMISSIONS)
        FakeCalendar.events[21] = "text\n\n${OldEvents.MARK}step Spis"
        FakeCalendar.events[22] = "a note about ${OldEvents.MARK}lines"
        FakeCalendar.events[23] = null
        val result = call("clear")
        verify { result.success(true) }
        assertEquals(listOf("calendars", "21"), FakeCalendar.deleted.map { it.lastPathSegment })
        // Its own calendar by the sync-adapter door, and no other; Google's event as any app, so Google hears of it.
        assertEquals(listOf(OldEvents.NAME, CalendarContract.ACCOUNT_TYPE_LOCAL), FakeCalendar.which.first())
        assertEquals(OldEvents.NAME, FakeCalendar.deleted.first().getQueryParameter(Calendars.ACCOUNT_NAME))
        assertEquals(listOf("true", null), FakeCalendar.deleted.map { it.getQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER) })
    }

    @Test
    fun withoutTheRightItTouchesNothingAndDoesNotAsk() {
        FakeCalendar.events[21] = "${OldEvents.MARK}x"
        val result = call("clear")
        verify { result.success(true) }
        assertTrue(FakeCalendar.deleted.isEmpty())
    }

    @Test
    fun saysFalseWhenTheStoreFails() {
        shadowOf(app).grantPermissions(*PhoneCalendarChannel.PERMISSIONS)
        FakeCalendar.broken = true
        val result = call("clear")
        verify { result.success(false) }
    }

    @Test
    fun refusesWhatIsNotItsCall() {
        val result = call("sync")
        verify { result.notImplemented() }
    }

    @Test
    fun theMarkStartsALine() {
        assertTrue(OldEvents.isMine("a\n${OldEvents.MARK}step Spis"))
        assertFalse(OldEvents.isMine("no mark"))
        assertFalse(OldEvents.isMine(null))
    }
}
