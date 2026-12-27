package com.kuhy.ksiegowosc_app

import android.content.Context
import android.os.Bundle
import androidx.test.core.app.ApplicationProvider
import androidx.work.ListenableWorker.Result
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException

/** CalendarCheck.kt against a fake server and a fake hand-over; the engine itself runs only on a phone. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CalendarCheckTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val lists = """{"due":{"today":"2026-12-27","rows":[]},"plan":null}"""
    private val asked = mutableListOf<Pair<String, String>>()
    private val handed = mutableListOf<String>()
    private var answer: Pair<Int, String> = 200 to lists

    private fun check() = CalendarCheck.check(context, { u, k -> asked.add(u to k); answer }) { _, l -> handed.add(l) }

    @Before
    fun fresh() = NoteStore.clear(context)

    @Test
    fun handsOverWhatTheServerSays() {
        assertEquals(Result.success(), check()) // no server
        NoteStore.setBase(context, "https://books.example.test/")
        assertEquals(Result.success(), check()) // no key
        assertTrue(asked.isEmpty())
        NoteStore.setKey(context, "K")
        assertEquals(Result.success(), check())
        assertEquals("https://books.example.test/api/note/calendar" to "K", asked.single())
        assertEquals(listOf(lists), handed)
    }

    @Test
    fun signedOutTheCalendarStaysEmpty() {
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        NoteStore.setSignedIn(context, false)
        assertEquals(Result.success(), check())
        assertTrue(asked.isEmpty())
        // Signed out while the server answered.
        NoteStore.setSignedIn(context, true)
        CalendarCheck.check(context, { _, _ -> NoteStore.setSignedIn(context, false); answer }) { _, l -> handed.add(l) }
        assertTrue(handed.isEmpty())
    }

    @Test
    fun troubleLeavesTheCalendarAsItIs() {
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        for ((a, r) in listOf((503 to "") to Result.retry(), (404 to "") to Result.success(), (401 to "") to Result.success(),
            (200 to "not json") to Result.success(), (200 to """{"note":null}""") to Result.success())) {
            answer = a
            assertEquals(r, check())
        }
        assertEquals(Result.retry(), CalendarCheck.check(context, { _, _ -> throw IOException("offline") }) { _, l -> handed.add(l) })
        assertTrue(handed.isEmpty())
    }

    private fun ran(at: Long, left: Int = 0) =
        Bundle().apply { putLong("at", at); putBoolean("signedIn", true); putInt("left", left) }

    @Test
    fun tellsTheServerHowTheCalendarAppGotOnWithGoogle() {
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        fun sent(state: () -> Bundle?): List<String> {
            asked.clear()
            assertEquals(Result.success(), CalendarCheck.check(context, { u, k -> asked.add(u to k); answer }, { state() }, 0) { _, _ -> true })
            return asked.drop(1).map { it.first }
        }
        // Its last run is an old one at first, then it ran.
        var times = 0
        assertEquals(
            listOf("https://x/api/note/calendar/sent?ran=1&signedIn=1&waiting=0&left=2&notices=0"),
            sent { if (times++ < 3) ran(1) else ran(Long.MAX_VALUE, left = 2) },
        )
        assertEquals(4, times)
        assertEquals(listOf("https://x/api/note/calendar/sent?ran=0&signedIn=1&waiting=0&left=0&notices=0"), sent { ran(1) })
        assertEquals(emptyList<String>(), sent { null })
    }

    /** The engine looks the function up by its file and name, so a rename in Dart must reach here. */
    @Test
    fun theDartSideHasTheEntryPoint() {
        val dart = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "lib/phone_calendar.dart") }.first { it.exists() }.readText()
        assertTrue(CalendarCheck.LIBRARY.endsWith("/phone_calendar.dart"))
        assertTrue(dart.contains("@pragma('vm:entry-point')\nFuture<void> ${CalendarCheck.ENTRY}()"))
        assertTrue(dart.contains("MethodChannel('${CalendarCheck.CHANNEL}')"))
    }
}
