import SwiftUI

struct RadarSyncStatus: View {
    let status: String
    let colors: AccessColors

    var body: some View {
        HStack(spacing: 7) {
            if status == "Sincronizando" || status.hasPrefix("Salvando") {
                ProgressView().controlSize(.mini).tint(colors.link)
                    .accessibilityHidden(true)
            } else {
                Circle().fill(status == "Sincronizado" ? Color.green : .orange)
                    .frame(width: 8, height: 8).accessibilityHidden(true)
            }
            Text(status).font(.footnote).foregroundStyle(colors.muted)
        }
        .accessibilityElement(children: .combine)
    }
}

struct AccountPanel: View {
    @ObservedObject var controller: AccountController
    let displayName: String
    let onSignOut: () -> Void
    var labels: [String: String] = [:]
    var onClose: () -> Void = {}
    @Environment(\.colorScheme) private var scheme
    @AccessibilityFocusState private var focused: Bool

    private var colors: AccessColors { AccessColors(dark: scheme == .dark) }

    func presented(labels: [String: String], onClose: @escaping () -> Void) -> AccountPanel {
        var panel = self
        panel.labels = labels
        panel.onClose = onClose
        return panel
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            AccessColors.scrim.opacity(0.48)
                .ignoresSafeArea()
                .onTapGesture(perform: onClose)
                .accessibilityHidden(true)
            ViewThatFits(in: .vertical) {
                contents.fixedSize(horizontal: false, vertical: true)
                ScrollView { contents }
            }
            .frame(maxWidth: 540)
            .foregroundStyle(colors.ink)
            .buttonStyle(.plain)
            .background {
                UnevenRoundedRectangle(topLeadingRadius: 30, topTrailingRadius: 30)
                    .fill(colors.catalogCard)
                    .ignoresSafeArea(edges: .bottom)
            }
        }
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape, onClose)
        .onAppear { focused = true }
    }

    private var contents: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(spacing: 8) {
                Capsule().fill(colors.muted.opacity(0.28)).frame(width: 38, height: 5)
                    .accessibilityHidden(true)
                HStack {
                    Text("Conta").font(.title2.bold())
                        .accessibilityAddTraits(.isHeader)
                        .accessibilityFocused($focused)
                    Spacer()
                    Button(action: onClose) {
                        Image(systemName: "xmark").font(.subheadline.bold())
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }.accessibilityLabel("Fechar conta")
                }
            }
            .contentShape(Rectangle())
            .simultaneousGesture(DragGesture(minimumDistance: 12).onEnded { gesture in
                if gesture.translation.height > 50 { onClose() }
            })

            HStack(spacing: 14) {
                Group {
                    if let initials = CatalogIdentity(displayName).initials {
                        Text(initials).font(.headline).lineLimit(1).minimumScaleFactor(0.6)
                    } else {
                        Image(systemName: "person.fill").font(.title3)
                    }
                }
                .frame(width: 52, height: 52)
                .foregroundStyle(colors.link)
                .background(colors.catalogTint, in: Circle())
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 6) {
                    Text(displayName.isEmpty ? "Conta conectada" : displayName)
                        .font(.headline).textSelection(.enabled)
                    RadarSyncStatus(status: controller.status, colors: colors)
                }
            }
            if controller.authIssue {
                Text(RadarNotice.syncAuth.copy.message)
                    .font(.callout).foregroundStyle(colors.muted)
            }
            if controller.syncStorageIssue {
                Text(RadarNotice.syncStorageFailed.copy.message)
                    .font(.callout).foregroundStyle(colors.muted)
            }
            if controller.unavailableCount > 0 {
                Text(RadarNotice.syncUnavailable.copy.message)
                    .font(.callout).foregroundStyle(colors.muted)
            }
            ForEach(Array(controller.conflicts.enumerated()), id: \.offset) { _, conflict in
                let (kind, row) = conflict
                if let remote = row.conflict {
                    conflictCard(kind: kind, row: row, remoteValue: remote.value)
                }
            }
            Button {
                onClose()
                controller.retry()
            } label: {
                Text(controller.syncing ? "Sincronizando…" : "Sincronizar agora")
                    .font(.headline).foregroundStyle(.white)
                    .padding(12).frame(maxWidth: .infinity, minHeight: 54)
                    .background(AccessColors.action, in: RoundedRectangle(cornerRadius: 16))
            }
            .disabled(!controller.loaded || controller.syncing)
            .opacity(controller.loaded && !controller.syncing ? 1 : 0.65)
            Button {
                onClose()
                onSignOut()
            } label: {
                Text("Sair da conta").font(.body.weight(.semibold)).foregroundStyle(colors.error)
                    .frame(maxWidth: .infinity, minHeight: 48).contentShape(Rectangle())
            }
        }
        .padding(.horizontal, 24).padding(.top, 12).padding(.bottom, 16)
    }

    private func conflictCard(kind: SyncKind, row: SyncEntry, remoteValue: Bool) -> some View {
        func value(_ checked: Bool) -> String {
            if kind == .favorites { return checked ? "Salvo" : "Não salvo" }
            return checked ? "Concluído" : "Pendente"
        }
        return VStack(alignment: .leading, spacing: 8) {
            Text(kind == .favorites ? "Favorito" : "Progresso")
                .font(.caption.weight(.semibold)).foregroundStyle(colors.link)
            Text(row.label ?? labels[row.id] ?? "Item sem título · \(row.id)")
                .font(.subheadline.bold()).textSelection(.enabled)
            Text("Neste aparelho, \(value(row.value)). Na conta, \(value(remoteValue)).")
                .font(.footnote).foregroundStyle(colors.muted)
            ForEach([true, false], id: \.self) { local in
                Button {
                    onClose()
                    controller.resolve(kind, id: row.id, useLocal: local)
                } label: {
                    Text(local ? "Manter dispositivo" : "Usar conta")
                        .font(.subheadline.weight(.semibold)).foregroundStyle(colors.link)
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(colors.catalogCard, in: RoundedRectangle(cornerRadius: 12))
                }
                .disabled(controller.queued > 0)
            }
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(colors.catalogCanvas, in: RoundedRectangle(cornerRadius: 18))
    }
}
