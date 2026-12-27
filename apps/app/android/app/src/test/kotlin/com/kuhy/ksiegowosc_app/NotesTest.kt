package com.kuhy.ksiegowosc_app

import android.Manifest
import android.app.Activity
import android.app.Application
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import androidx.work.ListenableWorker.Result
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import androidx.work.workDataOf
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
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread

/** Notes.kt: the channel, the permission ask, the schedule, the check against a fake server and the note itself. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class NotesTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val notes = shadowOf(context.getSystemService(NotificationManager::class.java))
    private val note = """{"note":{"title":"ZUS","body":"do 5 grudnia\nPIT","urgent":true,"day":"2026-12-10","id":"abc"}}"""

    private fun call(ch: NoteChannel, method: String, args: Map<String, Any>? = null) =
        mockk<MethodChannel.Result>(relaxed = true).also { ch.onMethodCall(MethodCall(method, args), it) }

    @Before
    fun fresh() {
        WorkManagerTestInitHelper.initializeTestWorkManager(context)
        NoteStore.clear(context)
    }

    @Test
    fun theChannelKeepsServerAndKeyAndSchedules() {
        var scheduled = 0
        val ch = NoteChannel(activity, { scheduled++ })
        call(ch, "other").let { r -> verify { r.notImplemented() } }
        // No key yet: the server is kept, the permission asked, nothing scheduled.
        call(ch, "start", mapOf("base" to "https://books.example.test")).let { r -> verify { r.success(false) } }
        assertEquals(Manifest.permission.POST_NOTIFICATIONS, shadowOf(activity).lastRequestedPermission.requestedPermissions.single())
        assertEquals("https://books.example.test", NoteStore.base(context))
        assertEquals(0, scheduled)
        call(ch, "key").let { r -> verify { r.error("no_key", "no key", null) } }
        call(ch, "key", mapOf("key" to "K")).let { r -> verify { r.success(null) } }
        assertEquals("K", NoteStore.key(context))
        assertEquals(1, scheduled)
        // Next start: the key is there, so the check is (re)scheduled; no base keeps the old one.
        call(ch, "start").let { r -> verify { r.success(true) } }
        assertEquals("https://books.example.test", NoteStore.base(context))
        assertEquals(2, scheduled)
        assertTrue(NoteStore.signedIn(context))
        call(ch, "start", mapOf("signedIn" to false))
        assertFalse(NoteStore.signedIn(context))
    }

    @Test
    fun noAskOnceGranted() {
        shadowOf(activity.application as Application).grantPermissions(Manifest.permission.POST_NOTIFICATIONS)
        call(NoteChannel(activity) {}, "start")
        assertNull(shadowOf(activity).lastRequestedPermission)
    }

    @Test
    fun oneScheduleWithANetwork() {
        NoteSchedule.start(context)
        NoteSchedule.start(context)
        val work = WorkManager.getInstance(context).getWorkInfosForUniqueWork(NoteSchedule.WORK).get()
        assertEquals(1, work.size)
        assertEquals(WorkInfo.State.ENQUEUED, work.single().state)
        assertTrue(work.single().constraints.requiredNetworkType == androidx.work.NetworkType.CONNECTED)
        val now = WorkManager.getInstance(context).getWorkInfosForUniqueWork(NoteSchedule.NOW).get()
        assertEquals(1, now.count { !it.state.isFinished })
        assertTrue(now.last().constraints.requiredNetworkType == androidx.work.NetworkType.CONNECTED)
        // The default channel's handler schedules for real.
        call(NoteChannel(activity), "key", mapOf("key" to "K"))
        assertEquals(1, WorkManager.getInstance(context).getWorkInfosForUniqueWork(NoteSchedule.WORK).get().size)
    }

    @Test
    fun anUpdateChecksAtOnceWithTheAppShut() {
        fun now() = WorkManager.getInstance(context).getWorkInfosForUniqueWork(NoteSchedule.NOW).get()
        val updated = Intent(Intent.ACTION_MY_PACKAGE_REPLACED).setPackage(context.packageName)
        // Android finds the receiver by the manifest.
        val found = context.packageManager.queryBroadcastReceivers(updated, 0).map { it.activityInfo.name }
        assertEquals(listOf(UpdatedReceiver::class.java.name), found)
        // No key yet, or another broadcast: nothing.
        UpdatedReceiver().onReceive(context, updated)
        NoteStore.setKey(context, "K")
        UpdatedReceiver().onReceive(context, Intent("other"))
        assertTrue(now().isEmpty())
        // Once there is a network it asks for the note and for the calendar's list, as nobody has the app open.
        val seen = mutableListOf<String?>()
        val server = fakeServer(2, seen)
        try {
            NoteStore.setBase(context, "http://127.0.0.1:${server.localPort}")
            UpdatedReceiver().onReceive(context, updated)
            assertEquals(WorkInfo.State.ENQUEUED, now().single().state)
            assertTrue(seen.isEmpty())
            WorkManagerTestInitHelper.getTestDriver(context)!!.setAllConstraintsMet(now().single().id)
            assertEquals(WorkInfo.State.SUCCEEDED, now().single().state)
            assertEquals(2, seen.size)
        } finally {
            server.close()
        }
    }

    @Test
    fun theCheckShowsEachNoteOnce() {
        val asked = mutableListOf<Pair<String, String>>()
        var answer: Pair<Int, String> = 200 to note
        val get: NoteGet = { u, k -> asked.add(u to k); answer }
        // No server or key: nothing asked.
        assertEquals(Result.success(), NoteCheck.check(context, get))
        NoteStore.setBase(context, "https://books.example.test/")
        assertEquals(Result.success(), NoteCheck.check(context, get))
        assertTrue(asked.isEmpty())
        NoteStore.setKey(context, "K")
        assertEquals(Result.success(), NoteCheck.check(context, get))
        assertEquals("https://books.example.test/api/note" to "K", asked.single())
        val n = notes.getNotification(Notes.ID)
        assertEquals(Notes.URGENT, n.channelId)
        assertEquals("ZUS", n.extras.getString("android.title"))
        assertEquals("do 5 grudnia", n.extras.getCharSequence("android.text").toString())
        assertEquals("do 5 grudnia\nPIT", n.extras.getCharSequence("android.bigText").toString())
        assertEquals("abc", NoteStore.shown(context))
        // The same note again: not shown again.
        context.getSystemService(NotificationManager::class.java).cancelAll()
        NoteCheck.check(context, get)
        assertTrue(notes.allNotifications.isEmpty())
        // No note, no id, not JSON: nothing.
        for (b in listOf("""{"note":null}""", """{"note":{"title":"x"}}""", "not json")) {
            answer = 200 to b
            assertEquals(Result.success(), NoteCheck.check(context, get))
        }
        assertTrue(notes.allNotifications.isEmpty())
        // A plain new note with the default title.
        answer = 200 to """{"note":{"body":"b","id":"def"}}"""
        NoteCheck.check(context, get)
        assertEquals(Notes.CHANNEL, notes.getNotification(Notes.ID).channelId)
        assertEquals("Księgowość", notes.getNotification(Notes.ID).extras.getString("android.title"))
        assertEquals(2, notes.notificationChannels.size)
        // Server trouble or no network: later. 401: the key goes.
        answer = 502 to ""
        assertEquals(Result.retry(), NoteCheck.check(context, get))
        assertEquals(Result.retry(), NoteCheck.check(context) { _, _ -> throw IOException("offline") })
        answer = 401 to ""
        assertEquals(Result.success(), NoteCheck.check(context, get))
        assertNull(NoteStore.key(context))
    }

    @Test
    fun notesOffWaitForTheNextCheck() {
        notes.setNotificationsEnabled(false)
        assertFalse(Notes.show(context, "t", "b", false))
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        NoteCheck.check(context) { _, _ -> 200 to note }
        assertTrue(notes.allNotifications.isEmpty())
        assertNull(NoteStore.shown(context))
    }

    /** A one-file HTTP server on 127.0.0.1: 200 with the note for "Bearer K", else 401; it notes each key header. */
    private fun fakeServer(requests: Int, seen: MutableList<String?>): ServerSocket {
        val server = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        thread(isDaemon = true) {
            repeat(requests) {
                server.accept().use { s ->
                    val head = s.getInputStream().bufferedReader().let { r -> generateSequence { r.readLine() }.takeWhile { it.isNotEmpty() }.toList() }
                    val auth = head.firstOrNull { it.startsWith("Authorization:", ignoreCase = true) }?.substringAfter(":")?.trim()
                    seen.add(auth)
                    val ok = auth == "Bearer K"
                    val b = (if (ok) note else """{"error":"unknown phone"}""").toByteArray()
                    val out = s.getOutputStream()
                    out.write("HTTP/1.1 ${if (ok) "200 OK" else "401 Unauthorized"}\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n".toByteArray())
                    out.write(b)
                    out.flush()
                }
            }
        }
        return server
    }

    @Test
    fun theWorkerAsksTheServerOverHttp() {
        val seen = mutableListOf<String?>()
        val server = fakeServer(5, seen)
        try {
            val base = "http://127.0.0.1:${server.localPort}"
            assertEquals(200 to note, httpGet("$base/api/note", "K"))
            assertEquals(401 to "", httpGet("$base/api/note", "bad"))
            assertEquals(listOf("Bearer K", "Bearer bad"), seen)
            NoteStore.setBase(context, base)
            NoteStore.setKey(context, "K")
            val worker = TestListenableWorkerBuilder<NoteCheck>(context).build()
            assertEquals(Result.success(), worker.doWork())
            assertEquals("abc", NoteStore.shown(context))
            // The note, then the calendar's list (this server's answer holds none); an open app needs only the note.
            assertEquals(4, seen.size)
            val open = TestListenableWorkerBuilder<NoteCheck>(context).setInputData(workDataOf(NoteSchedule.APP_OPEN to true)).build()
            assertEquals(Result.success(), open.doWork())
            assertEquals(5, seen.size)
        } finally {
            server.close()
        }
    }
}
