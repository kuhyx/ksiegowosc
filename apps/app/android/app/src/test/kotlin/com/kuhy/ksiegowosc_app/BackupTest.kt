package com.kuhy.ksiegowosc_app

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import androidx.test.core.app.ApplicationProvider
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.File

/** Backup.kt: the folder (Documents, else the app's own) and the metered check. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class BackupTest {
    @get:Rule val tmp = TemporaryFolder()
    private val context: Context = ApplicationProvider.getApplicationContext()

    @Test
    fun documentsWhenWritable() {
        val docs = tmp.newFolder("Documents")
        assertEquals(File(docs, "ksiegowosc"), Backup(context, Build.VERSION_CODES.R) { docs }.dir())
        // the mark says it is ours, so the next start takes it again
        assertEquals("ok", File(docs, "ksiegowosc/.moje").readText())
        assertEquals(File(docs, "ksiegowosc"), Backup(context, Build.VERSION_CODES.R) { docs }.dir())
        // the real Documents folder (Robolectric's), by default
        assertTrue(Backup(context).dir().path.endsWith("ksiegowosc"))
    }

    /** Android hides the files of another app: to us its folder is there and empty. */
    @Test
    fun nextFolderWhenAnotherAppHasIt() {
        val docs = tmp.newFolder("Documents")
        File(docs, "ksiegowosc/Dokumenty").mkdirs()
        repeat(2) { assertEquals(File(docs, "ksiegowosc-2"), Backup(context, Build.VERSION_CODES.R) { docs }.dir()) }
        // a folder of ours from before the mark: its files show
        File(docs, "ksiegowosc/restore-line.age").writeText("x")
        assertEquals(File(docs, "ksiegowosc"), Backup(context, Build.VERSION_CODES.R) { docs }.dir())
    }

    /** The mark of another app: seen or not, it can not be written, so the folder is not ours. */
    @Test
    fun nextFolderWhenTheMarkIsNotOurs() {
        val docs = tmp.newFolder("Documents")
        File(docs, "ksiegowosc/.moje").mkdirs()
        File(docs, "ksiegowosc/a.pdf").writeText("x")
        assertEquals(File(docs, "ksiegowosc-2"), Backup(context, Build.VERSION_CODES.R) { docs }.dir())
    }

    @Test
    fun ownFolderOtherwise() {
        val notADir = tmp.newFile("Documents")
        val own = Backup(context, Build.VERSION_CODES.R) { notADir }.dir()
        assertEquals(File(context.getExternalFilesDir(null), "backups"), own)
        assertEquals(own, Backup(context, Build.VERSION_CODES.Q) { error("not asked before Android 11") }.dir())
        val noCard = mockk<Context> {
            every { getExternalFilesDir(null) } returns null
            every { filesDir } returns tmp.root
        }
        assertEquals(File(tmp.root, "backups"), Backup(noCard, Build.VERSION_CODES.Q).dir())
    }

    @Test
    fun unmetered() {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        shadowOf(cm).setDefaultNetworkActive(true)
        assertEquals(!cm.isActiveNetworkMetered, Backup(context).unmetered())
        val none = mockk<Context> { every { getSystemService(Context.CONNECTIVITY_SERVICE) } returns null }
        assertFalse(Backup(none).unmetered())
        val metered = mockk<Context> {
            every { getSystemService(Context.CONNECTIVITY_SERVICE) } returns mockk<ConnectivityManager> { every { isActiveNetworkMetered } returns true }
        }
        assertFalse(Backup(metered).unmetered())
    }

    @Test
    fun online() {
        val none = mockk<Context> { every { getSystemService(Context.CONNECTIVITY_SERVICE) } returns null }
        assertNull(Backup(none).online())
        fun with(cm: ConnectivityManager) = Backup(mockk<Context> { every { getSystemService(Context.CONNECTIVITY_SERVICE) } returns cm }).online()
        assertEquals(false, with(mockk { every { activeNetwork } returns null }))
        val net = mockk<Network>()
        assertEquals(false, with(mockk { every { activeNetwork } returns net; every { getNetworkCapabilities(net) } returns null }))
        val up = mockk<NetworkCapabilities> { every { hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) } returns true }
        assertEquals(true, with(mockk { every { activeNetwork } returns net; every { getNetworkCapabilities(net) } returns up }))
    }

    @Test
    fun channel() {
        val docs = tmp.newFolder("D")
        val b = Backup(context, Build.VERSION_CODES.R) { docs }
        val r = mockk<MethodChannel.Result>(relaxed = true)
        b.onMethodCall(MethodCall("dir", null), r)
        b.onMethodCall(MethodCall("unmetered", null), r)
        b.onMethodCall(MethodCall("online", null), r)
        b.onMethodCall(MethodCall("other", null), r)
        verify { r.success(File(docs, "ksiegowosc").absolutePath) }
        verify { r.success(b.unmetered()) }
        verify { r.success(b.online()) }
        verify { r.notImplemented() }
    }
}
