#if os(iOS)
import SwiftUI
import Combine
import GoogleSignIn

struct FirebaseCatalogBootstrap: View {
    let api: CatalogAPI
    let endpoint: String
    var body: some View {
        if let sync = SyncAPI(raw: endpoint), let root = try? SyncStore.defaultRoot() {
            FirebaseCatalogHost(api: api, remote: sync, root: root, endpoint: endpoint)
        } else {
            Text("Não foi possível preparar o armazenamento da conta.").padding()
        }
    }
}

@MainActor private final class FirebaseCatalogCoordinator: ObservableObject {
    let account: FirebaseAccount
    let router: AccountSessionRouter
    init(remote: SyncAPI, root: URL, endpoint: String) {
        let account = FirebaseAccount()
        self.account = account
        self.router = AccountSessionRouter(identity: account, remote: remote, root: root, namespace: account.projectID + "|" + endpoint)
    }
}

private struct FirebaseCatalogHost: View {
    let api: CatalogAPI
    @StateObject private var coordinator: FirebaseCatalogCoordinator
    init(api: CatalogAPI, remote: SyncAPI, root: URL, endpoint: String) {
        self.api = api
        _coordinator = StateObject(wrappedValue: FirebaseCatalogCoordinator(remote: remote, root: root, endpoint: endpoint))
    }
    var body: some View { FirebaseCatalogContent(api: api, account: coordinator.account, router: coordinator.router) }
}

private struct FirebaseCatalogContent: View {
    let api: CatalogAPI
    @ObservedObject var account: FirebaseAccount
    @ObservedObject var router: AccountSessionRouter
    @AppStorage("radar.remote.favorites.v1") private var favorites = "[]"
    @AppStorage("radar.remote.completed.v1") private var completed = "[]"

    @State private var showEmailAuth = false

    @ViewBuilder private var guestPanel: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Modo convidado: dados neste dispositivo").font(.caption).foregroundStyle(.secondary)
            if account.configured {
                Button("Entrar com e-mail") { account.message = nil; showEmailAuth = true }.disabled(account.busy)
            } else {
                Text("Conta indisponível nesta versão").font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    var body: some View {
        Group {
            if account.state == .loading || router.switching {
                ProgressView("Preparando conta")
            } else if let error = router.localError {
                VStack(spacing: 12) { Text(error); Button("Tentar novamente") { router.retry() }; Button("Sair da conta") { account.signOut() } }.padding()
            } else if case let .user(session, name) = account.state, router.activeSession == session, let controller = router.controller {
                AccountCatalogView(api: api, controller: controller, displayName: name, onSignOut: { account.signOut() }).id(session.generation)
            } else if account.state.session == nil && router.activeSession == nil {
                RemoteCatalogBody(api: api, favorites: $favorites, completed: $completed, canEdit: true, accountPanel: AnyView(guestPanel)).id("guest")
            } else {
                ProgressView("Preparando conta")
            }
        }
        .onOpenURL { url in _ = GIDSignIn.sharedInstance.handle(url) }
        .sheet(isPresented: $showEmailAuth) { EmailAuthSheet(account: account) }
        .onReceive(account.$state) { state in
            if state != .loading { router.setSession(state.session) }
        }
        .alert("Conta", isPresented: Binding(get: { account.message != nil && !showEmailAuth }, set: { if !$0 { account.message = nil } })) {
            Button("Entendi") { account.message = nil }
        } message: { Text(account.message ?? "") }
    }
}
#endif
