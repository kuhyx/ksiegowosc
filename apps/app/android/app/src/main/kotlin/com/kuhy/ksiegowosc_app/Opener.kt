package com.kuhy.ksiegowosc_app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.core.content.FileProvider
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.io.File

/**
 * "url": opens the bank's login page (from POST /api/bank/link) in the phone's browser. Only https:// addresses.
 * "mail": opens an e-mail ready to send (lib/mail.dart: to, subject, text, a file's name and bytes) in the phone's
 * mail app; the file goes in the app's cache and to the mail app through a FileProvider (read-only, this one file).
 * "esign": a file to sign in mObywatel (lib/esign.dart: name, bytes, open): it goes to the phone's Downloads (where
 * mObywatel's Podpis osobisty picks it; the copy saved before is replaced), then mObywatel opens: at "mobywatel://"
 * its first screen, else that link.
 */
class Opener(private val activity: Activity) : MethodChannel.MethodCallHandler {
    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        when (call.method) {
            "url" -> url(call, result)
            "mail" -> mail(call, result)
            "esign" -> esign(call, result)
            else -> result.notImplemented()
        }
    }

    private fun url(call: MethodCall, result: MethodChannel.Result) {
        val url = call.argument<String>("url")
        if (url == null || !url.startsWith("https://")) return result.error("bad_url", "only https", null)
        start(Intent(Intent.ACTION_VIEW, Uri.parse(url)), result)
    }

    private fun mail(call: MethodCall, result: MethodChannel.Result) {
        val to = call.argument<String>("to") ?: return result.error("bad_mail", "no address", null)
        val send = Intent(Intent.ACTION_SEND)
            .putExtra(Intent.EXTRA_EMAIL, arrayOf(to))
            .putExtra(Intent.EXTRA_SUBJECT, call.argument<String>("subject") ?: "")
            .putExtra(Intent.EXTRA_TEXT, call.argument<String>("text") ?: "")
        // Only mail apps: a mailto: selector over the SEND that carries the file.
        send.selector = Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:"))
        val bytes = call.argument<ByteArray>("bytes")
        val name = call.argument<String>("name")
        if (bytes != null && name != null) {
            val dir = File(activity.cacheDir, "mail").apply { mkdirs() }
            val file = File(dir, File(name).name).apply { writeBytes(bytes) }
            val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.files", file)
            send.putExtra(Intent.EXTRA_STREAM, uri)
            send.clipData = ClipData.newRawUri(name, uri)
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        start(send, result)
    }

    private fun esign(call: MethodCall, result: MethodChannel.Result) {
        val open = call.argument<String>("open")
        if (open == null || !open.startsWith("mobywatel://")) return result.error("bad_url", "only mobywatel", null)
        val name = call.argument<String>("name")?.let { File(it).name }
        val bytes = call.argument<ByteArray>("bytes")
        if (name == null || bytes == null) return result.error("bad_file", "no file", null)
        val r = activity.contentResolver
        val downloads = MediaStore.Downloads.EXTERNAL_CONTENT_URI
        r.delete(downloads, "${MediaStore.MediaColumns.DISPLAY_NAME}=?", arrayOf(name))
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf")
        }
        val uri = r.insert(downloads, values) ?: return result.success(false)
        r.openOutputStream(uri)?.use { it.write(bytes) } ?: return result.success(false)
        val first = if (open == "mobywatel://") activity.packageManager.getLaunchIntentForPackage(MOBYWATEL) else null
        start(first ?: Intent(Intent.ACTION_VIEW, Uri.parse(open)), result)
    }

    private fun start(intent: Intent, result: MethodChannel.Result) {
        try {
            activity.startActivity(intent)
            result.success(true)
        } catch (e: ActivityNotFoundException) {
            result.success(false)
        }
    }

    private companion object {
        const val MOBYWATEL = "pl.nask.mobywatel"
    }
}
