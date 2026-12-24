import Foundation

enum FirebaseAccountState: Equatable {
    case loading, unconfigured, signedOut
    case tour(SyncSession, String)
    case user(SyncSession, String)

    var session: SyncSession? {
        switch self {
        case let .tour(session, _), let .user(session, _): session
        default: nil
        }
    }

    func updated(uid: String?, name: String, createdUID: String? = nil) -> Self {
        guard let uid, !uid.isEmpty else { return .signedOut }
        if let session, session.uid == uid {
            // A late listener callback must preserve both the session and the tour decision.
            if case .tour = self { return .tour(session, name) }
            return .user(session, name)
        }
        let newSession = SyncSession(uid: uid, generation: UUID())
        return uid == createdUID ? .tour(newSession, name) : .user(newSession, name)
    }

    func finishingTour(for expected: SyncSession) -> Self {
        guard case let .tour(session, name) = self, session == expected else { return self }
        return .user(session, name)
    }
}
