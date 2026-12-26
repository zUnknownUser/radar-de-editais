import Foundation
import SwiftUI

struct RadarHome: View {
    let colors: AccessColors
    let identity: CatalogIdentity
    let status: String
    let needsAttention: Bool
    let catalog: CatalogListViewModel
    let focus: Opportunity?
    let detail: Opportunity?
    let loadingProgress: Bool
    @Binding var favorites: Set<String>
    let completed: Set<String>
    let canEdit: Bool
    let showAccount: () -> Void
    let search: (Bool) -> Void
    @Binding var interest: String
    let searchStatus: CatalogInterestStatus?
    let showSearch: () -> Void
    let submit: (String) -> Void
    let open: (Opportunity) -> Void
    let loadPage: () -> Void
    @State private var invalidInterest = false
    @FocusState private var editingInterest: Bool
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .title) private var titleSize: CGFloat = 28

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    header
                    interestField
                    if let focus {
                        Divider().overlay(Color.white.opacity(0.18))
                        currentStudy(focus)
                    }
                }
                .foregroundStyle(.white)
                .padding(.horizontal, 24).padding(.bottom, focus == nil ? 6 : 26)
                .frame(maxWidth: 640).frame(maxWidth: .infinity)
                .background(AccessColors.petroleum)
                .clipped()

                VStack(spacing: 0) {
                    if let focus {
                        otherOpportunities(excluding: focus.id)
                    } else if !catalog.loading && catalog.errorMessage == nil {
                        Text("Nenhum edital publicado no catálogo.").font(.headline).foregroundStyle(colors.ink)
                            .padding(.vertical, 32)
                    }
                    if catalog.loading || catalog.errorMessage != nil {
                        CatalogListFooter(model: catalog, colors: colors, request: loadPage)
                    }
                }
                .padding(.horizontal, 24).padding(.top, 18)
                .frame(maxWidth: 640)
            }
            .padding(.bottom, 20)
        }
        .scrollBounceBehavior(.basedOnSize)
        .scrollDismissesKeyboard(.interactively)
        .onDisappear { editingInterest = false }
    }

    private var interestField: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Qual concurso você procura?")
                .font(.title3.bold()).accessibilityAddTraits(.isHeader)
            CatalogSearchField(colors: colors, prompt: "Concurso, cargo ou órgão", text: $interest,
                               typing: $editingInterest, submit: {
                let term = interest.trimmingCharacters(in: .whitespacesAndNewlines)
                invalidInterest = !CatalogSearchJob.validTerm(term)
                if !invalidInterest { submit(term) }
            })
            .onChange(of: interest) { invalidInterest = false }
            if let searchStatus, !invalidInterest {
                Text(searchStatus.message).font(.footnote).fixedSize(horizontal: false, vertical: true)
                Button(searchStatus.expired ? "Buscar novamente" : "Ver busca") {
                    editingInterest = false
                    if searchStatus.expired {
                        submit(interest.trimmingCharacters(in: .whitespacesAndNewlines))
                    } else {
                        showSearch()
                    }
                }
                .buttonStyle(.plain).font(.subheadline.bold()).foregroundStyle(AccessColors.mint).frame(minHeight: 44)
            } else {
                Text(invalidInterest
                     ? "Digite de 2 a 100 caracteres, incluindo uma letra ou um número."
                     : "A busca consulta as fontes cadastradas. A cobertura ainda é limitada.")
                    .font(.footnote).foregroundStyle(.white.opacity(0.9))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.top, 8).padding(.bottom, 20)
    }

    private var header: some View {
        HStack(spacing: 11) {
            AccessMark()
            Text(identity.firstName.map { "Olá, \($0)" } ?? "Seu radar")
                .font(.headline).fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            Button(action: showAccount) {
                ZStack {
                    Circle().fill(AccessColors.avatar)
                    if let initials = identity.initials {
                        Text(initials).font(.subheadline.bold()).lineLimit(1).minimumScaleFactor(0.5).padding(5)
                    } else {
                        Image(systemName: "person.fill").font(.headline)
                    }
                }
                .frame(width: 40, height: 40)
                .foregroundStyle(AccessColors.petroleum)
                .overlay(alignment: .bottomTrailing) {
                    Circle().fill(needsAttention ? Color.orange : AccessColors.mint)
                        .frame(width: 11, height: 11)
                        .overlay(Circle().stroke(AccessColors.petroleum, lineWidth: 2))
                }
                .frame(width: 48, height: 48).contentShape(Circle())
            }
            .buttonStyle(.plain).padding(.trailing, -4)
            .accessibilityLabel("Conta").accessibilityValue(status)
        }
        .padding(.vertical, 9)
    }

    private func currentStudy(_ item: Opportunity) -> some View {
        let topics = detail?.sections.flatMap(\.topics) ?? []
        let done = topics.filter { completed.contains($0.id) }.count
        let total = topics.count
        let action = done == 0 ? "Abrir edital" : done == total ? "Revisar edital" : "Continuar estudo"
        let showDial = typeSize <= .xLarge
        return VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("Edital em foco").font(.subheadline.weight(.semibold))
                    .foregroundStyle(AccessColors.mint)
                Spacer()
                CatalogBookmark(item: item, colors: colors, favorites: $favorites, canEdit: canEdit, onPetroleum: true)
                    .padding(.trailing, -9)
            }
            .padding(.top, 10)
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(item.title).font(.system(size: titleSize, weight: .bold))
                        .tracking(-0.65).accessibilityAddTraits(.isHeader)
                    Text(item.organization).font(.subheadline).foregroundStyle(.white.opacity(0.84))
                        .padding(.top, 7)
                    if loadingProgress {
                        Text("Carregando…").font(.subheadline).foregroundStyle(.white.opacity(0.84))
                            .padding(.top, 16)
                    } else if total > 0 {
                        let count = total == 1 ? "\(done) de 1 tópico" : "\(done) de \(total) tópicos"
                        Text(showDial ? count : "\(count) · \(done * 100 / total)%")
                            .font(.subheadline.weight(.medium)).padding(.top, 16)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                if showDial {
                    if loadingProgress {
                        ProgressView().tint(AccessColors.mint).frame(width: 110, height: 110)
                            .accessibilityHidden(true)
                    } else if total > 0 {
                        StudyDial(done: done, total: total)
                    }
                }
            }
            .padding(.top, 4)
            Button { open(item) } label: {
                HStack(spacing: 12) {
                    Text(action).multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    Image(systemName: "arrow.right").accessibilityHidden(true)
                }
                .font(.headline).foregroundStyle(AccessColors.petroleumLight)
                .padding(.horizontal, 18).padding(.vertical, 12)
                .frame(maxWidth: .infinity, minHeight: 54)
                .background(AccessColors.mint, in: RoundedRectangle(cornerRadius: 14))
            }
            .buttonStyle(.plain).padding(.top, 24)
        }
    }

    @ViewBuilder private func otherOpportunities(excluding id: String) -> some View {
        let other = catalog.items.filter { $0.id != id }
        let saved = favorites
        let bookmarks = other.filter { saved.contains($0.id) }
        let showSaved = !bookmarks.isEmpty
        let entries = showSaved ? bookmarks : other
        if !entries.isEmpty || catalog.nextOffset != nil {
            HStack(spacing: 12) {
                Text(showSaved ? "Seus salvos" : "Explore editais")
                    .font(.title2.bold()).foregroundStyle(colors.ink)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 0)
                Button { search(showSaved) } label: {
                    HStack(spacing: 5) {
                        Text("Ver todos")
                        Image(systemName: "chevron.right").font(.caption.bold()).accessibilityHidden(true)
                    }
                    .font(.subheadline.weight(.semibold)).foregroundStyle(colors.link)
                    .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(showSaved ? "Ver todos os editais salvos" : "Ver todos os editais")
            }
            ForEach(entries.prefix(4)) { item in
                if item.id != entries.first?.id { Divider().overlay(colors.line) }
                CatalogRow(item: item, colors: colors, favorites: $favorites, canEdit: canEdit, open: open)
            }
        }
    }
}

private struct StudyDial: View {
    let done: Int
    let total: Int
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let progress = CGFloat(done) / CGFloat(total)
        ZStack {
            Circle().stroke(.white.opacity(0.17), lineWidth: 5)
            Circle().trim(from: 0, to: progress)
                .stroke(AccessColors.mint, style: StrokeStyle(lineWidth: 5, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .animation(reduceMotion ? nil : .easeOut(duration: 0.24), value: done)
            Path { path in
                for index in 0..<48 {
                    let angle = CGFloat(index) * .pi / 24
                    let inner: CGFloat = index.isMultiple(of: 4) ? 33 : 36
                    path.move(to: CGPoint(x: 46 + inner * cos(angle), y: 46 + inner * sin(angle)))
                    path.addLine(to: CGPoint(x: 46 + 39 * cos(angle), y: 46 + 39 * sin(angle)))
                }
            }
            .stroke(AccessColors.mint.opacity(0.53), lineWidth: 1)
            Text("\(done * 100 / total)%")
                .font(.system(size: 25, weight: .semibold)).tracking(-0.8).monospacedDigit()
                .lineLimit(1).minimumScaleFactor(0.75).frame(width: 60)
        }
        .frame(width: 92, height: 92)
        .background {
            ZStack {
                Circle().stroke(AccessColors.mint.opacity(0.15)).frame(width: 132, height: 132)
                Circle().stroke(AccessColors.mint.opacity(0.10)).frame(width: 178, height: 178)
                Circle().fill(AccessColors.mint).frame(width: 5, height: 5).offset(x: -40, y: -52.5)
                Circle().fill(AccessColors.mint.opacity(0.7)).frame(width: 4, height: 4).offset(x: 48, y: 45)
            }
            .frame(width: 178, height: 178)
            .mask(LinearGradient(colors: [.clear, .white, .white], startPoint: .leading, endPoint: .trailing))
            .allowsHitTesting(false)
        }
        .frame(width: 110, height: 110)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Progresso")
        .accessibilityValue("\(done * 100 / total)%")
    }
}
