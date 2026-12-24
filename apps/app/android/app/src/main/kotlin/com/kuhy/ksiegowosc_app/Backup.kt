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

    /**
     * Documents/ksiegowosc stays when the app is removed; Android 11+ lets an app write its own files there. The
     * files of another app, or of this one before it was installed again, it hides from the list, and nobody else
     * may read or replace them: a `restore-line.age` left there by another install blocks every copy.
     * Then ksiegowosc-2 is the folder, and so on.
     */
    fun dir(): File {
        if (sdk >= Build.VERSION_CODES.R) {
            for (i in 1..9) {
                val pub = File(documents(), if (i == 1) "ksiegowosc" else "ksiegowosc-$i")
                if (ours(pub)) return pub
            }
        }
        return File(context.getExternalFilesDir(null) ?: context.filesDir, "backups").apply { mkdirs() }
    }

    /** Made just now, or with a file in it that we may see: [MARK], or one from before there was a mark. */
    private fun ours(d: File): Boolean = try {
        val mine = d.mkdirs() || !d.listFiles { f -> f.isFile }.isNullOrEmpty()
        if (mine) File(d, MARK).writeText("ok")
        mine
    } catch (_: Exception) {
        false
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

    companion object {
        const val MARK = ".moje"
    }
}
