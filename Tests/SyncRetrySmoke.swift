import Foundation
enum SimulatedNetworkFailure: Error { case dropped }
struct RetryIdentity: SyncIdentity {
    let session: SyncSession
    func currentSession() async -> SyncSession? { session }
    func token(for expected: SyncSession, forceRefresh: Bool) async throws -> String {
        guard expected == session else { throw SyncEngineError.accountChanged }
        return "fake-token"
    }
}
actor FaultRemote: SyncRemote {
    let loseReply: Bool
    var first = true
    var row: SyncServerValue?
    var commits = 0
    var puts = 0
    init(loseReply: Bool) { self.loseReply = loseReply }
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage {
        precondition(offset == 0 && token == "fake-token")
        return SyncPage(items: kind == .favorites ? row.map { [$0] } ?? [] : [], nextOffset: nil)
    }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult {
        precondition(kind == .favorites && token == "fake-token")
        puts += 1
        if first {
            first = false
            if loseReply {
                row = SyncServerValue(id: sent.id, value: sent.value, version: sent.version + 1)
                commits += 1
            }
            throw SimulatedNetworkFailure.dropped
        }
        if let current = row, current.version != sent.version {
            return SyncPutResult(value: current, conflict: true)
        }
        let saved = SyncServerValue(id: sent.id, value: sent.value, version: sent.version + 1)
        row = saved
        commits += 1
        return SyncPutResult(value: saved, conflict: false)
    }
    func counts() -> (Int, Int) { (puts, commits) }
    func current() -> SyncServerValue? { row }
}
@main struct SyncRetrySmoke {
    static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-retry-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        for loseReply in [false, true] {
            let session = SyncSession(uid: "test-user", generation: UUID())
            let store = try SyncStore(root: root, namespace: loseReply ? "lost" : "offline", uid: session.uid)
            let remote = FaultRemote(loseReply: loseReply)
            let engine = SyncEngine(session: session, identity: RetryIdentity(session: session), remote: remote, store: store)
            let id = UUID().uuidString.lowercased()
            try await store.edit(.favorites, id: id, value: true)
            do { try await engine.sync(); fatalError("expected simulated failure") }
            catch SimulatedNetworkFailure.dropped { }
            let pending = await store.snapshot(.favorites)
            let before = await remote.current()
            precondition(pending.count == 1 && pending[0].dirty && pending[0].version == 0)
            precondition(loseReply ? before?.version == 1 : before == nil)
            try await engine.sync()
            let done = await store.snapshot(.favorites)
            let saved = await remote.current()
            let counts = await remote.counts()
            precondition(done.count == 1 && done[0].value && !done[0].dirty && done[0].version == 1 && done[0].conflict == nil)
            precondition(saved?.id == id && saved?.value == true && saved?.version == 1)
            precondition(counts.0 == 2 && counts.1 == 1)
        }
        print("SyncRetry smoke PASS")
    }
}
