package com.kuhy.ksiegowosc_app

import android.app.Activity
import android.app.NotificationManager
import android.content.Context
import androidx.test.core.app.ApplicationProvider
import androidx.work.ListenableWorker.Result
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.mockk
import io.mockk.verify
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
import java.time.LocalDate

/** LocalNotes.kt: the note from the phone's copy while the PC's note does not come. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class LocalNotesTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val notes = shadowOf(context.getSystemService(NotificationManager::class.java))
    private val today = LocalDate.parse("2026-12-13")
    private val rows = """[
        {"from":"2026-12-15","due":"2026-12-20","line":"ZUS 11/2026"},
        {"from":"2026-12-08","due":"2026-12-13","line":"PIT"},
        {"from":"2026-12-09","due":"2026-12-14","line":"VAT"},
        {"from":"2026-12-05","due":"2026-12-10","line":"Stary"},
        {"from":"2026-12-12","due":"2026-12-17","line":"Za 4 dni"},
        {"from":null,"due":null,"line":"Krok (teraz): aplikacja > Kontrola"},
        {"from":"2026-12-01","line":"Od 1.12"},
        {"due":"2026-12-12"},
        "not a row"
    ]"""

    @Before
    fun fresh() {
        WorkManagerTestInitHelper.initializeTestWorkManager(context)
        NoteStore.clear(context)
    }

    @Test
    fun theLinesMarkTheDueDaysAsThePcDoes() {
        assertEquals(
            listOf(
                "2026-12-01 Od 1.12",
                "LATE 2026-12-10 Stary",
                "TODAY 2026-12-13 PIT",
                "2026-12-13 Krok (teraz): aplikacja > Kontrola",
                "TOMORROW 2026-12-14 VAT",
                "2026-12-17 Za 4 dni",
            ),
            LocalCheck.lines(rows, today),
        )
        assertEquals(emptyList<String>(), LocalCheck.lines("not json", today))
        assertEquals(emptyList<String>(), LocalCheck.lines("[]", today))
    }

    @Test
    fun theNoteShowsOnceADayWhileTheServerIsQuiet() {
        val now = 100L * LocalCheck.QUIET
        // Nothing kept: no note.
        assertFalse(LocalCheck.check(context, now, today))
        LocalStore.setRows(context, rows)
        // The server answered a check 1 hour ago: its own note counts.
        LocalStore.setOk(context, now - 60 * 60 * 1000L)
        assertFalse(LocalCheck.check(context, now, today))
        assertTrue(notes.allNotifications.isEmpty())
        // 20 hours quiet: the phone's own note, urgent, from the copy.
        LocalStore.setOk(context, now - LocalCheck.QUIET)
        assertTrue(LocalCheck.check(context, now, today))
        val n = notes.getNotification(Notes.ID)
        assertEquals(Notes.URGENT, n.channelId)
        assertEquals(LocalCheck.TITLE, n.extras.getString("android.title"))
        val body = n.extras.getCharSequence("android.bigText").toString()
        assertTrue(body.startsWith("2026-12-01 Od 1.12\nLATE 2026-12-10 Stary\n"))
        assertTrue(body.endsWith("\nZ kopii na telefonie: sprawdź, gdy komputer odpowie."))
        assertEquals("2026-12-13", LocalStore.day(context))
        // Once a day: not again today; again tomorrow.
        context.getSystemService(NotificationManager::class.java).cancelAll()
        assertFalse(LocalCheck.check(context, now, today))
        assertTrue(LocalCheck.check(context, now, today.plusDays(1)))
        // Nothing due yet: no note, plain when nothing is close.
        LocalStore.setRows(context, """[{"from":"2026-12-20","due":"2026-12-25","line":"Później"}]""")
        assertFalse(LocalCheck.check(context, now, today.plusDays(2)))
        LocalStore.setRows(context, """[{"from":"2026-12-10","due":"2026-12-25","line":"Spokojnie"}]""")
        assertTrue(LocalCheck.check(context, now, today.plusDays(3)))
        assertEquals(Notes.CHANNEL, notes.getNotification(Notes.ID).channelId)
    }

    @Test
    fun notesOffShowNothingAndTryAgain() {
        notes.setNotificationsEnabled(false)
        LocalStore.setRows(context, rows)
        assertFalse(LocalCheck.check(context, LocalCheck.QUIET, today))
        assertNull(LocalStore.day(context))
    }

    @Test
    fun aCheckThatReachesTheServerKeepsItsTime() {
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        assertEquals(0L, LocalStore.ok(context))
        NoteCheck.check(context) { _, _ -> 502 to "" }
        assertEquals(0L, LocalStore.ok(context))
        NoteCheck.check(context) { _, _ -> 200 to """{"note":null}""" }
        assertTrue(System.currentTimeMillis() - LocalStore.ok(context) < 60_000)
    }

    @Test
    fun theChannelKeepsTheRowsAndSchedulesWithNoNetwork() {
        var scheduled = 0
        val ch = NoteChannel(activity, {}) { scheduled++ }
        mockk<MethodChannel.Result>(relaxed = true).also { r ->
            ch.onMethodCall(MethodCall("local", mapOf("rows" to rows)), r)
            verify { r.success(null) }
        }
        assertEquals(rows, LocalStore.rows(context))
        assertEquals(1, scheduled)
        // No rows (signed out): nothing kept.
        ch.onMethodCall(MethodCall("local", null), mockk(relaxed = true))
        assertEquals("[]", LocalStore.rows(context))
        // The default handler schedules for real, once, with no network needed.
        NoteChannel(activity).onMethodCall(MethodCall("local", mapOf("rows" to "[]")), mockk(relaxed = true))
        LocalSchedule.start(context)
        val work = WorkManager.getInstance(context).getWorkInfosForUniqueWork(LocalSchedule.WORK).get()
        assertEquals(1, work.size)
        assertEquals(WorkInfo.State.ENQUEUED, work.single().state)
        assertEquals(androidx.work.NetworkType.NOT_REQUIRED, work.single().constraints.requiredNetworkType)
    }

    @Test
    fun theWorkerRuns() {
        LocalStore.setRows(context, """[{"from":null,"due":null,"line":"Teraz"}]""")
        val worker = TestListenableWorkerBuilder<LocalCheck>(context).build()
        assertEquals(Result.success(), worker.doWork())
        assertEquals(LocalDate.now().toString(), LocalStore.day(context))
    }
}
