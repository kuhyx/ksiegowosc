package com.kuhy.ksiegowosc_app

import android.app.Activity
import androidx.core.content.ContextCompat
import androidx.credentials.CredentialManager
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodChannel

/** The method channels the Dart side (lib/) calls, each with its handler. */
class Channels(private val activity: Activity) {
    /** The file chooser: MainActivity passes it the chooser's answer. */
    val files = Files(activity)

    /** The app's own calendar: MainActivity passes it the answer to its permission question. */
    val calendar = PhoneCalendarChannel(activity)

    fun install(messenger: BinaryMessenger) {
        MethodChannel(messenger, "ksiegowosc/passkeys").setMethodCallHandler(
            Passkeys(activity, CredentialManager.create(activity), ContextCompat.getMainExecutor(activity)),
        )
        MethodChannel(messenger, "ksiegowosc/backup").setMethodCallHandler(Backup(activity))
        MethodChannel(messenger, "ksiegowosc/notes").setMethodCallHandler(NoteChannel(activity))
        MethodChannel(messenger, "ksiegowosc/files").setMethodCallHandler(files)
        MethodChannel(messenger, "ksiegowosc/session").setMethodCallHandler(SessionChannel(activity))
        MethodChannel(messenger, "ksiegowosc/calendar").setMethodCallHandler(calendar)
        MethodChannel(messenger, "ksiegowosc/open").setMethodCallHandler(Opener(activity))
    }
}
