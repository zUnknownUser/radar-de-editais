import Foundation
import Combine
actor RecoveryIdentity: SyncIdentity {
    let session: SyncSession
    init(_ session: SyncSession) { self.session = session }
    func currentSession() async -> SyncSession? { session }
    func token(for session: SyncSession, forceRefresh: Bool) async throws -> String { "fake" }
}
actor RecoveryRemote: SyncRemote {
    var online = false
    private(set) var attempts = 0
    var rows: [String: SyncServerValue] = [:]
    func setOnline() { online = true }
    func advance(_ id: String) { rows[id] = .init(id: id, value: true, version: 2) }
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage {
        attempts += 1
        guard online else { throw SyncHTTPError.status(503) }
        return .init(items: kind == .favorites ? Array(rows.values) : [], nextOffset: nil)
    }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult {
        guard online else { throw SyncHTTPError.status(503) }
        let current = rows[sent.id]
        if let current, current.version != sent.version { return .init(value: current, conflict: true) }
        let saved = SyncServerValue(id: sent.id, value: sent.value, version: sent.version + 1)
        rows[sent.id] = saved
        return .init(value: saved, conflict: false)
    }
}
@main struct AccountRecoverySmoke {
    @MainActor static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-recovery-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let session = SyncSession(uid: "test", generation: UUID())
        let store = try SyncStore(root: root, namespace: "recovery", uid: session.uid)
        let remote = RecoveryRemote()
        let engine = SyncEngine(session: session, identity: RecoveryIdentity(session), remote: remote, store: store)
        let controller = AccountController(store: store, engine: engine)
        var events: [AccountController.Event] = []
        let subscription = controller.events.sink { events.append($0) }
        defer { subscription.cancel() }
        await controller.start()
        for _ in 0..<200 { if controller.networkIssue { break }; try await Task.sleep(nanoseconds: 10_000_000) }
        precondition(controller.networkIssue)
        // An automatic retry should keep the pending status without another alert.
        for _ in 0..<400 {
            if await remote.attempts >= 2, !controller.syncing { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        let attempts = await remote.attempts
        precondition(attempts >= 2 && events == [.syncPending])
        controller.retry()
        for _ in 0..<200 { if events.last == .syncFailed { break }; try await Task.sleep(nanoseconds: 10_000_000) }
        precondition(events == [.syncPending, .syncFailed])
        precondition(controller.edit(.favorites, id: "invalid", value: true))
        precondition(controller.markedIDs(.favorites).contains("invalid"))
        for _ in 0..<200 { if controller.queued == 0 { break }; try await Task.sleep(nanoseconds: 10_000_000) }
        precondition(controller.markedIDs(.favorites).isEmpty)
        precondition(controller.localError != nil && events.last == .localSaveFailed)
        let id = UUID().uuidString.lowercased()
        precondition(controller.edit(.favorites, id: id, value: true))
        for _ in 0..<200 { if controller.queued == 0 { break }; try await Task.sleep(nanoseconds: 10_000_000) }
        precondition(controller.pending == 1 && controller.snapshot.favorites[0].value)
        precondition(controller.localError == nil && events.last == .saved(.favorites, true))
        await remote.setOnline()
        controller.retry()
        for _ in 0..<300 { if controller.pending == 0 && !controller.networkIssue { break }; try await Task.sleep(nanoseconds: 10_000_000) }
        precondition(controller.pending == 0 && controller.snapshot.favorites[0].version == 1)
        await remote.advance(id)
        precondition(controller.edit(.favorites, id: id, value: false))
        for _ in 0..<300 { if !controller.conflicts.isEmpty { break }; try await Task.sleep(nanoseconds: 10_000_000) }
        precondition(controller.conflicts.count == 1 && controller.conflicts[0].1.conflict?.version == 2)
        precondition(controller.resolve(.favorites, id: id, useLocal: false))
        for _ in 0..<200 { if controller.queued == 0 && controller.conflicts.isEmpty { break }; try await Task.sleep(nanoseconds: 10_000_000) }
        let row = controller.snapshot.favorites[0]
        precondition(row.value && !row.dirty && row.version == 2)
        precondition(events == [
            .syncPending, .syncFailed, .localSaveFailed, .saved(.favorites, true), .syncRestored,
            .saved(.favorites, false), .conflicts, .conflictResolved
        ])
        controller.retry()
        for _ in 0..<200 {
            if events.last == .syncComplete { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(events.last == .syncComplete)
        await controller.close()
        print("AccountController recovery/conflict PASS")
    }
}
