package com.kuhy.ksiegowosc_app

import android.app.Activity
import android.content.Intent
import android.provider.OpenableColumns
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel

/**
 * "Wyślij plik" in Dokumenty firmy (lib/files.dart): Android's own file chooser, then the file's name and bytes.
 * Needs no storage permission: the chooser grants this one file. MainActivity hands back the chooser's answer.
 */
class Files(private val activity: Activity) : MethodChannel.MethodCallHandler {
    private var pending: MethodChannel.Result? = null

    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        if (call.method != "pick") return result.notImplemented()
        pending?.success(null) // a chooser left open: that one picked nothing
        pending = result
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
        activity.startActivityForResult(intent, REQUEST)
    }

    /** The chooser's answer: {name, bytes}, or null when you backed out. False for another request's answer. */
    fun onResult(request: Int, code: Int, data: Intent?): Boolean {
        if (request != REQUEST) return false
        val r = pending ?: return true
        pending = null
        val uri = data?.data
        if (code != Activity.RESULT_OK || uri == null) {
            r.success(null)
            return true
        }
        try {
            val resolver = activity.contentResolver
            val name = resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            } ?: "plik"
            val bytes = resolver.openInputStream(uri)!!.use { it.readBytes() }
            r.success(mapOf("name" to name, "bytes" to bytes))
        } catch (e: Exception) {
            r.error("read", e.message, null)
        }
        return true
    }

    companion object {
        const val REQUEST = 4711
    }
}
