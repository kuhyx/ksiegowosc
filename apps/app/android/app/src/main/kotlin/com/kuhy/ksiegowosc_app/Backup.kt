package com.kuhy.ksiegowosc_app

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Environment
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File

/** The backup copy (lib/backup_copy_native.dart): the folder for the packs, and Wi-Fi or not; and whether the phone
 *  has a network at all, for the bar the app shows while the PC does not answer (lib/offline_native.dart). */
class Backup(
    private val context: Context,
    private val sdk: Int = Build.VERSION.SDK_INT,
    private val documents: () -> File = { Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOCUMENTS) },
) : MethodChannel.MethodCallHandler {
    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "dir" -> result.success(dir().absolutePath)
            "unmetered" -> result.success(unmetered())
            "online" -> result.success(online())
            else -> result.notImplemented()
        }
    }

    /** Documents/ksiegowosc stays when the app is removed; Android 11+ lets an app write its own files there. */
    fun dir(): File {
        if (sdk >= Build.VERSION_CODES.R) {
            val pub = File(documents(), "ksiegowosc")
            try {
                pub.mkdirs()
                val probe = File(pub, ".probe")
                probe.writeText("ok")
                probe.delete()
                return pub
            } catch (_: Exception) {
                // fall through to the app's own folder
            }
        }
        return File(context.getExternalFilesDir(null) ?: context.filesDir, "backups").apply { mkdirs() }
    }

    /** Android says "metered" when no network is up, so this is false then too. */
    fun unmetered(): Boolean {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return false
        return !cm.isActiveNetworkMetered
    }

    /** A network is up that says it reaches the internet; null when Android gives no ConnectivityManager. */
    fun online(): Boolean? {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return null
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }
}
