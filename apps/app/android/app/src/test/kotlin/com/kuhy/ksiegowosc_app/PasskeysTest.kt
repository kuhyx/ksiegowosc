package com.kuhy.ksiegowosc_app

import android.app.Activity
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreatePasswordResponse
import androidx.credentials.CreatePublicKeyCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialResponse
import androidx.credentials.PasswordCredential
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.CreateCredentialCancellationException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import io.mockk.every
import io.mockk.mockk
import io.mockk.slot
import io.mockk.verify
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** Passkeys.kt with a fake Credential Manager: each answer and error goes back to Dart as it should. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PasskeysTest {
    private val activity = Robolectric.buildActivity(Activity::class.java).get()
    private val manager = mockk<CredentialManager>(relaxed = true)
    private val passkeys = Passkeys(activity, manager) { it.run() }
    private val created = slot<CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException>>()
    private val got = slot<CredentialManagerCallback<GetCredentialResponse, GetCredentialException>>()
    private val options = """{"challenge":"Yw","rp":{"id":"books.example.test","name":"B"},""" +
        """"user":{"id":"dQ","name":"u","displayName":"U"},"pubKeyCredParams":[{"type":"public-key","alg":-7}]}"""

    init {
        every { manager.createCredentialAsync(any(), any(), any(), any(), capture(created)) } returns Unit
        every { manager.getCredentialAsync(any(), any<androidx.credentials.GetCredentialRequest>(), any(), any(), capture(got)) } returns Unit
    }

    private fun call(method: String, args: Any?): MethodChannel.Result =
        mockk<MethodChannel.Result>(relaxed = true).also { passkeys.onMethodCall(MethodCall(method, args), it) }

    @Test
    fun badArgumentsAndUnknownCalls() {
        call("create", null).let { r -> verify { r.error("bad_args", "expected the options as a JSON string", null) } }
        call("delete", "{}").let { r -> verify { r.notImplemented() } }
    }

    @Test
    fun create() {
        val ok = call("create", options)
        created.captured.onResult(CreatePublicKeyCredentialResponse("""{"id":"k1"}"""))
        verify { ok.success("""{"id":"k1"}""") }
        val wrong = call("create", options)
        created.captured.onResult(CreatePasswordResponse())
        verify { wrong.error("wrong_type", "not a passkey", null) }
        val no = call("create", options)
        created.captured.onError(CreateCredentialCancellationException("closed"))
        verify { no.error(CreateCredentialCancellationException("x").type, "closed", null) }
        val bare = call("create", options)
        val e = CreateCredentialCancellationException(null)
        created.captured.onError(e)
        verify { bare.error(e.type, e.type, null) }
    }

    @Test
    fun get() {
        val ok = call("get", options)
        got.captured.onResult(GetCredentialResponse(PublicKeyCredential("""{"id":"k2"}""")))
        verify { ok.success("""{"id":"k2"}""") }
        val wrong = call("get", options)
        got.captured.onResult(GetCredentialResponse(PasswordCredential("u", "p")))
        verify { wrong.error("wrong_type", "not a passkey", null) }
        val no = call("get", options)
        got.captured.onError(GetCredentialCancellationException("closed"))
        verify { no.error(GetCredentialCancellationException("x").type, "closed", null) }
        val bare = call("get", options)
        val e = GetCredentialCancellationException(null)
        got.captured.onError(e)
        verify { bare.error(e.type, e.type, null) }
    }
}
