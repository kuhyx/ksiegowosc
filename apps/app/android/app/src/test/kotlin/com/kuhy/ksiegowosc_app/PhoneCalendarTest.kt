package com.kuhy.ksiegowosc_app

import android.app.Activity
import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.mockk
import io.mockk.verify
import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * PhoneCalendar.kt: the events from the app are read as all-day events, a bad one is left out; the calendar is made
 * once and then holds exactly what the app sent (a new id added, a known one changed, a gone one deleted); no right
 * to change calendars: the app asks, and writes when the answer is yes.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PhoneCalendarTest {
    /** The phone's calendar store as the test sees it: its calendars and events (id, sync id), and each write. */
    class FakeCalendar : ContentProvider() {
        override fun onCreate() = true
        override fun getType(u: Uri): String? = null
        override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?): Cursor? {
            if (broken) throw IllegalStateException("no calendar store")
            val google = a!!.contains(CalendarSync.GOOGLE)
            val rows = when {
                u.path!!.endsWith("calendars") -> (if (google) googles else calendars).map { arrayOf<Any?>(it) }
                a.contains("%${CalendarSync.MARK}%") -> googleEvents.map { arrayOf<Any?>(it.key, it.value) }
                else -> events.map { arrayOf<Any?>(it.key, it.value) }
            }
            return MatrixCursor(p).also { c -> rows.forEach { c.addRow(it) } }
        }
        override fun insert(u: Uri, v: ContentValues?): Uri? {
            if (u.path!!.endsWith("calendars")) {
                if (refuse) return null
                calendars += CALENDAR
                made = v
                return Uri.withAppendedPath(u, "$CALENDAR")
            }
            inserted += v!!
            doors += u.getQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER) == "true"
            return Uri.withAppendedPath(u, "${100 + inserted.size}")
        }
        override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?): Int = 1.also { updated[u.lastPathSegment!!.toLong()] = v!! }
        override fun delete(u: Uri, s: String?, a: Array<String>?): Int = 1.also {
            deleted += u.lastPathSegment!!.toLongOrNull() ?: -1
            doors += u.getQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER) == "true"
        }
        companion object {
            const val CALENDAR = 5L
            val calendars = mutableListOf<Long>()
            val googles = mutableListOf<Long>()
            val googleEvents = mutableMapOf<Long, String?>()
            val doors = mutableListOf<Boolean>()
            val events = mutableMapOf<Long, String>()
            val inserted = mutableListOf<ContentValues>()
            val updated = mutableMapOf<Long, ContentValues>()
            val deleted = mutableListOf<Long>()
            var made: ContentValues? = null
            var refuse = false
            var broken = false
        }
    }

    private fun day(s: String) = LocalDate.parse(s)
    private fun event(id: String, first: String, last: String = first) = CalEvent(id, "T $id", day(first), day(last), "text")

    @Before
    fun fresh() {
        with(FakeCalendar) {
            calendars.clear(); googles.clear(); googleEvents.clear(); doors.clear(); events.clear(); inserted.clear(); updated.clear(); deleted.clear()
            made = null; refuse = false; broken = false
        }
        Robolectric.setupContentProvider(FakeCalendar::class.java, CalendarContract.AUTHORITY)
    }

    private fun activity() = Robolectric.buildActivity(Activity::class.java).get()

    private fun call(a: Activity, method: String, events: String? = "[]", channel: PhoneCalendarChannel = PhoneCalendarChannel(a)) =
        mockk<MethodChannel.Result>(relaxed = true).also {
            channel.onMethodCall(MethodCall(method, events?.let { e -> mapOf("events" to e) }), it)
        }

    @Test
    fun readsTheEventsAndLeavesOutBadOnes() {
        val json = """[
            {"id":"step Spis","title":"Spis z natury","start":"2026-12-31","end":"2027-01-05","text":"t"},
            {"id":"due ZUS","title":"Zapłać: ZUS","start":"2027-01-20"},
            {"id":"back","title":"Odwrotnie","start":"2027-03-05","end":"2027-03-01"},
            {"id":"bad","title":"Zła data","start":"jutro"},
            {"title":"Bez id","start":"2027-01-01"}
        ]"""
        assertEquals(
            listOf(
                CalEvent("step Spis", "Spis z natury", day("2026-12-31"), day("2027-01-05"), "t"),
                CalEvent("due ZUS", "Zapłać: ZUS", day("2027-01-20"), day("2027-01-20"), ""),
                CalEvent("back", "Odwrotnie", day("2027-03-05"), day("2027-03-05"), ""),
            ),
            PhoneCalendarChannel.parse(json),
        )
        assertEquals(emptyList<CalEvent>(), PhoneCalendarChannel.parse("[]"))
        assertNull(PhoneCalendarChannel.parse("not a list"))
    }

    @Test
    fun refusesWhatIsNotItsCallAndABadList() {
        val a = activity()
        val other = call(a, "other")
        verify { other.notImplemented() }
        val bad = call(a, "sync", "{")
        verify { bad.error("bad_events", any(), null) }
        call(a, "sync", null) // no events given: an empty list, and no right yet: it asks
    }

    @Test
    fun makesTheCalendarOnceAndWritesAllDayEvents() {
        assertTrue(CalendarSync.write(activity(), listOf(event("a", "2026-12-31", "2027-01-05"))))
        assertEquals(CalendarContract.ACCOUNT_TYPE_LOCAL, FakeCalendar.made!!.getAsString(Calendars.ACCOUNT_TYPE))
        assertEquals(1, FakeCalendar.made!!.getAsInteger(Calendars.VISIBLE))
        val e = FakeCalendar.inserted.single()
        assertEquals("a", e.getAsString(Events._SYNC_ID))
        assertEquals(1, e.getAsInteger(Events.ALL_DAY))
        assertEquals(1798675200000L, e.getAsLong(Events.DTSTART)) // 2026-12-31 00:00 UTC
        assertEquals(1799193600000L, e.getAsLong(Events.DTEND)) // 2027-01-06 00:00 UTC: the day after the last
        assertEquals(FakeCalendar.CALENDAR, e.getAsLong(Events.CALENDAR_ID))
        // The second time the calendar is there: not made again.
        FakeCalendar.made = null
        assertTrue(CalendarSync.write(activity(), emptyList()))
        assertNull(FakeCalendar.made)
    }

    @Test
    fun addsChangesAndDeletes() {
        FakeCalendar.calendars += FakeCalendar.CALENDAR
        FakeCalendar.events[11] = "keep"
        FakeCalendar.events[12] = "gone"
        assertTrue(CalendarSync.write(activity(), listOf(event("keep", "2027-01-01"), event("new", "2027-02-01"))))
        assertEquals(listOf(12L), FakeCalendar.deleted)
        assertEquals(setOf(11L), FakeCalendar.updated.keys)
        assertEquals(listOf("new"), FakeCalendar.inserted.map { it.getAsString(Events._SYNC_ID) })
    }

    @Test
    fun withAGoogleAccountTheEventsGoToItsCalendar() {
        FakeCalendar.calendars += FakeCalendar.CALENDAR // the app's calendar from before: it goes
        FakeCalendar.googles += 9L
        FakeCalendar.googleEvents[21] = "old\n\n${CalendarSync.MARK}keep"
        FakeCalendar.googleEvents[22] = "${CalendarSync.MARK}gone"
        FakeCalendar.googleEvents[23] = null
        assertTrue(CalendarSync.write(activity(), listOf(event("keep", "2027-01-01"), event("new", "2027-01-01", "2027-01-22"))))
        assertEquals(listOf(-1L, 22L, 23L), FakeCalendar.deleted.sorted()) // the app's calendar, then the gone ones
        assertEquals(setOf(21L), FakeCalendar.updated.keys)
        val e = FakeCalendar.inserted.single()
        assertEquals(9L, e.getAsLong(Events.CALENDAR_ID))
        assertNull(e.getAsString(Events._SYNC_ID))
        assertEquals("text\n\n${CalendarSync.MARK}new", e.getAsString(Events.DESCRIPTION))
        assertEquals("text\n\n${CalendarSync.MARK}keep", FakeCalendar.updated[21L]!!.getAsString(Events.DESCRIPTION))
        // Google's events go in as any app's (Android then sends them to Google); only the app's calendar by the door.
        assertEquals(listOf(true, false, false, false), FakeCalendar.doors)
        assertNull(FakeCalendar.made)
    }

    @Test
    fun theIdIsTheLastMarkedLine() {
        assertEquals("step Spis", CalendarSync.idOf("a\n${CalendarSync.MARK}x\n${CalendarSync.MARK}step Spis"))
        assertNull(CalendarSync.idOf("no mark"))
        assertNull(CalendarSync.idOf(null))
    }

    @Test
    fun saysFalseWhenAndroidWillNotGiveTheCalendar() {
        FakeCalendar.refuse = true
        assertFalse(CalendarSync.write(activity(), emptyList()))
        FakeCalendar.broken = true
        assertFalse(CalendarSync.write(activity(), emptyList()))
    }

    @Test
    fun withTheRightItWritesAtOnce() {
        val a = activity()
        shadowOf(a.application).grantPermissions(*PhoneCalendarChannel.PERMISSIONS)
        val result = call(a, "sync", """[{"id":"x","title":"X","start":"2027-01-01"}]""")
        verify { result.success(true) }
        assertEquals(listOf("x"), FakeCalendar.inserted.map { it.getAsString(Events._SYNC_ID) })
    }

    @Test
    fun withoutTheRightItAsksAndWritesWhenTheAnswerIsYes() {
        val a = activity()
        val channel = PhoneCalendarChannel(a)
        val first = call(a, "sync", """[{"id":"x","title":"X","start":"2027-01-01"}]""", channel)
        assertEquals(PhoneCalendarChannel.PERMISSIONS.toList(), shadowOf(a).lastRequestedPermission.requestedPermissions.toList())
        // A second load before the answer: the first one is let go with false, the newest waits.
        val second = call(a, "sync", """[{"id":"y","title":"Y","start":"2027-01-02"}]""", channel)
        verify { first.success(false) }
        channel.onPermission(7) // another question's answer
        assertTrue(FakeCalendar.inserted.isEmpty())
        shadowOf(a.application).grantPermissions(*PhoneCalendarChannel.PERMISSIONS)
        channel.onPermission(PhoneCalendarChannel.REQUEST)
        verify { second.success(true) }
        assertEquals(listOf("y"), FakeCalendar.inserted.map { it.getAsString(Events._SYNC_ID) })
        channel.onPermission(PhoneCalendarChannel.REQUEST) // nothing waits now
    }

    @Test
    fun noWriteWhenTheAnswerIsNo() {
        val a = activity()
        val channel = PhoneCalendarChannel(a)
        val result = call(a, "sync", """[{"id":"x","title":"X","start":"2027-01-01"}]""", channel)
        channel.onPermission(PhoneCalendarChannel.REQUEST)
        verify { result.success(false) }
        assertTrue(FakeCalendar.inserted.isEmpty())
    }
}
