import Foundation
actor OfflineIdentity: SyncIdentity {
    let session: SyncSession
    init(_ session: SyncSession) { self.session = session }
    func currentSession() async -> SyncSession? { session }
    func token(for session: SyncSession, forceRefresh: Bool) async throws -> String { "test" }
}
struct OfflineRemote: SyncRemote {
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage { throw SyncHTTPError.status(503) }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult { throw SyncHTTPError.status(503) }
}
@main struct AccountControllerSmoke {
    @MainActor static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-controller-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let session = SyncSession(uid: "test-controller", generation: UUID())
        let store = try SyncStore(root: root, namespace: "test", uid: session.uid)
        let engine = SyncEngine(session: session, identity: OfflineIdentity(session), remote: OfflineRemote(), store: store)
        let controller = AccountController(store: store, engine: engine)
        await controller.start()
        for _ in 0..<200 {
            if controller.networkIssue { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(controller.networkIssue && controller.loaded)
        let id = UUID().uuidString.lowercased()
        precondition(controller.edit(.favorites, id: "../bad", value: true))
        precondition(controller.edit(.favorites, id: id, value: true))
        precondition(controller.edit(.favorites, id: id, value: false))
        precondition(controller.edit(.favorites, id: id, value: true))
        let c1 = Task { await controller.close() }
        let c2 = Task { await controller.close() }
        await c1.value; await c2.value
        precondition(!controller.loaded && controller.queued == 0 && controller.localError != nil)
        precondition(!controller.edit(.favorites, id: id, value: false))
        let reopened = try SyncStore(root: root, namespace: "test", uid: session.uid)
        let rows = await reopened.snapshot(.favorites)
        precondition(rows.count == 1 && rows[0].value && rows[0].dirty && rows[0].revision == 3)
        let other = try SyncStore(root: root, namespace: "test", uid: "other")
        let otherRows = await other.snapshot(.favorites)
        precondition(otherRows.isEmpty)
        print("AccountController offline/drain PASS")
    }
}
