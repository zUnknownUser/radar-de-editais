import Foundation

struct SyncSession: Equatable, Sendable { let uid: String; let generation: UUID }
protocol SyncIdentity: Sendable {
    func currentSession() async -> SyncSession?
    func token(for session: SyncSession, forceRefresh: Bool) async throws -> String
}
enum SyncEngineError: Error { case accountChanged, busy, invalidPage, localStorage }

actor SyncEngine {
    private let session: SyncSession
    private let identity: any SyncIdentity
    private let remote: any SyncRemote
    private let store: SyncStore
    private var running = false

    init(session: SyncSession, identity: any SyncIdentity, remote: any SyncRemote, store: SyncStore) {
        self.session = session; self.identity = identity; self.remote = remote; self.store = store
    }
    private func checkSession() async throws {
        try Task.checkCancellation()
        guard await identity.currentSession() == session else { throw SyncEngineError.accountChanged }
        try Task.checkCancellation()
    }
    private func authorized<T: Sendable>(_ operation: @Sendable (String) async throws -> T) async throws -> T {
        try await checkSession()
        let token = try await identity.token(for: session, forceRefresh: false)
        try await checkSession()
        do {
            let result = try await operation(token)
            try await checkSession()
            return result
        } catch SyncHTTPError.status(401) {
            try await checkSession()
            let refreshed = try await identity.token(for: session, forceRefresh: true)
            try await checkSession()
            let result = try await operation(refreshed)
            try await checkSession()
            return result
        }
    }
    func sync(retryUnavailable: Bool = false) async throws {
        guard !running else { throw SyncEngineError.busy }
        running = true
        defer { running = false }
        try await checkSession()
        let api = remote
        for kind in SyncKind.allCases {
            var offset = 0
            var pages = 0
            var seen = Set<String>()
            while true {
                pages += 1
                guard pages <= 10_001 else { throw SyncEngineError.invalidPage }
                let pageOffset = offset
                let page = try await authorized { try await api.page(kind, offset: pageOffset, token: $0) }
                guard page.items.count <= 100, page.items.allSatisfy({ seen.insert($0.id).inserted }), page.nextOffset == nil || (page.nextOffset! > offset && page.nextOffset! <= 1_000_000) else { throw SyncEngineError.invalidPage }
                try await checkSession()
                do { try await store.pullMany(kind, remotes: page.items) }
                catch { throw SyncEngineError.localStorage }
                try await checkSession()
                guard let next = page.nextOffset else { break }
                offset = next
            }
            let pending = await store.snapshot(kind).filter {
                $0.readyToSend || (retryUnavailable && $0.unavailable == true)
            }
            for sent in pending {
                try await checkSession()
                let result: SyncPutResult
                do {
                    result = try await authorized { try await api.put(kind, sent: sent, token: $0) }
                } catch SyncHTTPError.status(404) {
                    try await checkSession()
                    do { try await store.markUnavailable(kind, sent: sent) }
                    catch { throw SyncEngineError.localStorage }
                    continue
                }
                try await checkSession()
                do { try await store.reply(kind, sent: sent, remote: result.value, conflict: result.conflict) }
                catch { throw SyncEngineError.localStorage }
            }
        }
        try await checkSession()
    }
}
