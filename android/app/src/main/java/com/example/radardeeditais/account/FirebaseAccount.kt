package com.example.radardeeditais
import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.gms.tasks.Task
import com.google.android.libraries.identity.googleid.GetGoogleIdOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.auth.AuthResult
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.GoogleAuthProvider
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
internal class GoogleSignInNotConfigured : Exception()
internal tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> if (baseContext === this) null else baseContext.findActivity()
    else -> null
}
private suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { continuation ->
    addOnSuccessListener { if (continuation.isActive) continuation.resume(it) }
    addOnFailureListener { if (continuation.isActive) continuation.resumeWithException(it) }
    addOnCanceledListener { continuation.cancel() }
}
interface AccountGateway {
    val current: AccountIdentity?
    val googleAvailable: Boolean get() = true
    fun finishTour(uid: String) {}
    fun listen(onChange: (AccountIdentity?) -> Unit): () -> Unit
    suspend fun signIn(activity: Activity): AccountIdentity
    suspend fun signInEmail(email: String, password: String): AccountIdentity = error("E-mail indisponivel")
    suspend fun registerEmail(email: String, password: String): AccountIdentity = error("E-mail indisponivel")
    suspend fun resetPassword(email: String) { error("E-mail indisponivel") }
    suspend fun idToken(uid: String, refresh: Boolean): String
    suspend fun signOut(context: Context)
}
class FirebaseAccount private constructor(private val auth: FirebaseAuth, private val webClientId: String) : AccountGateway {
    private val tour = AccountTourState()
    private val observers = mutableSetOf<(AccountIdentity?) -> Unit>()
    private val listener = FirebaseAuth.AuthStateListener { publish() }

    override val googleAvailable: Boolean get() = webClientId.isNotBlank()
    override val current: AccountIdentity?
        get() = tour.visible(auth.currentUser?.takeUnless { it.isAnonymous }?.let {
            AccountIdentity(it.uid, it.displayName ?: it.email)
        })

    private fun publish() {
        val identity = current
        tour.accountChanged(identity?.uid)
        observers.toList().forEach { it(identity) }
    }

    override fun listen(onChange: (AccountIdentity?) -> Unit): () -> Unit {
        observers.add(onChange)
        if (observers.size == 1) auth.addAuthStateListener(listener)
        onChange(current)
        return {
            observers.remove(onChange)
            if (observers.isEmpty()) auth.removeAuthStateListener(listener)
        }
    }

    override fun finishTour(uid: String) {
        tour.finish(uid)
        publish()
    }

    private suspend fun authenticate(
        method: AccountTourState.Method,
        start: () -> Task<AuthResult>
    ): AccountIdentity = suspendCancellableCoroutine { continuation ->
        tour.begin(method)
        val task = try {
            start()
        } catch (e: Exception) {
            tour.complete(null)
            throw e
        }
        // This listener must survive Activity recreation. An old, cancelled form
        // should not prevent a new Activity from receiving the Firebase result.
        task.addOnCompleteListener { completed ->
            val result = if (completed.isSuccessful) completed.result else null
            val uid = result?.user?.uid
            tour.complete(uid, result?.additionalUserInfo?.isNewUser == true)
            publish()
            if (continuation.isActive) {
                val identity = current
                when {
                    completed.isCanceled -> continuation.cancel()
                    !completed.isSuccessful -> continuation.resumeWithException(
                        completed.exception ?: IllegalStateException("Sign-in failed")
                    )
                    identity == null || identity.uid != uid ->
                        continuation.resumeWithException(IllegalStateException("Account changed"))
                    else -> continuation.resume(identity)
                }
            }
        }
    }

    override suspend fun signIn(activity: Activity): AccountIdentity {
        if (!googleAvailable) throw GoogleSignInNotConfigured()
        val option = GetGoogleIdOption.Builder().setServerClientId(webClientId).setFilterByAuthorizedAccounts(false).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val credential = CredentialManager.create(activity).getCredential(activity, request).credential
        require(credential is CustomCredential && credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
        val googleToken = GoogleIdTokenCredential.createFrom(credential.data).idToken
        return authenticate(AccountTourState.Method.Google) {
            auth.signInWithCredential(GoogleAuthProvider.getCredential(googleToken, null))
        }
    }
    override suspend fun signInEmail(email: String, password: String): AccountIdentity {
        return authenticate(AccountTourState.Method.Login) {
            auth.signInWithEmailAndPassword(email, password)
        }
    }
    override suspend fun registerEmail(email: String, password: String): AccountIdentity {
        return authenticate(AccountTourState.Method.Register) {
            auth.createUserWithEmailAndPassword(email, password)
        }
    }
    override suspend fun resetPassword(email: String) { auth.sendPasswordResetEmail(email).awaitResult() }
    override suspend fun idToken(uid: String, refresh: Boolean): String {
        val user = requireNotNull(auth.currentUser)
        require(!user.isAnonymous && user.uid == uid)
        val token = requireNotNull(user.getIdToken(refresh).awaitResult().token)
        check(auth.currentUser?.uid == uid)
        return token
    }
    override suspend fun signOut(context: Context) {
        auth.signOut()
        publish()
        if (googleAvailable) CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
    }
    companion object {
        // Keep the in-flight operation and tour in memory across rotations.
        private var shared: FirebaseAccount? = null
        @Synchronized fun configured(context: Context): FirebaseAccount? {
            val c = context.applicationContext
            val appId = c.getString(R.string.radar_firebase_app_id).trim()
            val apiKey = c.getString(R.string.radar_firebase_api_key).trim()
            val project = c.getString(R.string.radar_firebase_project_id).trim()
            val web = c.getString(R.string.radar_google_web_client_id).trim()
            if (listOf(appId, apiKey, project).any { it.isEmpty() }) return null
            val opts = FirebaseOptions.Builder().setApplicationId(appId).setApiKey(apiKey).setProjectId(project).build()
            val app = FirebaseApp.getApps(c).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME } ?: FirebaseApp.initializeApp(c, opts)
            if (app.options.applicationId != appId || app.options.projectId != project || app.options.apiKey != apiKey) return null
            val auth = FirebaseAuth.getInstance(app)
            shared?.takeIf { it.auth === auth && it.webClientId == web }?.let { return it }
            return FirebaseAccount(auth, web).also { shared = it }
        }
    }
}
