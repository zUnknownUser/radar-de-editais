import Foundation
actor TestIdentity: SyncIdentity {
    var session: SyncSession?
    var refreshed: Bool
    var refreshes = 0
    init(_ session: SyncSession, refreshed: Bool = false) { self.session = session; self.refreshed = refreshed }
    func currentSession() async -> SyncSession? { session }
    func token(for expected: SyncSession, forceRefresh: Bool) async throws -> String {
        guard session == expected else { throw SyncEngineError.accountChanged }
        if forceRefresh { refreshed = true; refreshes += 1 }
        return refreshed ? "test-a" : "bad"
    }
    func change(_ value: SyncSession) { session = value }
    func refreshCount() -> Int { refreshes }
}
actor MutatingRemote: SyncRemote {
    let api: SyncAPI
    let store: SyncStore
    var mutate = true
    init(_ api: SyncAPI, _ store: SyncStore) { self.api = api; self.store = store }
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage { try await api.page(kind, offset: offset, token: token) }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult {
        if mutate { mutate = false; try await store.edit(kind, id: sent.id, value: !sent.value) }
        return try await api.put(kind, sent: sent, token: token)
    }
}
actor SwitchingRemote: SyncRemote {
    let api: SyncAPI
    let identity: TestIdentity
    let replacement: SyncSession
    init(_ api: SyncAPI, _ identity: TestIdentity, _ replacement: SyncSession) { self.api = api; self.identity = identity; self.replacement = replacement }
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage {
        let result = try await api.page(kind, offset: offset, token: token)
        await identity.change(replacement)
        return result
    }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult { try await api.put(kind, sent: sent, token: token) }
}
actor PagingRemote: SyncRemote {
    let a: SyncServerValue
    let b: SyncServerValue
    init(_ a: SyncServerValue, _ b: SyncServerValue) { self.a = a; self.b = b }
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage {
        if kind == .progress { return .init(items: [], nextOffset: nil) }
        return offset == 0 ? .init(items: [a], nextOffset: 100) : .init(items: [b], nextOffset: nil)
    }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult { fatalError("unexpected put") }
}
@main struct SyncEngineSmoke {
    static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-engine-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let session = SyncSession(uid: "mobile-probe-test-a", generation: UUID())
        let identity = TestIdentity(session)
        let api = SyncAPI(raw: "http://127.0.0.1:3001")!
        let id = CommandLine.arguments[1]
        let store = try SyncStore(root: root, namespace: "real-test", uid: session.uid)
        try await store.edit(.favorites, id: id, value: true)
        let engine = SyncEngine(session: session, identity: identity, remote: MutatingRemote(api, store), store: store)
        try await engine.sync()
        let refreshCount = await identity.refreshCount()
        let afterFirst = await store.snapshot(.favorites)[0]
        precondition(refreshCount == 1 && !afterFirst.value && afterFirst.dirty && afterFirst.version == 1)
        try await engine.sync()
        let afterSecond = await store.snapshot(.favorites)[0]
        precondition(!afterSecond.value && !afterSecond.dirty && afterSecond.version == 2)
        try await store.edit(.favorites, id: id, value: true)
        let remoteEdit = SyncEntry(id: id, value: false, version: 2, dirty: true)
        let r = try await api.put(.favorites, sent: remoteEdit, token: "test-a")
        precondition(r.value.version == 3)
        try await engine.sync()
        let conflict = await store.snapshot(.favorites)[0]
        precondition(conflict.value && conflict.dirty && conflict.conflict?.version == 3)
        try await store.resolve(.favorites, id: id, useLocal: true)
        try await engine.sync()
        let done = await store.snapshot(.favorites)[0]
        precondition(done.value && !done.dirty && done.version == 4 && done.conflict == nil)
        let sameUIDNewSession = SyncSession(uid: session.uid, generation: UUID())
        let switching = TestIdentity(session, refreshed: true)
        let switchedStore = try SyncStore(root: root, namespace: "switch-test", uid: session.uid)
        let switchedEngine = SyncEngine(session: session, identity: switching, remote: SwitchingRemote(api, switching, sameUIDNewSession), store: switchedStore)
        do { try await switchedEngine.sync(); fatalError("session switch ignored") } catch SyncEngineError.accountChanged { }
        let switchedRows = await switchedStore.snapshot(.favorites)
        precondition(switchedRows.isEmpty)
        let pIdentity = TestIdentity(session, refreshed: true)
        let pageStore = try SyncStore(root: root, namespace: "page-test", uid: session.uid)
        let a = SyncServerValue(id: UUID().uuidString.lowercased(), value: true, version: 1)
        let b = SyncServerValue(id: UUID().uuidString.lowercased(), value: false, version: 2)
        let pagingEngine = SyncEngine(session: session, identity: pIdentity, remote: PagingRemote(a, b), store: pageStore)
        try await pagingEngine.sync()
        let pageRows = await pageStore.snapshot(.favorites)
        precondition(pageRows.count == 2 && pageRows.contains(where: { $0.id == a.id }) && pageRows.contains(where: { $0.id == b.id }))
        print("SyncEngine integration PASS")
    }
}
