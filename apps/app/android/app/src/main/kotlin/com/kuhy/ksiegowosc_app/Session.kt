package com.kuhy.ksiegowosc_app

import android.content.Context
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File

/** The session cookie, kept in the app's private storage so a restart of the app keeps you signed in. The server
 *  ends it after 7 days or at sign-out; the app then drops it here too. allowBackup="false" keeps it off backups.
 *  "dir" names the folder for the app's copy of the PC's answers (lib/offline_native.dart): private, never backed up. */
class SessionChannel(private val context: Context) : MethodChannel.MethodCallHandler {
    private val prefs = context.getSharedPreferences("session", Context.MODE_PRIVATE)

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "get" -> result.success(prefs.getString("cookie", null))
            "set" -> {
                val v = call.argument<String>("cookie")
                prefs.edit().apply { if (v == null) remove("cookie") else putString("cookie", v) }.apply()
                result.success(null)
            }
            "dir" -> result.success(File(context.noBackupFilesDir, "offline").apply { mkdirs() }.absolutePath)
            else -> result.notImplemented()
        }
    }
}
