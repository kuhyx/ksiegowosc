package com.kuhy.ksiegowosc_app

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import androidx.work.ListenableWorker.Result
import io.flutter.FlutterInjector
import io.flutter.embedding.engine.FlutterJNI
import io.flutter.embedding.engine.dart.PlatformMessageHandler
import io.flutter.embedding.engine.loader.FlutterLoader
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.StandardMethodCodec
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer
import java.util.concurrent.CompletableFuture

/** CalendarCheck.kt against a fake server and a fake hand-over, then with Flutter's engine over a fake native side:
 *  the Dart function itself runs only on a phone. */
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

    private val jni = mockk<FlutterJNI>(relaxed = true)
    private val told = mutableListOf<Any?>()

    /** Runs [work] as the worker does, off the main thread, while a fake calendarJob makes [calls] on its channel. */
    private fun <T> withDart(vararg calls: MethodCall, work: () -> T): T {
        val codec = StandardMethodCodec.INSTANCE
        var toKotlin: PlatformMessageHandler? = null
        val loader = mockk<FlutterLoader>(relaxed = true)
        every { loader.findAppBundlePath() } returns "flutter_assets"
        // An engine that finds it attached already takes the Dart code for running.
        var attached = false
        every { jni.isAttached } answers { attached }
        every { jni.attachToNative() } answers { attached = true }
        every { jni.setPlatformMessageHandler(any()) } answers { firstArg<PlatformMessageHandler?>()?.let { toKotlin = it } }
        every {
            jni.runBundleAndSnapshotFromLibrary("flutter_assets", CalendarCheck.ENTRY, CalendarCheck.LIBRARY, any(), any(), any())
        } answers {
            calls.forEachIndexed { i, call ->
                toKotlin!!.handleMessageFromDart(CalendarCheck.CHANNEL, codec.encodeMethodCall(call).apply { flip() }, i, 0)
            }
        }
        every { jni.invokePlatformMessageResponseCallback(any(), any(), any()) } answers {
            told.add(codec.decodeEnvelope(secondArg<ByteBuffer>().apply { flip() }))
        }
        every { jni.invokePlatformMessageEmptyResponseCallback(any()) } answers { told.add("not implemented") }
        FlutterInjector.reset() // it takes no other one once it was read
        FlutterInjector.setInstance(FlutterInjector.Builder().setFlutterLoader(loader).setFlutterJNIFactory(object : FlutterJNI.Factory() {
            override fun provideFlutterJNI() = jni
        }).build())
        val end = System.currentTimeMillis() + 20_000
        val worker = CompletableFuture.supplyAsync(work)
        while (!worker.isDone && System.currentTimeMillis() < end) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(5)
        }
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue("the hand-over did not end", worker.isDone)
        return worker.get()
    }

    @After
    fun ownInjector() = FlutterInjector.reset()

    @Test
    fun theDartJobGetsTheListsAndSaysWhetherTheCalendarAppHasThem() {
        val run = arrayOf(MethodCall("lists", null), MethodCall("other", null))
        assertTrue(withDart(*run, MethodCall("done", true)) { CalendarCheck.handOver(context, lists) })
        assertEquals(listOf(lists, "not implemented", null), told)
        verify(exactly = 1) { jni.detachFromNativeAndReleaseResources() } // the engine is gone after the run
        assertFalse(withDart(MethodCall("done", false)) { CalendarCheck.handOver(context, lists) })
    }

    @Test
    fun withNothingFakedItAsksTheCalendarAppItself() {
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        fun sent(): List<String> {
            asked.clear()
            assertEquals(Result.success(), withDart(MethodCall("done", true)) { CalendarCheck.check(context, { u, k -> asked.add(u to k); answer }) })
            return asked.drop(1).map { it.first }
        }
        assertEquals(emptyList<String>(), sent()) // no calendar app
        Robolectric.setupContentProvider(FakeCalendar::class.java, "com.kuhy.google_calendar_client.keep")
        assertEquals(listOf("https://x/api/note/calendar/sent?ran=1&signedIn=1&waiting=3&left=0&notices=0"), sent())
    }

    /** The calendar app as its provider answers: it ran a moment ago. */
    class FakeCalendar : ContentProvider() {
        override fun onCreate() = true
        override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?): Cursor? = null
        override fun getType(u: Uri): String? = null
        override fun insert(u: Uri, v: ContentValues?): Uri? = null
        override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
        override fun delete(u: Uri, s: String?, a: Array<String>?) = 0
        override fun call(method: String, arg: String?, extras: Bundle?): Bundle? = if (method != "state") null else
            Bundle().apply { putLong("at", Long.MAX_VALUE); putBoolean("signedIn", true); putInt("waiting", 3) }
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
