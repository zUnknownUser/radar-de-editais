import Foundation

@main struct AccountTourSmoke {
    static func main() {
        let restored = FirebaseAccountState.loading.updated(uid: "a", name: "A")
        guard case .user = restored else { fatalError("Existing sessions skip the tour") }

        let created = FirebaseAccountState.signedOut.updated(uid: "b", name: "B", createdUID: "b")
        guard case let .tour(session, _) = created else { fatalError("Missing tour for a new user") }
        precondition(created.updated(uid: "b", name: "B") == created)
        let finished = created.finishingTour(for: session)
        precondition(finished == .user(session, "B"))
        precondition(finished.updated(uid: "b", name: "B") == finished)
        precondition(finished.finishingTour(for: session) == finished)

        let signedOut = created.updated(uid: nil, name: "")
        precondition(signedOut == .signedOut)
        let returning = signedOut.updated(uid: "b", name: "B")
        guard case let .user(next, _) = returning else { fatalError("Repeated tour after sign-out") }
        precondition(next != session)

        let other = created.updated(uid: "c", name: "C", createdUID: "b")
        guard case .user = other else { fatalError("Creation matched the wrong account") }
        let newAccount = signedOut.updated(uid: "c", name: "C", createdUID: "c")
        guard case .tour = newAccount else { fatalError("Missing tour for another new account") }
        precondition(newAccount.finishingTour(for: session) == newAccount)
        print("AccountTour smoke PASS")
    }
}
