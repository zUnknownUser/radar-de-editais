import Foundation
import Combine

@MainActor final class AccountController: ObservableObject {
    private enum Change { case edit(SyncKind, String, Bool), resolve(SyncKind, String, Bool) }
    private let store: SyncStore
    private let engine: SyncEngine
    private var queue: [Change] = []
    private var worker: Task<Void, Never>?
    private var syncTask: Task<Void, Never>?
    private var closeTask: Task<Void, Never>?
    private var closed = false
    private var started = false
    @Published private(set) var snapshot = SyncSnapshot(generation: 0, favorites: [], progress: [])
    @Published private(set) var loaded = false
    @Published private(set) var queued = 0
    @Published private(set) var syncing = false
    @Published private(set) var networkIssue = false
    @Published private(set) var authIssue = false
    @Published private(set) var localError: String?

    init(store: SyncStore, engine: SyncEngine) { self.store = store; self.engine = engine }
    var conflicts: [(SyncKind, SyncEntry)] {
        snapshot.favorites.filter { $0.conflict != nil }.map { (.favorites, $0) } + snapshot.progress.filter { $0.conflict != nil }.map { (.progress, $0) }
    }
    var pending: Int { (snapshot.favorites + snapshot.progress).filter { $0.dirty }.count }
    var status: String {
        if !loaded { return "Carregando dados locais" }
        if localError != nil { return "Não foi possível salvar" }
        if queued > 0 { return "Salvando no dispositivo" }
        if authIssue { return "Entre novamente para sincronizar" }
        if !conflicts.isEmpty { return "Conflitos para revisar" }
        if networkIssue { return "Sincronização pendente" }
        if syncing { return "Sincronizando" }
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
        if latest.generation >= snapshot.generation { snapshot = latest }
    }
    @discardableResult func edit(_ kind: SyncKind, id: String, value: Bool) -> Bool { enqueue(.edit(kind, id, value)) }
    @discardableResult func resolve(_ kind: SyncKind, id: String, useLocal: Bool) -> Bool { enqueue(.resolve(kind, id, useLocal)) }
    private func enqueue(_ event: Change) -> Bool {
        guard loaded, !closed, queued < 1000 else { return false }
        queue.append(event); queued += 1
        if worker == nil { worker = Task { await drain() } }
        return true
    }
    private func drain() async {
        while !queue.isEmpty {
            let event = queue.removeFirst()
            do {
                switch event {
                case let .edit(kind, id, value): try await store.edit(kind, id: id, value: value)
                case let .resolve(kind, id, local): try await store.resolve(kind, id: id, useLocal: local)
                }
                await refresh()
                queued -= 1
                if !closed { requestSync() }
            } catch {
                localError = "Não foi possível salvar no dispositivo"
                queued -= 1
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
                try await engine.sync()
                await refresh()
                networkIssue = false; syncing = false; backoff = 2
                let unsent = (snapshot.favorites + snapshot.progress).contains { $0.dirty && $0.conflict == nil }
                if queued == 0 && !unsent { break }
                try await Task.sleep(nanoseconds: 250_000_000)
            } catch is CancellationError { syncing = false; break }
            catch SyncEngineError.accountChanged { syncing = false; authIssue = true; break }
            catch SyncHTTPError.status(401) { syncing = false; authIssue = true; break }
            catch {
                await refresh()
                syncing = false; networkIssue = true
                do { try await Task.sleep(nanoseconds: backoff * 1_000_000_000) } catch { break }
                backoff = min(backoff * 2, 60)
            }
        }
        syncTask = nil
    }
    func dismissLocalError() { localError = nil }
    func retry() {
        guard !closed else { return }
        authIssue = false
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
