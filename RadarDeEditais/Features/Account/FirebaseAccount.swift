#if os(iOS)
import Foundation
import Combine
import UIKit
@preconcurrency import FirebaseCore
@preconcurrency import FirebaseAuth
@preconcurrency import GoogleSignIn

@MainActor final class FirebaseAccount: ObservableObject, SyncIdentity {
    @Published private(set) var state: FirebaseAccountState = .loading
    @Published private(set) var busy = false
    let notices = PassthroughSubject<RadarNotice, Never>()
    private var auth: Auth?
    private var awaitingAccountResult = false
    private var googleConfiguration: GIDConfiguration?
    private var listener: AuthStateDidChangeListenerHandle?
    private(set) var projectID = "unconfigured"
    var configured: Bool { auth != nil }
    var googleAvailable: Bool { googleConfiguration != nil }

    init() {
        guard let path = Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist"),
              let options = FirebaseOptions(contentsOfFile: path),
              let project = options.projectID, !project.isEmpty,
              options.bundleID == Bundle.main.bundleIdentifier
        else { state = .unconfigured; return }
        projectID = project
        if FirebaseApp.app() == nil { FirebaseApp.configure(options: options) }
        googleConfiguration = Self.googleSignInConfiguration(at: path)
        let instance = Auth.auth()
        auth = instance
        listener = instance.addStateDidChangeListener { [weak self] _, _ in
            DispatchQueue.main.async { [weak self] in
                self?.updateAccount()
            }
        }
    }

    deinit {
        if let listener { auth?.removeStateDidChangeListener(listener) }
    }

    private func updateAccount(createdUID: String? = nil) {
        guard !awaitingAccountResult else { return }
        let user = auth?.currentUser
        let next = state.updated(
            uid: user?.isAnonymous == false ? user?.uid : nil,
            name: user?.displayName ?? user?.email ?? "",
            createdUID: createdUID
        )
        if next != state { state = next }
    }

    // Firebase can notify listeners before it returns the credential's isNewUser flag.
    private func authenticate(registration: Bool, _ request: () async throws -> AuthDataResult) async throws {
        awaitingAccountResult = true
        var createdUID: String?
        defer {
            awaitingAccountResult = false
            updateAccount(createdUID: createdUID)
        }
        let result = try await request()
        if registration || result.additionalUserInfo?.isNewUser == true {
            createdUID = result.user.uid
        }
    }

    func finishTour(for session: SyncSession) {
        guard state.session == session, auth?.currentUser?.uid == session.uid else { return }
        state = state.finishingTour(for: session)
    }

    func currentSession() async -> SyncSession? { state.session }
    func token(for session: SyncSession, forceRefresh: Bool) async throws -> String {
        guard state.session == session, let user = auth?.currentUser, user.uid == session.uid else {
            throw SyncEngineError.accountChanged
        }
        let token: String
        do {
            token = try await user.getIDToken(forcingRefresh: forceRefresh)
        } catch {
            switch authCode(error) {
            case .invalidUserToken, .userTokenExpired, .userDisabled, .userNotFound:
                throw SyncHTTPError.status(401)
            default: throw error
            }
        }
        guard state.session == session, auth?.currentUser?.uid == session.uid else { throw SyncEngineError.accountChanged }
        return token
    }

    private func presenter() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard var top = scenes.filter({ $0.activationState == .foregroundActive }).flatMap(\.windows).first(where: { $0.isKeyWindow })?.rootViewController else { return nil }
        while let next = top.presentedViewController { top = next }
        return top
    }

    private static func googleSignInConfiguration(at path: String) -> GIDConfiguration? {
        guard let clientID = FirebaseApp.app()?.options.clientID, !clientID.isEmpty,
              let config = NSDictionary(contentsOfFile: path),
              let scheme = config["REVERSED_CLIENT_ID"] as? String,
              scheme == clientID.components(separatedBy: ".").reversed().joined(separator: ".").lowercased(),
              let types = Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]],
              types.contains(where: { ($0["CFBundleURLSchemes"] as? [String])?.contains(scheme) == true })
        else { return nil }
        return GIDConfiguration(clientID: clientID)
    }

    private func authCode(_ error: Error) -> AuthErrorCode? {
        let failure = error as NSError
        guard failure.domain == AuthErrors.domain else { return nil }
        return AuthErrorCode(rawValue: failure.code)
    }

    private func report(_ error: Error, fallback: RadarNotice) {
        let code = authCode(error)
        if code == .networkError || (error as NSError).domain == NSURLErrorDomain {
            notices.send(.authNetwork)
        } else if code == .weakPassword {
            notices.send(.weakPassword)
        } else if code == .tooManyRequests {
            notices.send(.tooManyAttempts)
        } else {
            notices.send(fallback)
        }
    }

    func signIn() async {
        guard !busy else { return }
        guard let auth, let googleConfiguration, let presenter = presenter() else {
            notices.send(.googleFailed)
            return
        }
        GIDSignIn.sharedInstance.configuration = googleConfiguration
        busy = true
        defer { busy = false }
        do {
            let result = try await GIDSignIn.sharedInstance.signIn(withPresenting: presenter)
            guard let idToken = result.user.idToken?.tokenString else { throw SyncHTTPError.invalid }
            let credential = GoogleAuthProvider.credential(withIDToken: idToken, accessToken: result.user.accessToken.tokenString)
            try await authenticate(registration: false) { try await auth.signIn(with: credential) }
        } catch GIDSignInError.canceled {
            return
        } catch {
            report(error, fallback: .googleFailed)
        }
    }

    func signIn(email: String, password: String) async {
        guard !busy, let auth else { return }
        busy = true
        defer { busy = false }
        do { _ = try await auth.signIn(withEmail: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password) }
        catch { report(error, fallback: .loginFailed) }
    }
    func register(email: String, password: String) async {
        guard !busy, let auth else { return }
        busy = true
        defer { busy = false }
        do {
            try await authenticate(registration: true) {
                try await auth.createUser(withEmail: email.trimmingCharacters(in: .whitespacesAndNewlines), password: password)
            }
        } catch { report(error, fallback: .registerFailed) }
    }
    func resetPassword(email: String) async -> Bool {
        guard !busy else { return false }
        guard let auth else {
            notices.send(.resetFailed)
            return false
        }
        busy = true
        defer { busy = false }
        do {
            try await auth.sendPasswordReset(withEmail: email.trimmingCharacters(in: .whitespacesAndNewlines))
            return true
        } catch {
            // Use the same confirmation regardless of whether this address has an account.
            let code = authCode(error)
            if code == .userNotFound || code == .userDisabled { return true }
            report(error, fallback: .resetFailed)
            return false
        }
    }
    func signOut() {
        guard !busy, let auth else { return }
        do { try auth.signOut(); updateAccount(); GIDSignIn.sharedInstance.signOut() }
        catch { notices.send(.signOutFailed) }
    }
}
#endif
