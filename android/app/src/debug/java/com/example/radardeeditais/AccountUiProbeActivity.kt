package com.example.radardeeditais
import android.app.Activity
import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.ui.Modifier
import java.util.concurrent.CopyOnWriteArrayList
private class FakeAccount : AccountGateway {
    private val callbacks = CopyOnWriteArrayList<(AccountIdentity?) -> Unit>()
    @Volatile override var current: AccountIdentity? = null
        private set
    fun switch(token: String?) {
        current = token?.let { AccountIdentity("mobile-probe-$it", "Conta ficticia $it") }
        callbacks.forEach { it(current) }
    }
    override fun listen(onChange: (AccountIdentity?) -> Unit): () -> Unit {
        callbacks.add(onChange); onChange(current); return { callbacks.remove(onChange); Unit }
    }
    override suspend fun signIn(activity: Activity): AccountIdentity { switch("test-a"); return requireNotNull(current) }
    override suspend fun idToken(uid: String, refresh: Boolean): String {
        check(uid == current?.uid)
        return uid.removePrefix("mobile-probe-")
    }
    override suspend fun signOut(context: Context) { switch(null) }
}
class AccountUiProbeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val account = FakeAccount()
        setContent {
            MaterialTheme {
                Column(Modifier.statusBarsPadding()) {
                    Row {
                        TextButton(onClick = { account.switch("test-a") }) { Text("Teste A") }
                        TextButton(onClick = { account.switch("test-b") }) { Text("Teste B") }
                        TextButton(onClick = { account.switch(null) }) { Text("Convidado") }
                    }
                    Box(Modifier.weight(1f)) { RemoteRadarApp("http://10.0.2.2:3001", account, "-ui-test") }
                }
            }
        }
    }
}
