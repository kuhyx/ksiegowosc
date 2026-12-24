package com.kuhy.ksiegowosc_app

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import kotlin.concurrent.thread

/** Notes.kt: a note's button ("Podpisz i wyślij spis"): shown from the server's note, POSTed with the key, the answer shown. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class NoteActTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val notes = shadowOf(context.getSystemService(NotificationManager::class.java))
    private val spis = "Podpisz i wyślij spis" to "/api/note/act/spis"

    @Before
    fun fresh() = NoteStore.clear(context)

    private fun shown() = notes.getNotification(Notes.ID)
    private fun body() = shown().extras.getCharSequence("android.bigText").toString()

    @Test
    fun theNoteCarriesItsButtonOnlyUnderActPaths() {
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        val acts = """[{"label":"Podpisz i wyślij spis","path":"/api/note/act/spis"},{"label":"x","path":"/api/books"},{"path":"/api/note/act/y"},5]"""
        NoteCheck.check(context) { _, _ -> 200 to """{"note":{"title":"T","body":"spis","id":"s1","actions":$acts}}""" }
        val a = shown().actions.single()
        assertEquals("Podpisz i wyślij spis", a.title)
        assertTrue(a.isAuthenticationRequired)
        val sent = shadowOf(a.actionIntent).savedIntent
        assertEquals(NoteActReceiver::class.java.name, sent.component!!.className)
        assertEquals("/api/note/act/spis", sent.getStringExtra(NoteActReceiver.PATH))
        assertEquals("Podpisz i wyślij spis", sent.getStringExtra(NoteActReceiver.LABEL))
    }

    @Test
    fun theTapShowsTheAnswerAndKeepsTheButtonWhenItDidNotGo() {
        NoteActReceiver.act(context, spis.first, spis.second) { _, _ -> error("not asked") }
        assertEquals("Zaloguj się w aplikacji, a potem spróbuj jeszcze raz.", body())
        assertEquals(1, shown().actions.size)
        NoteStore.setBase(context, "https://x/")
        NoteActReceiver.act(context, spis.first, spis.second) { _, _ -> null!! }
        NoteStore.setKey(context, "K")
        val asked = mutableListOf<Pair<String, String>>()
        NoteActReceiver.act(context, spis.first, spis.second) { u, k -> asked.add(u to k); 200 to """{"said":"Spis wysłany."}""" }
        assertEquals(listOf("https://x/api/note/act/spis" to "K"), asked)
        assertEquals("Spis wysłany.", body())
        assertNull(shown().actions)
        assertEquals(Notes.CHANNEL, shown().channelId)
        NoteActReceiver.act(context, spis.first, spis.second) { _, _ -> 400 to """{"error":"Brak podpisu."}""" }
        assertEquals("Brak podpisu.", body())
        assertEquals(Notes.URGENT, shown().channelId)
        assertEquals(1, shown().actions.size)
        NoteActReceiver.act(context, spis.first, spis.second) { _, _ -> 502 to "" }
        assertEquals("Serwer odpowiedział 502.", body())
        NoteActReceiver.act(context, spis.first, spis.second) { _, _ -> 200 to "{}" }
        assertEquals("Serwer odpowiedział 200.", body())
        NoteActReceiver.act(context, spis.first, spis.second) { _, _ -> throw IOException("offline") }
        assertEquals("Brak połączenia z komputerem: spróbuj jeszcze raz.", body())
    }

    @Test
    fun theReceiverPostsOffTheMainThread() {
        NoteStore.setBase(context, "https://x")
        NoteStore.setKey(context, "K")
        NoteActReceiver().onReceive(context, Intent()) // no path: nothing
        assertTrue(notes.allNotifications.isEmpty())
        val asked = mutableListOf<String>()
        NoteActReceiver { u, _ -> asked.add(u); 200 to """{"said":"ok"}""" }
            .onReceive(context, Intent().putExtra(NoteActReceiver.PATH, "/api/note/act/spis"))
        val until = System.currentTimeMillis() + 5_000
        while (notes.allNotifications.isEmpty() && System.currentTimeMillis() < until) Thread.sleep(10)
        assertEquals(listOf("https://x/api/note/act/spis"), asked)
        assertEquals("ok", body())
    }

    @Test
    fun httpPostSendsTheKeyAndReadsAnErrorToo() {
        val server = ServerSocket(0, 5, InetAddress.getByName("127.0.0.1"))
        val seen = mutableListOf<String>()
        thread(isDaemon = true) {
            for (code in listOf(200, 400)) {
                server.accept().use { s ->
                    val r = s.getInputStream().bufferedReader()
                    val head = generateSequence { r.readLine() }.takeWhile { it.isNotEmpty() }.toList()
                    seen.add(head.first())
                    seen.add(head.first { it.startsWith("Authorization:", ignoreCase = true) }.substringAfter(":").trim())
                    val b = (if (code == 200) """{"said":"ok"}""" else """{"error":"no"}""").toByteArray()
                    s.getOutputStream().apply {
                        write("HTTP/1.1 $code X\r\nContent-Type: application/json\r\nContent-Length: ${b.size}\r\nConnection: close\r\n\r\n".toByteArray())
                        write(b)
                        flush()
                    }
                }
            }
        }
        try {
            val url = "http://127.0.0.1:${server.localPort}/api/note/act/spis"
            assertEquals(200 to """{"said":"ok"}""", httpPost(url, "K"))
            assertEquals(400 to """{"error":"no"}""", httpPost(url, "K"))
            assertEquals(listOf("POST /api/note/act/spis HTTP/1.1", "Bearer K", "POST /api/note/act/spis HTTP/1.1", "Bearer K"), seen)
        } finally {
            server.close()
        }
    }
}
