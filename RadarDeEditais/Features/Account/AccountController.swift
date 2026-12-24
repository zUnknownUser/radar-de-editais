import Foundation
import Combine

@MainActor final class AccountController: ObservableObject {
    enum Event: Equatable {
        case saved(SyncKind, Bool)
        case conflictResolved, localSaveFailed
        case syncPending, syncFailed, syncRestored, syncComplete, syncAuth, conflicts
        case syncUnavailable, syncStorageFailed
    }

    private let eventSource = PassthroughSubject<Event, Never>()
    var events: AnyPublisher<Event, Never> { eventSource.eraseToAnyPublisher() }
    private enum Change { case edit(SyncKind, String, Bool, String?), resolve(SyncKind, String, Bool) }
    private let store: SyncStore
    private let engine: SyncEngine
    private var queue: [Change] = []
    private var worker: Task<Void, Never>?
    private var syncTask: Task<Void, Never>?
    private var manualRetry = false
    private var retryUnavailable = true
    private var closeTask: Task<Void, Never>?
    private var closed = false
    private var started = false
    @Published private(set) var snapshot = SyncSnapshot(generation: 0, favorites: [], progress: [])
    @Published private(set) var loaded = false
    @Published private(set) var queued = 0
    @Published private(set) var syncing = false
    @Published private(set) var networkIssue = false
    @Published private(set) var authIssue = false
    @Published private(set) var syncStorageIssue = false
    @Published private(set) var catalogRevision = 0
    @Published private(set) var localError: String?

    init(store: SyncStore, engine: SyncEngine) { self.store = store; self.engine = engine }
    var conflicts: [(SyncKind, SyncEntry)] {
        snapshot.favorites.filter { $0.conflict != nil }.map { (.favorites, $0) } + snapshot.progress.filter { $0.conflict != nil }.map { (.progress, $0) }
    }
    var pending: Int { (snapshot.favorites + snapshot.progress).filter { $0.dirty }.count }
    var unavailableCount: Int { (snapshot.favorites + snapshot.progress).filter { $0.unavailable == true }.count }
    var canEdit: Bool { loaded && !closed && queued < 1000 }
    var status: String {
        if !loaded { return "Carregando dados locais" }
        if localError != nil { return "Não foi possível salvar" }
        if queued > 0 { return "Salvando no dispositivo" }
        if authIssue { return "Entre novamente para sincronizar" }
        if syncStorageIssue { return "Falha ao gravar a sincronização" }
        if !conflicts.isEmpty { return "Conflitos para revisar" }
        if networkIssue { return "Sincronização pendente" }
        if syncing { return "Sincronizando" }
        if unavailableCount > 0 { return "Itens indisponíveis" }
        return pending > 0 ? "Alterações pendentes" : "Sincronizado"
    }
    func start() async {
        guard !started && !closed else { return }
        started = true
        await refresh()
        guard !closed else { return }
        loaded = true
        requestSync()
    }
    private func refresh() async {
        let latest = await store.snapshotAll()
        guard latest.generation >= snapshot.generation else { return }
        let previousConflicts = conflicts.count
        let previousUnavailable = unavailableCount
        snapshot = latest
        if loaded && !closed && !manualRetry && unavailableCount > previousUnavailable {
            eventSource.send(.syncUnavailable)
        }
        if loaded && !closed && conflicts.count > previousConflicts {
            eventSource.send(.conflicts)
        }
    }
    @discardableResult func edit(_ kind: SyncKind, id: String, value: Bool, label: String? = nil) -> Bool {
        enqueue(.edit(kind, id, value, label))
    }
    @discardableResult func resolve(_ kind: SyncKind, id: String, useLocal: Bool) -> Bool { enqueue(.resolve(kind, id, useLocal)) }
    private func enqueue(_ event: Change) -> Bool {
        guard canEdit else { return false }
        if localError != nil { dismissLocalError() }
        queue.append(event); queued += 1
        if worker == nil { worker = Task { await drain() } }
        return true
    }
    // The pending edits include the current write. A failed write disappears
    // from this projection without changing the last committed snapshot.
    func markedIDs(_ kind: SyncKind) -> Set<String> {
        let rows = kind == .favorites ? snapshot.favorites : snapshot.progress
        var result = Set(rows.lazy.filter(\.value).map(\.id))
        for case let .edit(entryKind, id, value, _) in queue where entryKind == kind {
            if value { result.insert(id) } else { result.remove(id) }
        }
        return result
    }

    private func drain() async {
        while let event = queue.first {
            do {
                let result: Event
                switch event {
                case let .edit(kind, id, value, label):
                    try await store.edit(kind, id: id, value: value, label: label)
                    result = .saved(kind, value)
                case let .resolve(kind, id, local):
                    try await store.resolve(kind, id: id, useLocal: local)
                    result = .conflictResolved
                }
                await refresh()
                queue.removeFirst()
                queued -= 1
                if !closed {
                    eventSource.send(result)
                    requestSync()
                }
            } catch {
                localError = "Não foi possível salvar no dispositivo"
                queue.removeFirst()
                queued -= 1
                if !closed { eventSource.send(.localSaveFailed) }
            }
        }
        worker = nil
    }
    func requestSync() {
        guard loaded, !closed, !authIssue, syncTask == nil else { return }
        syncTask = Task { await syncLoop() }
    }
    private func syncLoop() async {
        var backoff: UInt64 = 2
        while !Task.isCancelled && !closed {
            syncing = true
            do {
                let retryPaused = retryUnavailable
                retryUnavailable = false
                try await engine.sync(retryUnavailable: retryPaused)
                await refresh()
                try Task.checkCancellation()
                syncStorageIssue = false
                syncing = false; backoff = 2
                let unsent = (snapshot.favorites + snapshot.progress).contains(where: \.readyToSend)
                if queued == 0 && !unsent {
                    let wasManual = manualRetry
                    manualRetry = false
                    if wasManual { catalogRevision += 1 }
                    if !conflicts.isEmpty {
                        if wasManual { eventSource.send(.conflicts) }
                    } else if unavailableCount > 0 {
                        if wasManual { eventSource.send(.syncUnavailable) }
                    } else if networkIssue {
                        eventSource.send(.syncRestored)
                    } else if wasManual {
                        eventSource.send(.syncComplete)
                    }
                    networkIssue = false
                    break
                }
                try await Task.sleep(nanoseconds: 250_000_000)
            } catch is CancellationError { syncing = false; break }
            catch SyncEngineError.accountChanged, SyncHTTPError.status(401) {
                syncing = false
                guard !closed, !Task.isCancelled else { break }
                requireAuthentication()
                break
            } catch SyncEngineError.localStorage {
                await refresh()
                syncing = false
                guard !closed, !Task.isCancelled else { break }
                let notify = manualRetry || !syncStorageIssue
                syncStorageIssue = true
                networkIssue = false
                manualRetry = false
                if notify { eventSource.send(.syncStorageFailed) }
                break
            } catch {
                await refresh()
                syncing = false
                guard !closed, !Task.isCancelled else { break }
                if manualRetry || !networkIssue {
                    networkIssue = true
                    let event: Event = manualRetry ? .syncFailed : .syncPending
                    manualRetry = false
                    eventSource.send(event)
                }
                do { try await Task.sleep(nanoseconds: backoff * 1_000_000_000) } catch { break }
                backoff = min(backoff * 2, 60)
            }
        }
        syncTask = nil
    }
    func requireAuthentication() {
        guard !closed, !authIssue else { return }
        syncTask?.cancel()
        manualRetry = false
        networkIssue = false
        authIssue = true
        eventSource.send(.syncAuth)
    }
    func dismissLocalError() { localError = nil }
    func retry() {
        guard !closed else { return }
        authIssue = false
        retryUnavailable = true
        manualRetry = true
        let old = syncTask
        old?.cancel()
        Task { await old?.value; if !closed { requestSync() } }
    }
    // Drain accepted edits and stop network work before opening another store for this UID.
    func close() async {
        if let closeTask { await closeTask.value; return }
        closed = true
        let oldWorker = worker
        let oldSync = syncTask
        oldSync?.cancel()
        let closing = Task { await oldWorker?.value; await oldSync?.value }
        closeTask = closing
        await closing.value
        loaded = false
    }
}
