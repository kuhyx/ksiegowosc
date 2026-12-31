package com.kuhy.ksiegowosc_app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Intent
import android.content.IntentFilter
import android.database.Cursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.MediaStore
import java.io.File
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Opener.kt: an https address opens in the browser; anything else is refused; no browser says false. An e-mail opens
 * in a mail app with its file lent through the FileProvider. A file to sign goes to Downloads, then mObywatel opens.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class OpenerTest {
    private fun call(activity: Activity, method: String, args: Map<String, Any?>? = null) =
        mockk<MethodChannel.Result>(relaxed = true).also { Opener(activity).onMethodCall(MethodCall(method, args), it) }

    @Test
    fun opensOnlyHttps() {
        val activity = Robolectric.buildActivity(Activity::class.java).get()
        call(activity, "url", mapOf("url" to "https://bank.example/login")).let { r -> verify { r.success(true) } }
        val sent = shadowOf(activity).nextStartedActivity
        assertEquals(Intent.ACTION_VIEW, sent.action)
        assertEquals("https://bank.example/login", sent.dataString)
        call(activity, "url", mapOf("url" to "javascript:alert(1)")).let { r -> verify { r.error("bad_url", "only https", null) } }
        call(activity, "url").let { r -> verify { r.error("bad_url", "only https", null) } }
        call(activity, "other").let { r -> verify { r.notImplemented() } }
    }

    @Test
    fun noBrowserSaysFalse() {
        val activity = mockk<Activity>()
        every { activity.startActivity(any()) } throws ActivityNotFoundException()
        call(activity, "url", mapOf("url" to "https://bank.example/login")).let { r -> verify { r.success(false) } }
    }

    @Test
    fun mailWithTheFileAttached() {
        val activity = Robolectric.buildActivity(Activity::class.java).get()
        val args = mapOf("to" to "ksiegowa@example.com", "subject" to "Spis", "text" to "Dzień dobry", "name" to "../spis.pdf",
            "bytes" to byteArrayOf(37, 80, 68, 70))
        call(activity, "mail", args).let { r -> verify { r.success(true) } }
        val sent = shadowOf(activity).nextStartedActivity
        assertEquals(Intent.ACTION_SEND, sent.action)
        assertEquals(listOf("ksiegowa@example.com"), sent.getStringArrayExtra(Intent.EXTRA_EMAIL)!!.toList())
        assertEquals("Spis", sent.getStringExtra(Intent.EXTRA_SUBJECT))
        assertEquals("Dzień dobry", sent.getStringExtra(Intent.EXTRA_TEXT))
        assertEquals("mailto:", sent.selector!!.dataString)
        @Suppress("DEPRECATION")
        val uri = sent.getParcelableExtra<android.net.Uri>(Intent.EXTRA_STREAM)!!
        assertEquals("content://com.kuhy.ksiegowosc_app.files/mail/spis.pdf", uri.toString())
        assertEquals(Intent.FLAG_GRANT_READ_URI_PERMISSION, sent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION)
        assertEquals(uri, sent.clipData!!.getItemAt(0).uri)
        assertEquals("%PDF", java.io.File(activity.cacheDir, "mail/spis.pdf").readText())
    }

    @Test
    fun mailWithNoFileNoAddressNoApp() {
        val activity = Robolectric.buildActivity(Activity::class.java).get()
        call(activity, "mail", mapOf("to" to "a@b.pl", "name" to "x.pdf")).let { r -> verify { r.success(true) } }
        val sent = shadowOf(activity).nextStartedActivity
        assertEquals("", sent.getStringExtra(Intent.EXTRA_SUBJECT))
        assertEquals("", sent.getStringExtra(Intent.EXTRA_TEXT))
        assertEquals(null, sent.getStringExtra(Intent.EXTRA_STREAM))
        call(activity, "mail", mapOf("to" to "a@b.pl", "bytes" to byteArrayOf(1))).let { r -> verify { r.success(true) } }
        call(activity, "mail").let { r -> verify { r.error("bad_mail", "no address", null) } }
        val none = mockk<Activity>()
        every { none.startActivity(any()) } throws ActivityNotFoundException()
        call(none, "mail", mapOf("to" to "a@b.pl")).let { r -> verify { r.success(false) } }
    }

    /** MediaStore's Downloads as the test sees it: what was deleted, inserted and written. */
    class FakeMedia : ContentProvider() {
        override fun onCreate() = true
        override fun query(u: Uri, p: Array<String>?, s: String?, a: Array<String>?, o: String?): Cursor? = null
        override fun getType(u: Uri): String? = null
        override fun update(u: Uri, v: ContentValues?, s: String?, a: Array<String>?) = 0
        override fun delete(u: Uri, s: String?, a: Array<String>?): Int = 0.also { deleted += a!!.toList() }
        override fun insert(u: Uri, v: ContentValues?): Uri? =
            if (refuse) null else Uri.withAppendedPath(u, "1").also { inserted += v!!.getAsString(MediaStore.MediaColumns.DISPLAY_NAME) }
        override fun openFile(u: Uri, mode: String): ParcelFileDescriptor? = if (noStream) null else
            ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode))
        companion object {
            val deleted = mutableListOf<String>()
            val inserted = mutableListOf<String>()
            var refuse = false
            var noStream = false
            val file: File = File.createTempFile("download", ".pdf")
        }
    }

    @Test
    fun esignSavesToDownloadsThenOpensMobywatel() {
        Robolectric.setupContentProvider(FakeMedia::class.java, MediaStore.AUTHORITY)
        val activity = Robolectric.buildActivity(Activity::class.java).get()
        val args = mapOf("name" to "../spis.pdf", "bytes" to byteArrayOf(37, 80, 68, 70), "open" to "mobywatel://eqsig")
        call(activity, "esign", args).let { r -> verify { r.success(true) } }
        assertEquals(listOf("spis.pdf"), FakeMedia.deleted)
        assertEquals(listOf("spis.pdf"), FakeMedia.inserted)
        assertEquals("%PDF", FakeMedia.file.readText())
        val sent = shadowOf(activity).nextStartedActivity
        assertEquals(Intent.ACTION_VIEW, sent.action)
        assertEquals("mobywatel://eqsig", sent.dataString)
        // "mobywatel://": its first screen, and the bare link when Android does not know the app.
        call(activity, "esign", args + ("open" to "mobywatel://")).let { r -> verify { r.success(true) } }
        assertEquals("mobywatel://", shadowOf(activity).nextStartedActivity.dataString)
        val icon = ComponentName("pl.nask.mobywatel", "pl.nask.mobywatel.Main")
        val launcher = IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_LAUNCHER) }
        shadowOf(activity.packageManager).run {
            addActivityIfNotPresent(icon)
            addIntentFilterForActivity(icon, launcher)
        }
        call(activity, "esign", args + ("open" to "mobywatel://")).let { r -> verify { r.success(true) } }
        assertEquals(icon, shadowOf(activity).nextStartedActivity.component)
        call(activity, "esign", args + ("open" to "https://x.pl")).let { r -> verify { r.error("bad_url", "only mobywatel", null) } }
        call(activity, "esign").let { r -> verify { r.error("bad_url", "only mobywatel", null) } }
        call(activity, "esign", mapOf("open" to "mobywatel://eqsig")).let { r -> verify { r.error("bad_file", "no file", null) } }
        call(activity, "esign", mapOf("open" to "mobywatel://eqsig", "name" to "a.pdf")).let { r -> verify { r.error("bad_file", "no file", null) } }
        FakeMedia.noStream = true
        call(activity, "esign", args).let { r -> verify { r.success(false) } }
        FakeMedia.refuse = true
        call(activity, "esign", args).let { r -> verify { r.success(false) } }
    }
}
