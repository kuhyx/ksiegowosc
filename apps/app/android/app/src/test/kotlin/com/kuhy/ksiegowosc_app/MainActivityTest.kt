package com.kuhy.ksiegowosc_app

import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.BinaryMessenger
import io.mockk.every
import io.mockk.mockk
import io.mockk.mockkClass
import io.mockk.verify
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * MainActivity and Channels: the engine gets the channels. A real engine needs Flutter's native library,
 * which a JVM test cannot load, so the engine is a fake and the activity is never started.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class MainActivityTest {
    @Test
    fun configureFlutterEngineInstallsTheChannels() {
        val activity = Robolectric.buildActivity(MainActivity::class.java).get()
        // FlutterActivity asks its delegate (made in onCreate) whether a host made the engine: a fake says no.
        val field = FlutterActivity::class.java.getDeclaredField("delegate").apply { isAccessible = true }
        field.set(activity, mockkClass(field.type.kotlin, relaxed = true))
        val messenger = mockk<BinaryMessenger>(relaxed = true)
        val engine = mockk<FlutterEngine>(relaxed = true)
        every { engine.dartExecutor.binaryMessenger } returns messenger
        val result = MainActivity::class.java.getDeclaredMethod(
            "onActivityResult", Int::class.java, Int::class.java, Intent::class.java,
        ).apply { isAccessible = true }
        val permission = MainActivity::class.java.getDeclaredMethod(
            "onRequestPermissionsResult", Int::class.java, Array<String>::class.java, IntArray::class.java,
        ).apply { isAccessible = true }
        permission.invoke(activity, 7, arrayOf<String>(), intArrayOf()) // before the engine: no channels yet
        result.invoke(activity, 1, 0, null) // before the engine: no channels yet
        activity.configureFlutterEngine(engine)
        for (name in listOf("ksiegowosc/passkeys", "ksiegowosc/backup", "ksiegowosc/notes", "ksiegowosc/files", "ksiegowosc/session", "ksiegowosc/calendar", "ksiegowosc/open")) {
            verify { messenger.setMessageHandler(name, any()) }
        }
        result.invoke(activity, 1, 0, null) // another request's answer: Files.kt leaves it
        permission.invoke(activity, 7, arrayOf<String>(), intArrayOf()) // the notes' answer: the calendar leaves it
    }
}
