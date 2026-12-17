package com.kuhy.ksiegowosc_app

import android.app.Activity
import android.os.CancellationSignal
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreatePublicKeyCredentialRequest
import androidx.credentials.CreatePublicKeyCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialException
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.Executor

/**
 * Passkeys for the Dart side (lib/passkey_native.dart) through Credential Manager.
 * Both calls take the server's WebAuthn options as JSON and return the WebAuthn response as JSON;
 * the server checks it. Android shows its own sheet and asks for the fingerprint.
 */
class Passkeys(
    private val activity: Activity,
    private val manager: CredentialManager,
    private val executor: Executor,
) : MethodChannel.MethodCallHandler {
    override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
        val json = call.arguments as? String
        if (json == null) {
            result.error("bad_args", "expected the options as a JSON string", null)
            return
        }
        when (call.method) {
            "create" -> create(json, result)
            "get" -> get(json, result)
            else -> result.notImplemented()
        }
    }

    private fun create(json: String, result: MethodChannel.Result) {
        manager.createCredentialAsync(
            activity,
            CreatePublicKeyCredentialRequest(json),
            CancellationSignal(),
            executor,
            object : CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException> {
                override fun onResult(r: CreateCredentialResponse) {
                    val k = r as? CreatePublicKeyCredentialResponse
                    if (k == null) result.error("wrong_type", "not a passkey", null)
                    else result.success(k.registrationResponseJson)
                }

                override fun onError(e: CreateCredentialException) =
                    result.error(e.type, e.message ?: e.type, null)
            },
        )
    }

    private fun get(json: String, result: MethodChannel.Result) {
        manager.getCredentialAsync(
            activity,
            GetCredentialRequest(listOf(GetPublicKeyCredentialOption(json))),
            CancellationSignal(),
            executor,
            object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
                override fun onResult(r: GetCredentialResponse) {
                    val k = r.credential as? PublicKeyCredential
                    if (k == null) result.error("wrong_type", "not a passkey", null)
                    else result.success(k.authenticationResponseJson)
                }

                override fun onError(e: GetCredentialException) =
                    result.error(e.type, e.message ?: e.type, null)
            },
        )
    }
}
