import SwiftUI

// The owner must await controller.close() before switching accounts or recreating this UID's store.
struct AccountCatalogView: View {
    let api: CatalogAPI
    @ObservedObject var controller: AccountController
    let displayName: String
    let onSignOut: () -> Void
    private var canEdit: Bool { controller.loaded && controller.queued == 0 && controller.localError == nil }
    private func ids(_ kind: SyncKind) -> Set<String> {
        let rows = kind == .favorites ? controller.snapshot.favorites : controller.snapshot.progress
        return Set(rows.filter(\.value).map(\.id))
    }
    private func binding(_ kind: SyncKind) -> Binding<String> {
        Binding {
            let data = (try? JSONEncoder().encode(ids(kind).sorted())) ?? Data("[]".utf8)
            return String(decoding: data, as: UTF8.self)
        } set: { raw in
            guard canEdit, let decoded = try? JSONDecoder().decode([String].self, from: Data(raw.utf8)), Set(decoded).count == decoded.count else { return }
            let next = Set(decoded)
            let difference = ids(kind).symmetricDifference(next)
            guard difference.count == 1, let id = difference.first else { return }
            controller.edit(kind, id: id, value: next.contains(id))
        }
    }
    var body: some View {
        RemoteCatalogBody(api: api, favorites: binding(.favorites), completed: binding(.progress), canEdit: canEdit, syncEnabled: true, accountPanel: AnyView(AccountPanel(controller: controller, displayName: displayName, onSignOut: onSignOut)))
            .task { await controller.start() }
    }
}

private struct AccountPanel: View {
    @ObservedObject var controller: AccountController
    let displayName: String
    let onSignOut: () -> Void
    @State private var expanded = false
    private func value(_ kind: SyncKind, _ flag: Bool) -> String {
        if kind == .favorites { return flag ? "Salvo" : "N\u{00e3}o salvo" }
        return flag ? "Conclu\u{00ed}do" : "N\u{00e3}o conclu\u{00ed}do"
    }
    var body: some View {
        DisclosureGroup(isExpanded: $expanded) {
            VStack(alignment: .leading, spacing: 12) {
                if let error = controller.localError {
                    HStack { Text(error).font(.caption); Spacer(); Button("Entendi") { controller.dismissLocalError() } }
                }
                if controller.networkIssue { Button("Tentar sincronizar") { controller.retry() } }
                if controller.authIssue { Text("Entre novamente para continuar a sincroniza\u{00e7}\u{00e3}o.").font(.caption) }
                ForEach(Array(controller.conflicts.enumerated()), id: \.offset) { _, conflict in
                    let (kind, row) = conflict
                    if let remote = row.conflict {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(kind == .favorites ? "Favorito" : "Progresso").font(.subheadline.bold())
                            Text(row.id).font(.caption2.monospaced()).textSelection(.enabled)
                            Text("Dispositivo: \(value(kind, row.value)) \u{2022} Conta: \(value(kind, remote.value))").font(.caption)
                            HStack {
                                Button("Manter dispositivo") { controller.resolve(kind, id: row.id, useLocal: true) }
                                Button("Usar conta") { controller.resolve(kind, id: row.id, useLocal: false) }
                            }.font(.caption.bold()).disabled(controller.queued > 0)
                        }.padding(12).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 12))
                    }
                }
                Button("Sair da conta", action: onSignOut).font(.caption.bold())
            }.padding(.top, 12)
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(displayName.isEmpty ? "Conta" : displayName).font(.subheadline.bold())
                Text(controller.status).font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(16).background(Color.white, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(.black.opacity(0.08)))
    }
}
