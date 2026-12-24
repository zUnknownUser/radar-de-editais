package com.example.radardeeditais

data class AccountIdentity(val uid: String, val name: String?, val needsTour: Boolean = false)

// A creation event belongs to this sign-in only. Restoring an existing session
// starts with an empty state, even when the user has never used this device.
internal class AccountTourState {
    enum class Method { Login, Register, Google }

    private var method: Method? = null
    private var pendingUid: String? = null

    @Synchronized fun begin(method: Method) {
        check(this.method == null)
        this.method = method
    }

    @Synchronized fun complete(uid: String?, isNewUser: Boolean = false) {
        pendingUid = when (method) {
            Method.Register -> uid
            Method.Google -> uid?.takeIf { isNewUser }
            else -> null
        }
        method = null
    }

    @Synchronized fun visible(identity: AccountIdentity?): AccountIdentity? {
        // Firebase may expose the user before AuthResult identifies a new account.
        if (method != null) return null
        return if (identity != null && identity.uid == pendingUid) identity.copy(needsTour = true)
        else identity
    }

    @Synchronized fun accountChanged(uid: String?) {
        if (method == null && uid != pendingUid) pendingUid = null
    }

    @Synchronized fun finish(uid: String) {
        if (pendingUid == uid) pendingUid = null
    }
}
