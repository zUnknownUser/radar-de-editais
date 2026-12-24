#if os(iOS)
import Foundation
import Combine
import UIKit
@preconcurrency import FirebaseCore
@preconcurrency import FirebaseAuth
@preconcurrency import GoogleSignIn

enum FirebaseAccountState: Equatable {
    case loading, unconfigured, guest
    case user(SyncSession, String)
    var session: SyncSession? {
        if case let .user(session, _) = self { return session }
        return nil
    }
}

@MainActor final class FirebaseAccount: ObservableObject, SyncIdentity {
    @Published private(set) var state: FirebaseAccountState = .loading
    @Published private(set) var busy = false
    @Published var message: String?
    private var auth: Auth?
    private var listener: AuthStateDidChangeListenerHandle?
    private(set) var projectID = "unconfigured"
    var configured: Bool { auth != nil }

    init() {
        guard let path = Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist"),
              let options = FirebaseOptions(contentsOfFile: path),
              let project = options.projectID, !project.isEmpty,
              options.bundleID == Bundle.main.bundleIdentifier
        else { state = .unconfigured; return }
        projectID = project
        if FirebaseApp.app() == nil { FirebaseApp.configure(options: options) }
        let instance = Auth.auth()
        auth = instance
        listener = instance.addStateDidChangeListener { [weak self] _, user in
            let uid = user?.uid
            let name = user?.displayName ?? ""
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                if let uid, !uid.isEmpty { self.state = .user(SyncSession(uid: uid, generation: UUID()), name) }
                else { self.state = .guest }
            }
        }
    }

    func currentSession() async -> SyncSession? { state.session }
    func token(for session: SyncSession, forceRefresh: Bool) async throws -> String {
        guard state.session == session, let user = auth?.currentUser, user.uid == session.uid else {
            throw SyncEngineError.accountChanged
        }
        let token = try await user.getIDToken(forcingRefresh: forceRefresh)
        guard state.session == session, auth?.currentUser?.uid == session.uid else { throw SyncEngineError.accountChanged }
        return token
    }

    private func presenter() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard var top = scenes.filter({ $0.activationState == .foregroundActive }).flatMap(\.windows).first(where: { $0.isKeyWindow })?.rootViewController else { return nil }
        while let next = top.presentedViewController { top = next }
        return top
    }
    func signIn() async {
        guard !busy, let auth, let presenter = presenter() else { message = "Não foi possível iniciar o login."; return }
        busy = true; message = nil
        defer { busy = false }
        do {
            let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
            guard let idToken = result.user.idToken?.tokenString else { throw SyncHTTPError.invalid }
            let credential = GoogleAuthProvider.credential(withIDToken: idToken, accessToken: result.user.accessToken.tokenString)
            _ = try await auth.signIn(with: credential)
        } catch { message = "Não foi possível entrar. Tente novamente." }
    }

    func signIn(email: String, password: String) async {
        guard !busy, let auth else { return }
        busy = true; message = nil
        defer { busy = false }
        do { _ = try await auth.signIn(withEmail: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password) }
        catch { message = "Não foi possível entrar. Verifique os dados e tente novamente." }
    }
    func register(email: String, password: String) async {
        guard !busy, let auth else { return }
        busy = true; message = nil
        defer { busy = false }
        do { _ = try await auth.createUser(withEmail: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password) }
        catch { message = "Não foi possível criar a conta. Verifique os dados e tente novamente." }
    }
    func resetPassword(email: String) async {
        guard !busy, let auth else { return }
        busy = true; message = nil
        defer { busy = false }
        do {
            try await auth.sendPasswordReset(withEmail: email.trimmingCharacters(in: .whitespacesAndNewlines))
            message = "Se o endereço estiver cadastrado, verifique seu e-mail."
        } catch { message = "Não foi possível solicitar a recuperação. Tente novamente." }
    }
    func signOut() {
        guard !busy, let auth else { return }
        do { try auth.signOut(); GIDSignIn.sharedInstance.signOut(); message = nil }
        catch { message = "Não foi possível sair da conta." }
    }
}
#endif
