import SwiftUI

// The owner must await controller.close() before switching accounts or recreating this UID's store.
struct AccountCatalogView: View {
    let api: CatalogAPI
    @ObservedObject var controller: AccountController
    @EnvironmentObject private var feedback: RadarFeedback
    @Environment(\.scenePhase) private var phase
    @State private var resumeSync = false
    @State private var labels: [String: String] = [:]
    let displayName: String
    let onSignOut: () -> Void
    private func binding(_ kind: SyncKind) -> Binding<Set<String>> {
        Binding { controller.markedIDs(kind) } set: { next in
            guard controller.canEdit else { return }
            let difference = controller.markedIDs(kind).symmetricDifference(next)
            guard difference.count == 1, let id = difference.first else { return }
            controller.edit(kind, id: id, value: next.contains(id), label: labels[id])
        }
    }
    var body: some View {
        RemoteCatalogBody(
            api: api, favorites: binding(.favorites), completed: binding(.progress), canEdit: controller.canEdit,
            accountPanel: AccountPanel(controller: controller, displayName: displayName, onSignOut: onSignOut),
            labels: $labels
        )
        .onReceive(controller.events) { event in
            switch event {
            case let .saved(.favorites, saved):
                feedback.show(saved ? .favoriteSaved : .favoriteRemoved)
            case let .saved(.progress, done):
                feedback.show(done ? .topicDone : .topicReopened)
            case .conflictResolved:
                feedback.show(.conflictResolved)
            case .localSaveFailed:
                feedback.show(.localSaveFailed, action: { [weak controller] in controller?.dismissLocalError() })
            case .syncPending:
                feedback.show(.syncPending)
            case .syncFailed:
                feedback.show(.syncFailed)
            case .syncComplete:
                feedback.show(.syncComplete)
            case .syncRestored:
                feedback.show(.syncRestored)
            case .syncAuth:
                feedback.show(.syncAuth)
            case .syncUnavailable:
                feedback.show(.syncUnavailable)
            case .syncStorageFailed:
                feedback.show(.syncStorageFailed)
            case .conflicts:
                feedback.show(.conflicts)
            }
        }
        .onChange(of: phase) { _, phase in
            if phase == .background { resumeSync = true }
            if phase == .active && resumeSync {
                resumeSync = false
                controller.requestSync()
            }
        }
        .task { await controller.start() }
    }
}
