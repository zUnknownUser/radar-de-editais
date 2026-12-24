import Foundation
actor RouterIdentity: SyncIdentity {
    var session: SyncSession?
    func set(_ value: SyncSession?) { session = value }
    func currentSession() async -> SyncSession? { session }
    func token(for: SyncSession, forceRefresh: Bool) async throws -> String { "test" }
}
struct RouterOffline: SyncRemote {
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage { throw SyncHTTPError.status(503) }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult { throw SyncHTTPError.status(503) }
}
@main struct RouterSmoke {
    @MainActor static func settle(_ router: AccountSessionRouter) async throws {
        for _ in 0..<300 {
            if !router.switching { return }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        fatalError("router timeout")
    }
    @MainActor static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-router-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let identity = RouterIdentity()
        let router = AccountSessionRouter(identity: identity, remote: RouterOffline(), root: root, namespace: "test")
        router.setSession(nil)
        try await settle(router)
        precondition(router.controller == nil && router.activeSession == nil && router.localError == nil)
        let a = SyncSession(uid: "a", generation: UUID())
        let b = SyncSession(uid: "b", generation: UUID())
        await identity.set(a); router.setSession(a)
        try await settle(router)
        precondition(router.activeSession == a)
        let first = router.controller!
        await first.start()
        let id = UUID().uuidString.lowercased()
        precondition(first.edit(.favorites, id: id, value: true))
        await identity.set(b); router.setSession(b)
        try await settle(router)
        precondition(router.activeSession == b)
        let other = router.controller!
        await other.start()
        precondition(other.snapshot.favorites.isEmpty)
        await identity.set(a); router.setSession(a)
        try await settle(router)
        let again = router.controller!
        await again.start()
        precondition(again.snapshot.favorites.count == 1 && again.snapshot.favorites[0].value)
        await identity.set(b); router.setSession(b)
        await identity.set(nil); router.setSession(nil)
        await identity.set(a); router.setSession(a)
        try await settle(router)
        precondition(router.activeSession == a)
        let latest = router.controller!
        await latest.start()
        precondition(latest.snapshot.favorites.count == 1 && latest.snapshot.favorites[0].value)
        let invalid = SyncSession(uid: "", generation: UUID())
        await identity.set(invalid); router.setSession(invalid)
        try await settle(router)
        precondition(router.controller == nil && router.activeSession == nil && router.localError != nil)
        await identity.set(nil); router.setSession(nil)
        try await settle(router)
        precondition(router.controller == nil && router.activeSession == nil && router.localError == nil)
        print("AccountSessionRouter PASS")
    }
}
