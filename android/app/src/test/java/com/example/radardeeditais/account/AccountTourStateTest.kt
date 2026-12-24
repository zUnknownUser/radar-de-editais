package com.example.radardeeditais

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class AccountTourStateTest {
    private val account = AccountIdentity("a", null)
    private val other = AccountIdentity("b", null)

    @Test fun earlyFirebaseListenerDoesNotOpenCatalogBeforeRegistrationResult() {
        val state = AccountTourState()
        state.begin(AccountTourState.Method.Register)
        assertNull(state.visible(account))
        state.complete(account.uid)
        val tour = account.copy(needsTour = true)
        assertEquals(tour, state.visible(account))
        // A new Activity reads the same pending event until skip or completion.
        assertEquals(tour, state.visible(account))
        state.finish(other.uid)
        assertEquals(tour, state.visible(account))
        state.finish(account.uid)
        assertEquals(account, state.visible(account))
        assertEquals(account, state.visible(account))
    }

    @Test fun onlyGoogleAccountCreationTriggersTour() {
        val state = AccountTourState()
        state.begin(AccountTourState.Method.Google)
        assertNull(state.visible(account))
        state.complete(account.uid, isNewUser = true)
        assertEquals(account.copy(needsTour = true), state.visible(account))
        state.accountChanged(null)
        assertNull(state.visible(null))
        assertEquals(account, state.visible(account))
        state.begin(AccountTourState.Method.Google)
        state.complete(account.uid, isNewUser = false)
        assertEquals(account, state.visible(account))
    }

    @Test fun restoredSessionsAndReturningUsersDoNotTriggerTour() {
        val state = AccountTourState()
        assertEquals(account, state.visible(account))
        state.begin(AccountTourState.Method.Login)
        state.complete(account.uid)
        assertEquals(account, state.visible(account))
        state.begin(AccountTourState.Method.Register)
        state.complete(other.uid)
        assertEquals(other.copy(needsTour = true), state.visible(other))
        assertEquals(other, AccountTourState().visible(other))
        state.accountChanged(account.uid)
        assertEquals(account, state.visible(account))
        assertEquals(other, state.visible(other))
    }

    @Test fun failedRegistrationDoesNotBlockNextLogin() {
        val state = AccountTourState()
        state.begin(AccountTourState.Method.Register)
        state.complete(null)
        assertNull(state.visible(null))
        state.begin(AccountTourState.Method.Login)
        state.complete(account.uid)
        assertEquals(account, state.visible(account))
    }
}
