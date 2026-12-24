package com.kuhy.ksiegowosc_app

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/** Session.kt: the cookie kept, read back by a new handler (the app's restart), and dropped. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SessionTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun call(method: String, args: Map<String, String?>? = null) =
        mockk<MethodChannel.Result>(relaxed = true).also { SessionChannel(context).onMethodCall(MethodCall(method, args), it) }

    @Test
    fun keepsReadsAndDropsTheCookie() {
        call("get").let { r -> verify { r.success(null) } }
        call("set", mapOf("cookie" to "ks_sid=abc")).let { r -> verify { r.success(null) } }
        call("get").let { r -> verify { r.success("ks_sid=abc") } }
        call("set", mapOf("cookie" to null))
        call("get").let { r -> verify { r.success(null) } }
        call("other").let { r -> verify { r.notImplemented() } }
    }

    @Test
    fun namesTheCopysFolder() {
        val dir = File(context.noBackupFilesDir, "offline")
        call("dir").let { r -> verify { r.success(dir.absolutePath) } }
        assertTrue(dir.isDirectory)
    }
}
