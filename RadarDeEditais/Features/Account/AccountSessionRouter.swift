import Foundation
import Combine

// Serializes account changes: the old store is drained before another instance opens.
@MainActor final class AccountSessionRouter: ObservableObject {
    @Published private(set) var controller: AccountController?
    @Published private(set) var activeSession: SyncSession?
    @Published private(set) var switching = true
    @Published private(set) var localError: String?
    private let identity: any SyncIdentity
    private let remote: any SyncRemote
    private let root: URL
    private let namespace: String
    private var desired: SyncSession?
    private var revision = 0
    private var worker: Task<Void, Never>?
    private var initialized = false

    init(identity: any SyncIdentity, remote: any SyncRemote, root: URL, namespace: String) {
        self.identity = identity
        self.remote = remote
        self.root = root
        self.namespace = namespace
    }

    func setSession(_ session: SyncSession?) {
        guard !initialized || desired != session || localError != nil else { return }
        initialized = true
        desired = session
        revision += 1
        switching = true
        localError = nil
        if worker == nil { worker = Task { await reconcile() } }
    }

    func retry() { setSession(desired) }

    private func reconcile() async {
        while true {
            let target = desired
            let stamp = revision
            if let old = controller {
                controller = nil
                activeSession = nil
                await old.close()
            }
            guard stamp == revision else { continue }
            if let target {
                do {
                    let store = try SyncStore(root: root, namespace: namespace, uid: target.uid)
                    let engine = SyncEngine(session: target, identity: identity, remote: remote, store: store)
                    controller = AccountController(store: store, engine: engine)
                    activeSession = target
                } catch {
                    localError = "Não foi possível abrir os dados desta conta no dispositivo."
                }
            }
            guard stamp == revision else { continue }
            switching = false
            worker = nil
            return
        }
    }
}
