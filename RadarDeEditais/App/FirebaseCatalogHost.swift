#if os(iOS)
import SwiftUI
import Combine
import GoogleSignIn

struct FirebaseCatalogBootstrap: View {
    let endpoint: String
    var body: some View {
        if let sync = SyncAPI(raw: endpoint), let root = try? SyncStore.defaultRoot() {
            FirebaseCatalogHost(remote: sync, root: root, endpoint: endpoint)
        } else {
            AccessUnavailableView()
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
    let endpoint: String
    @StateObject private var coordinator: FirebaseCatalogCoordinator
    init(remote: SyncAPI, root: URL, endpoint: String) {
        self.endpoint = endpoint
        _coordinator = StateObject(wrappedValue: FirebaseCatalogCoordinator(remote: remote, root: root, endpoint: endpoint))
    }
    var body: some View { FirebaseCatalogContent(endpoint: endpoint, account: coordinator.account, router: coordinator.router) }
}

private struct FirebaseCatalogContent: View {
    let endpoint: String
    @ObservedObject var account: FirebaseAccount
    @ObservedObject var router: AccountSessionRouter
    @EnvironmentObject private var feedback: RadarFeedback
    @Environment(\.colorScheme) private var scheme
    private var colors: AccessColors { AccessColors(dark: scheme == .dark) }

    var body: some View {
        Group {
            if account.state == .loading || router.switching {
                preparing
            } else if let error = router.localError {
                localFailure(error)
            } else if case let .tour(session, _) = account.state, router.activeSession == session {
                AccountTour { account.finishTour(for: session) }
                    .id(session.generation)
            } else if case let .user(session, name) = account.state, router.activeSession == session, let controller = router.controller {
                if let api = CatalogAPI(raw: endpoint, token: { [account] forceRefresh in
                    do { return try await account.token(for: session, forceRefresh: forceRefresh) }
                    catch SyncHTTPError.status(401) { throw CatalogFailure.unauthorized }
                }, onUnauthorized: { [weak controller] in
                    controller?.requireAuthentication()
                }) {
                    AccountCatalogView(api: api, controller: controller, displayName: name, onSignOut: { account.signOut() })
                        .id(session.generation)
                } else {
                    AccessUnavailableView()
                }
            } else if account.state.session == nil && router.activeSession == nil {
                if account.configured {
                    EmailAuthSheet(account: account)
                } else {
                    AccessUnavailableView()
                }
            } else {
                preparing
            }
        }
        .tint(colors.link)
        .onOpenURL { url in _ = GIDSignIn.sharedInstance.handle(url) }
        .onReceive(account.$state) { state in
            if state != .loading { router.setSession(state.session) }
        }
        .onReceive(account.notices) { feedback.show($0) }
        .onChange(of: account.state) { old, new in
            guard old.session != new.session else { return }
            feedback.clear()
            if old == .signedOut {
                switch new {
                case .tour: feedback.show(.accountCreated)
                case .user: feedback.show(.signedIn)
                default: break
                }
            } else if old.session != nil && new == .signedOut {
                feedback.show(.signedOut)
            }
        }
        .onChange(of: router.localError) { _, error in
            if error != nil { feedback.show(.localLoadFailed) }
        }
    }

    private var preparing: some View {
        ProgressView("Preparando conta")
            .tint(AccessColors.mint).foregroundStyle(.white)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(AccessColors.petroleum.ignoresSafeArea())
    }

    private func localFailure(_ message: String) -> some View {
        ScrollView {
            VStack(spacing: 12) {
                Text(message).font(.headline).multilineTextAlignment(.center)
                    .foregroundStyle(colors.ink).padding(.bottom, 8)
                Button { router.retry() } label: {
                    Text("Tentar novamente").font(.headline).foregroundStyle(.white)
                        .padding(12).frame(maxWidth: .infinity, minHeight: 54)
                        .background(AccessColors.action, in: RoundedRectangle(cornerRadius: 16))
                }
                Button { account.signOut() } label: {
                    Text("Sair da conta").font(.body.weight(.semibold)).foregroundStyle(colors.error)
                        .frame(maxWidth: .infinity, minHeight: 48).contentShape(Rectangle())
                }
            }
            .buttonStyle(.plain)
            .padding(24).frame(maxWidth: 352)
            .background(colors.surface, in: RoundedRectangle(cornerRadius: 28))
            .padding(24).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.center)
        .scrollBounceBehavior(.basedOnSize)
        .background(AccessColors.petroleum.ignoresSafeArea())
    }
}
#endif
