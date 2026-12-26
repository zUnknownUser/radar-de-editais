import SwiftUI

struct DetailView: View {
    let item: Opportunity
    @Binding var favorites: Set<String>
    @Binding var completed: Set<String>
    let canEdit: Bool
    let onBack: () -> Void
    let syncStatus: String

    @EnvironmentObject private var feedback: RadarFeedback
    @Environment(\.openURL) private var openURL
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .title) private var titleSize: CGFloat = 26
    @State private var showSource = false
    private var colors: AccessColors { AccessColors(dark: scheme == .dark) }
    private var saved: Bool { favorites.contains(item.id) }

    var body: some View {
        let done = completed
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                header
                progress(completedIDs: done)
                    .frame(maxWidth: 640)
                    .frame(maxWidth: .infinity)
                    .background(alignment: .top) { AccessColors.petroleum.frame(height: 40) }

                if let summary = item.citedSummary {
                    citedSummary(summary)
                }

                VStack(alignment: .leading, spacing: 7) {
                    Text("Conteúdo do edital").font(.title2.bold()).accessibilityAddTraits(.isHeader)
                    Text(item.topicCount > 0 ? "Marque os tópicos que já estudou." : "Este edital ainda não tem tópicos.")
                        .font(.subheadline).foregroundStyle(colors.muted)
                }
                .padding(.horizontal, 24).padding(.top, 26).padding(.bottom, 16)
                .frame(maxWidth: 640, alignment: .leading)
                .frame(maxWidth: .infinity)
                ForEach(item.sections) { section in
                    studySection(section, completedIDs: done)
                        .padding(.horizontal, 24)
                        .frame(maxWidth: 640)
                        .frame(maxWidth: .infinity)
                }
            }
            .padding(.bottom, 18)
        }
        .buttonStyle(.plain)
        .foregroundStyle(colors.ink)
    }

    private func citedSummary(_ summary: CitedSummary) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Resumo do edital").font(.title2.bold()).accessibilityAddTraits(.isHeader)
            if let role = summary.role { fact("Cargo", role) }
            if let salary = summary.salary { fact("Remuneração", salary) }
            if let exam = summary.examDate {
                fact("Data da prova", exam, display: exam.value.split(separator: "-").reversed().joined(separator: "/"))
            }
        }
        .textSelection(.enabled)
        .padding(.horizontal, 24).padding(.top, 26)
        .frame(maxWidth: 640, alignment: .leading)
        .frame(maxWidth: .infinity)
    }

    private func fact(_ title: String, _ source: CitedSummary.Fact, display: String? = nil) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("\(title) · PDF, pág. \(source.page)").font(.subheadline.weight(.semibold)).foregroundStyle(colors.link)
            Text(verbatim: display ?? source.value)
        }
        .accessibilityElement(children: .combine)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Button(action: onBack) {
                    Label("Voltar", systemImage: "arrow.left")
                        .font(.subheadline.weight(.semibold))
                        .frame(minHeight: 48).contentShape(Rectangle())
                }
                Spacer()
                Button {
                    favorites.formSymmetricDifference([item.id])
                } label: {
                    Image(systemName: saved ? "bookmark.fill" : "bookmark")
                        .foregroundStyle(saved ? AccessColors.mint : .white)
                        .font(.title3.weight(.semibold))
                        .frame(width: 44, height: 44)
                        .background(.white.opacity(0.13), in: Circle())
                }
                .disabled(!canEdit)
                .accessibilityLabel(saved ? "Remover dos salvos" : "Salvar edital")
            }
            .padding(.top, 8).padding(.bottom, 18)
            Text(item.area.uppercased()).font(.caption.bold()).tracking(1)
                .foregroundStyle(AccessColors.mint)
            Text(item.title).font(.system(size: titleSize, weight: .bold, design: .rounded))
                .tracking(-0.5).padding(.top, 8).accessibilityAddTraits(.isHeader)
            Text(item.organization).font(.subheadline).foregroundStyle(.white.opacity(0.86)).padding(.top, 6)
            HStack(spacing: 12) {
                Button(action: openSource) {
                    HStack(spacing: 7) {
                        Text("Abrir documento")
                        Image(systemName: "arrow.up.right").accessibilityHidden(true)
                    }
                    .font(.subheadline.bold())
                    .frame(minHeight: 48).contentShape(Rectangle())
                }.accessibilityAddTraits(.isLink)
                Button { showSource.toggle() } label: {
                    Image(systemName: showSource ? "info.circle.fill" : "info.circle")
                        .font(.title3).frame(width: 48, height: 48).contentShape(Rectangle())
                }
                .accessibilityLabel(showSource ? "Ocultar dados da fonte" : "Ver dados da fonte")
            }
            .padding(.top, 6)
            if showSource {
                VStack(alignment: .leading, spacing: 8) {
                    if let page = item.sourcePage { Text("Página \(page)").bold() }
                    if let url = item.sourceURL { Text(verbatim: url) }
                    if let hash = item.sourceSHA { Text("SHA-256: \(hash)").monospaced() }
                }
                .textSelection(.enabled).font(.footnote).padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.white.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
            }
        }
        .foregroundStyle(.white).fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, 24).padding(.bottom, 16)
        .frame(maxWidth: 640, alignment: .leading).frame(maxWidth: .infinity)
        .background(AccessColors.petroleum)
    }

    private func openSource() {
        guard let raw = item.sourceURL, let url = URL(string: raw), url.scheme == "https",
              url.host?.isEmpty == false, url.user == nil, url.password == nil else {
            feedback.show(.sourceFailed)
            return
        }
        openURL(url) { accepted in
            if !accepted {
                showSource = true
                feedback.show(.sourceFailed)
            }
        }
    }

    private func progress(completedIDs: Set<String>) -> some View {
        let topics = item.sections.flatMap(\.topics)
        let count = topics.filter { completedIDs.contains($0.id) }.count
        let total = topics.count
        let percent = count * 100 / max(total, 1)
        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("Seu progresso").font(.headline)
                Spacer()
                Text("\(percent)%").font(.title2.bold()).monospacedDigit().foregroundStyle(colors.link)
            }
            Capsule().fill(colors.catalogTrack)
                .overlay(alignment: .leading) {
                    GeometryReader { proxy in
                        Capsule().fill(colors.link)
                            .frame(width: proxy.size.width * CGFloat(count) / CGFloat(max(total, 1)))
                            .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: count)
                    }
                }
                .frame(height: 8).accessibilityHidden(true)
            ViewThatFits(in: .horizontal) {
                HStack {
                    topicCount(count, total).fixedSize()
                    Spacer(minLength: 12)
                    RadarSyncStatus(status: syncStatus, colors: colors).fixedSize()
                }
                VStack(alignment: .leading, spacing: 6) {
                    topicCount(count, total)
                    RadarSyncStatus(status: syncStatus, colors: colors)
                }
            }
        }
        .padding(20)
        .background(colors.catalogCard, in: RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).strokeBorder(colors.line.opacity(0.65)))
        .shadow(color: .black.opacity(0.04), radius: 10, y: 4)
        .padding(.horizontal, 24)
    }

    private func topicCount(_ count: Int, _ total: Int) -> some View {
        Text(total == 1 ? "\(count) de 1 tópico" : "\(count) de \(total) tópicos")
            .font(.footnote.weight(.medium)).foregroundStyle(colors.muted)
    }

    private func studySection(_ section: StudySection, completedIDs: Set<String>) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Divider().overlay(colors.line)
            Text(section.title).font(.headline).padding(.top, 20).padding(.bottom, 6)
                .accessibilityAddTraits(.isHeader)
            ForEach(section.topics) { topic in
                let checked = completedIDs.contains(topic.id)
                if topic.id != section.topics.first?.id {
                    Divider().overlay(colors.line).padding(.leading, 34)
                }
                Button {
                    completed.formSymmetricDifference([topic.id])
                } label: {
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: checked ? "checkmark.circle.fill" : "circle")
                            .font(.title3).foregroundStyle(checked ? colors.link : colors.muted)
                            .accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(topic.title).font(.body)
                            if let first = topic.pageStart, let last = topic.pageEnd {
                                Text(first == last ? "Página \(first)" : "Páginas \(first)–\(last)")
                                    .font(.caption).foregroundStyle(colors.muted)
                            }
                        }
                    }
                    .padding(.vertical, 13)
                    .frame(maxWidth: .infinity, minHeight: 48, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .disabled(!canEdit)
                .accessibilityValue(checked ? "Concluído" : "Pendente")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
