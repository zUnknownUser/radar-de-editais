package com.example.radardeeditais
import android.app.Activity
import android.content.Context
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.gms.tasks.Task
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
data class AccountIdentity(val uid: String, val name: String?)
private suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { continuation ->
    addOnSuccessListener { if (continuation.isActive) continuation.resume(it) }
    addOnFailureListener { if (continuation.isActive) continuation.resumeWithException(it) }
    addOnCanceledListener { continuation.cancel() }
}
interface AccountGateway {
    val current: AccountIdentity?
    fun listen(onChange: (AccountIdentity?) -> Unit): () -> Unit
    suspend fun signIn(activity: Activity): AccountIdentity
    suspend fun signInEmail(email: String, password: String): AccountIdentity = error("E-mail indisponivel")
    suspend fun registerEmail(email: String, password: String): AccountIdentity = error("E-mail indisponivel")
    suspend fun resetPassword(email: String) { error("E-mail indisponivel") }
    suspend fun idToken(uid: String, refresh: Boolean): String
    suspend fun signOut(context: Context)
}
class FirebaseAccount private constructor(private val auth: FirebaseAuth, private val webClientId: String) : AccountGateway {
    override val current: AccountIdentity?
        get() = auth.currentUser?.let { AccountIdentity(it.uid, it.displayName ?: it.email) }
    override fun listen(onChange: (AccountIdentity?) -> Unit): () -> Unit {
        val listener = FirebaseAuth.AuthStateListener { onChange(current) }
        auth.addAuthStateListener(listener)
        return { auth.removeAuthStateListener(listener) }
    }
    override suspend fun signIn(activity: Activity): AccountIdentity {
        val option = GetGoogleIdOption.Builder().setServerClientId(webClientId).setFilterByAuthorizedAccounts(false).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val credential = CredentialManager.create(activity).getCredential(activity, request).credential
        require(credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
        val googleToken = GoogleIdTokenCredential.createFrom(credential.data).idToken
        val result = auth.signInWithCredential(GoogleAuthProvider.getCredential(googleToken, null)).awaitResult()
        val user = requireNotNull(result.user)
        return AccountIdentity(user.uid, user.displayName)
    }
    override suspend fun signInEmail(email: String, password: String): AccountIdentity {
        val user = requireNotNull(auth.signInWithEmailAndPassword(email, password).awaitResult().user)
        return AccountIdentity(user.uid, user.displayName ?: user.email)
    }
    override suspend fun registerEmail(email: String, password: String): AccountIdentity {
        val user = requireNotNull(auth.createUserWithEmailAndPassword(email, password).awaitResult().user)
        return AccountIdentity(user.uid, user.displayName ?: user.email)
    }
    override suspend fun resetPassword(email: String) { auth.sendPasswordResetEmail(email).awaitResult() }
    override suspend fun idToken(uid: String, refresh: Boolean): String {
        val user = requireNotNull(auth.currentUser)
        require(user.uid == uid)
        val token = requireNotNull(user.getIdToken(refresh).awaitResult().token)
        check(auth.currentUser?.uid == uid)
        return token
    }
    override suspend fun signOut(context: Context) {
        auth.signOut()
        if (webClientId.isNotEmpty()) CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
    }
    companion object {
        fun configured(context: Context): FirebaseAccount? {
            val c = context.applicationContext
            val appId = c.getString(R.string.radar_firebase_app_id).trim()
            val apiKey = c.getString(R.string.radar_firebase_api_key).trim()
            val project = c.getString(R.string.radar_firebase_project_id).trim()
            val web = c.getString(R.string.radar_google_web_client_id).trim()
            if (listOf(appId, apiKey, project).any { it.isEmpty() }) return null
            val opts = FirebaseOptions.Builder().setApplicationId(appId).setApiKey(apiKey).setProjectId(project).build()
            val app = FirebaseApp.getApps(c).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME } ?: FirebaseApp.initializeApp(c, opts)
            if (app.options.applicationId != appId || app.options.projectId != project || app.options.apiKey != apiKey) return null
            return FirebaseAccount(FirebaseAuth.getInstance(app), web)
        }
    }
}
