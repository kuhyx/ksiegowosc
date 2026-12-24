package com.kuhy.ksiegowosc_app

import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine

/** The Flutter app; the Android side of its method channels is in Channels.kt. */
class MainActivity : FlutterActivity() {
    private var channels: Channels? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        channels = Channels(this).also { it.install(flutterEngine.dartExecutor.binaryMessenger) }
    }

    /** The file chooser's answer goes to Files.kt. */
    @Deprecated("FlutterActivity still hands results here")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        channels?.files?.onResult(requestCode, resultCode, data)
    }

    /** The answer to the question about the calendar goes to PhoneCalendar.kt. */
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        channels?.calendar?.onPermission(requestCode)
    }
}
