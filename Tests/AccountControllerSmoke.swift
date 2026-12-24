import Foundation
import Combine
actor OfflineIdentity: SyncIdentity {
    let session: SyncSession
    init(_ session: SyncSession) { self.session = session }
    func currentSession() async -> SyncSession? { session }
    func token(for session: SyncSession, forceRefresh: Bool) async throws -> String { "test" }
}
struct OfflineRemote: SyncRemote {
    var status = 503
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage { throw SyncHTTPError.status(status) }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult { throw SyncHTTPError.status(status) }
}
actor PartialRemote: SyncRemote {
    let unavailable: String
    private var published = false
    private(set) var attempts = [String: Int]()
    private(set) var pages = 0

    init(unavailable: String) { self.unavailable = unavailable }
    func publish() { published = true }
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage {
        pages += 1
        return SyncPage(items: [], nextOffset: nil)
    }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult {
        attempts[sent.id, default: 0] += 1
        if sent.id == unavailable && !published { throw SyncHTTPError.status(404) }
        return SyncPutResult(value: .init(id: sent.id, value: sent.value, version: sent.version + 1), conflict: false)
    }
}
@main struct AccountControllerSmoke {
    @MainActor static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-controller-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let session = SyncSession(uid: "test-controller", generation: UUID())
        let store = try SyncStore(root: root, namespace: "test", uid: session.uid)
        let engine = SyncEngine(session: session, identity: OfflineIdentity(session), remote: OfflineRemote(), store: store)
        let controller = AccountController(store: store, engine: engine)
        var events: [AccountController.Event] = []
        let subscription = controller.events.sink { events.append($0) }
        defer { subscription.cancel() }
        await controller.start()
        for _ in 0..<200 {
            if controller.networkIssue { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(controller.networkIssue && controller.loaded)
        let topic = UUID().uuidString.lowercased()
        precondition(controller.edit(.progress, id: topic, value: true, label: "Direito Administrativo"))
        precondition(controller.markedIDs(.progress).contains(topic))
        precondition(controller.markedIDs(.favorites).isEmpty)
        precondition(controller.edit(.progress, id: topic, value: false))
        precondition(!controller.markedIDs(.progress).contains(topic))
        precondition(events == [.syncPending])
        for _ in 0..<200 {
            if controller.queued == 0 { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(events == [.syncPending, .saved(.progress, true), .saved(.progress, false)])
        let id = UUID().uuidString.lowercased()
        precondition(controller.edit(.favorites, id: "../bad", value: true))
        precondition(controller.edit(.favorites, id: id, value: true))
        precondition(controller.edit(.favorites, id: id, value: false))
        precondition(controller.edit(.favorites, id: id, value: true))
        let c1 = Task { await controller.close() }
        let c2 = Task { await controller.close() }
        await c1.value; await c2.value
        precondition(!controller.loaded && controller.queued == 0 && controller.localError != nil)
        precondition(!controller.canEdit && controller.markedIDs(.favorites) == [id])
        precondition(!controller.edit(.favorites, id: id, value: false))
        let reopened = try SyncStore(root: root, namespace: "test", uid: session.uid)
        let rows = await reopened.snapshot(.favorites)
        let progress = await reopened.snapshot(.progress)
        precondition(progress.first?.label == "Direito Administrativo")
        precondition(rows.count == 1 && rows[0].value && rows[0].dirty && rows[0].revision == 3)
        let expired = SyncEngine(session: session, identity: OfflineIdentity(session), remote: OfflineRemote(status: 401), store: reopened)
        let restored = AccountController(store: reopened, engine: expired)
        var restoredEvents: [AccountController.Event] = []
        let restoredSubscription = restored.events.sink { restoredEvents.append($0) }
        defer { restoredSubscription.cancel() }
        await restored.start()
        for _ in 0..<200 {
            if restored.authIssue { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(restored.snapshot.favorites.count == 1 && restoredEvents == [.syncAuth])
        restored.requireAuthentication()
        precondition(restoredEvents == [.syncAuth] && !restored.networkIssue)
        await restored.close()
        let other = try SyncStore(root: root, namespace: "test", uid: "other")
        let otherRows = await other.snapshot(.favorites)
        precondition(otherRows.isEmpty)
        try await partialFailure(root: root, session: session)
        try await storageFailure(root: root, session: session)
        print("AccountController offline/drain PASS")
    }

    @MainActor static func partialFailure(root: URL, session: SyncSession) async throws {
        let store = try SyncStore(root: root, namespace: "partial", uid: session.uid)
        let a = "00000000-0000-4000-8000-000000000001"
        let b = "00000000-0000-4000-8000-000000000002"
        let topic = UUID().uuidString.lowercased()
        try await store.edit(.favorites, id: a, value: true)
        try await store.edit(.favorites, id: b, value: true)
        try await store.edit(.progress, id: topic, value: true)
        let remote = PartialRemote(unavailable: a)
        let engine = SyncEngine(session: session, identity: OfflineIdentity(session), remote: remote, store: store)
        let controller = AccountController(store: store, engine: engine)
        var events: [AccountController.Event] = []
        let subscription = controller.events.sink { events.append($0) }
        defer { subscription.cancel() }
        await controller.start()
        for _ in 0..<200 {
            if controller.unavailableCount == 1 && !controller.syncing { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(controller.pending == 1 && controller.unavailableCount == 1 && !controller.networkIssue)
        precondition(controller.markedIDs(.favorites) == [a, b] && controller.markedIDs(.progress) == [topic])
        let attempts = await remote.attempts
        precondition(attempts == [a: 1, b: 1, topic: 1] && events == [.syncUnavailable])
        try await Task.sleep(nanoseconds: 350_000_000)
        let pages = await remote.pages
        precondition(pages == 2 && events == [.syncUnavailable])
        controller.requestSync()
        for _ in 0..<200 {
            if await remote.pages >= 4, !controller.syncing { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        let unchanged = await remote.attempts
        precondition(unchanged == attempts && events == [.syncUnavailable])
        await controller.close()
        let recovered = try SyncStore(root: root, namespace: "partial", uid: session.uid)
        let disk = await recovered.snapshot(.favorites)
        precondition(disk.first?.id == a && disk.first?.unavailable == true && disk.first?.value == true)
        let newEngine = SyncEngine(session: session, identity: OfflineIdentity(session), remote: remote, store: recovered)
        let next = AccountController(store: recovered, engine: newEngine)
        await next.start()
        for _ in 0..<200 {
            if await remote.pages >= 6, !next.syncing { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        await remote.publish()
        next.retry()
        for _ in 0..<200 {
            if next.pending == 0 && next.catalogRevision > 0 { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        let retried = await remote.attempts
        precondition(next.pending == 0 && next.unavailableCount == 0 && next.markedIDs(.favorites) == [a, b])
        precondition(retried == [a: 3, b: 1, topic: 1])
        await next.close()
    }

    @MainActor static func storageFailure(root: URL, session: SyncSession) async throws {
        let testDirectory = root.appendingPathComponent("simulated-storage-failure")
        let store = try SyncStore(root: testDirectory, namespace: "storage", uid: session.uid)
        let id = UUID().uuidString.lowercased()
        try await store.edit(.progress, id: id, value: true)
        try FileManager.default.removeItem(at: testDirectory)
        let remote = PartialRemote(unavailable: "")
        let engine = SyncEngine(session: session, identity: OfflineIdentity(session), remote: remote, store: store)
        let controller = AccountController(store: store, engine: engine)
        var events: [AccountController.Event] = []
        let subscription = controller.events.sink { events.append($0) }
        defer { subscription.cancel() }
        await controller.start()
        for _ in 0..<200 {
            if controller.syncStorageIssue { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(controller.pending == 1 && !controller.networkIssue && events == [.syncStorageFailed])
        try FileManager.default.createDirectory(at: testDirectory, withIntermediateDirectories: true)
        controller.retry()
        for _ in 0..<200 {
            if events.last == .syncComplete { break }
            try await Task.sleep(nanoseconds: 10_000_000)
        }
        precondition(controller.pending == 0 && !controller.syncStorageIssue && events.last == .syncComplete)
        await controller.close()
    }
}
