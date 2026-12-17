package com.kuhy.ksiegowosc_app

import android.app.Activity
import android.content.ContentResolver
import android.content.Intent
import android.database.Cursor
import android.net.Uri
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.IOException

/** Files.kt: the chooser opens, and its answer comes back as a name and bytes, or null. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class FilesTest {
    private val uri = Uri.parse("content://docs/1")
    private val picked = Intent().setData(uri)

    private fun activity(cursor: Cursor?, open: () -> ByteArrayInputStream): Activity {
        val resolver = mockk<ContentResolver> {
            every { query(uri, any(), null, null, null) } returns cursor
            every { openInputStream(uri) } answers { open() }
        }
        return mockk(relaxed = true) { every { contentResolver } returns resolver }
    }

    private fun cursor(name: String?): Cursor = mockk(relaxed = true) {
        every { moveToFirst() } returns (name != null)
        every { getString(0) } returns name
    }

    @Test
    fun pickOpensTheChooser() {
        val a = Robolectric.buildActivity(Activity::class.java).setup().get()
        val files = Files(a)
        val first = mockk<MethodChannel.Result>(relaxed = true)
        files.onMethodCall(MethodCall("pick", null), first)
        val started = shadowOf(a).nextStartedActivityForResult
        assertEquals(Intent.ACTION_OPEN_DOCUMENT, started.intent.action)
        assertEquals(Files.REQUEST, started.requestCode)
        files.onMethodCall(MethodCall("pick", null), mockk(relaxed = true))
        verify { first.success(null) } // the chooser left open picked nothing
        val other = mockk<MethodChannel.Result>(relaxed = true)
        files.onMethodCall(MethodCall("other", null), other)
        verify { other.notImplemented() }
    }

    @Test
    fun theAnswer() {
        val files = Files(activity(cursor("umowa.pdf")) { ByteArrayInputStream(byteArrayOf(1, 2)) })
        assertFalse(files.onResult(1, Activity.RESULT_OK, picked))
        assertTrue(files.onResult(Files.REQUEST, Activity.RESULT_OK, picked)) // nothing asked: nothing to answer
        val r = mockk<MethodChannel.Result>(relaxed = true)
        files.onMethodCall(MethodCall("pick", null), r)
        assertTrue(files.onResult(Files.REQUEST, Activity.RESULT_OK, picked))
        verify {
            r.success(
                match<Map<String, Any>> { it["name"] == "umowa.pdf" && (it["bytes"] as ByteArray).contentEquals(byteArrayOf(1, 2)) },
            )
        }
    }

    @Test
    fun backedOutOrNoName() {
        val files = Files(activity(null) { ByteArrayInputStream(byteArrayOf(3)) })
        for (answer in listOf(Activity.RESULT_CANCELED to picked, Activity.RESULT_OK to null)) {
            val r = mockk<MethodChannel.Result>(relaxed = true)
            files.onMethodCall(MethodCall("pick", null), r)
            files.onResult(Files.REQUEST, answer.first, answer.second)
            verify { r.success(null) }
        }
        for (f in listOf(files, Files(activity(cursor(null)) { ByteArrayInputStream(byteArrayOf(3)) }))) {
            val r = mockk<MethodChannel.Result>(relaxed = true)
            f.onMethodCall(MethodCall("pick", null), r)
            f.onResult(Files.REQUEST, Activity.RESULT_OK, picked)
            verify { r.success(match<Map<String, Any>> { it["name"] == "plik" }) }
        }
    }

    @Test
    fun unreadable() {
        val files = Files(activity(null) { throw IOException("gone") })
        val r = mockk<MethodChannel.Result>(relaxed = true)
        files.onMethodCall(MethodCall("pick", null), r)
        files.onResult(Files.REQUEST, Activity.RESULT_OK, picked)
        verify { r.error("read", "gone", null) }
    }
}
