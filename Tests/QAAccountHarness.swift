#if DEBUG
import SwiftUI
actor QAIdentity: SyncIdentity {
    let session: SyncSession
    let testToken: String
    init(_ session: SyncSession, _ token: String) { self.session = session; self.testToken = token }
    func currentSession() async -> SyncSession? { session }
    func token(for session: SyncSession, forceRefresh: Bool) async throws -> String { testToken }
}
struct QAAccountHarness: View {
    private let remote = SyncAPI(raw: "http://127.0.0.1:3001")!
    @State private var root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-ios-ui-qa-\(ProcessInfo.processInfo.processIdentifier)")
    @State private var selection: String?
    @State private var switching = false
    @State private var controller: AccountController?
    @State private var errorMessage = ""
    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("TESTE LOCAL").bold()
                Button("Conta A") { switchTo("test-a") }
                Button("Conta B") { switchTo("test-b") }
                if let selection { Text(selection).font(.caption) }
                if switching { ProgressView() }
            }.padding(8).disabled(switching)
            if !errorMessage.isEmpty { Text(errorMessage).foregroundStyle(.red) }
            if switching { ProgressView("Trocando conta") }
            else if let selection, let controller,
                    let api = CatalogAPI(raw: "http://127.0.0.1:3001", token: { _ in selection }) {
                AccountCatalogView(api: api, controller: controller, displayName: "Conta de teste \(selection)", onSignOut: { switchTo(nil) })
                    .id(selection)
                    .radarFeedbackHost()
            } else {
                Text("Selecione uma conta de teste.")
            }
        }
        .frame(minWidth: 450, minHeight: 600)
        .onAppear { print("QA_ROOT \(root.path)") }
    }
    @MainActor private func switchTo(_ target: String?) {
        guard !switching, target != selection else { return }
        switching = true
        Task {
            if let controller { await controller.close() }
            controller = nil
            selection = nil
            errorMessage = ""
            if let target {
                do {
                    let session = SyncSession(uid: "mobile-probe-" + target, generation: UUID())
                    let store = try SyncStore(root: root, namespace: "qa-3001", uid: session.uid)
                    let engine = SyncEngine(session: session, identity: QAIdentity(session, target), remote: remote, store: store)
                    controller = AccountController(store: store, engine: engine)
                    selection = target
                } catch { errorMessage = "Erro no teste local" }
            }
            switching = false
        }
    }
}
#endif
