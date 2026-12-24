import SwiftUI
struct OpportunityCard: View {
    let item: Opportunity
    let isSaved: Bool
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: "building.columns.fill").font(.system(size: 19, weight: .semibold)).foregroundStyle(Palette.teal)
                .frame(width: 48, height: 48).background(Palette.mint, in: RoundedRectangle(cornerRadius: 14))
            VStack(alignment: .leading, spacing: 6) {
                Text(item.title).font(.headline).foregroundStyle(Palette.ink).fixedSize(horizontal: false, vertical: true)
                Text(item.organization).font(.subheadline).foregroundStyle(Palette.muted)
                HStack(spacing: 8) {
                    Text(item.area).font(.caption2.weight(.bold)).foregroundStyle(Palette.teal).padding(.horizontal, 8).padding(.vertical, 5).background(Palette.mint, in: Capsule())
                    Text("\(item.topicCount) t\u{00f3}picos").font(.caption).foregroundStyle(Palette.muted)
                }.padding(.top, 2)
            }
            Spacer(minLength: 0)
            VStack(spacing: 18) {
                if isSaved { Image(systemName: "bookmark.fill").foregroundStyle(Palette.teal) }
                Image(systemName: "arrow.up.right").font(.caption.weight(.bold)).foregroundStyle(Palette.teal)
            }.accessibilityHidden(true)
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(16).radarCard()
        .accessibilityElement(children: .combine)
        .accessibilityValue(isSaved ? "Salvo nos favoritos" : "")
    }
}
struct DetailView: View {
    let item: Opportunity
    @Binding var favorites: String
    @Binding var completed: String
    var syncEnabled = false
    private var saved: Bool { StoredIDs.decode(favorites).contains(item.id) }
    private var completedIDs: Set<String> { StoredIDs.decode(completed) }
    private var doneCount: Int {
        item.sections.flatMap(\.topics).filter { completedIDs.contains($0.id) }.count
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                header
                if item.sourceURL == nil { sourceNotice } else { publishedSource }
                progress
                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Edital verticalizado").font(.title2.bold())
                        Text("Marque os tópicos conforme avan\u{00e7}a").font(.subheadline).foregroundStyle(Palette.muted)
                    }
                    Spacer()
                }
                ForEach(item.sections) { section in
                    sectionCard(section)
                }
            }
            .foregroundStyle(Palette.ink)
            .frame(maxWidth: 780, alignment: .leading)
            .padding(.horizontal, 24).padding(.vertical, 28)
            .frame(maxWidth: .infinity)
        }
        .background(Palette.canvas.ignoresSafeArea())
        .navigationTitle(item.title)
        .modifier(DetailNavigationStyle())
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(item.area.uppercased()).font(.caption.bold()).tracking(1).foregroundStyle(Palette.teal)
                Spacer()
                Text(item.sourceURL == nil ? "Exemplo fict\u{00ed}cio" : "Publicado").font(.caption.weight(.semibold)).foregroundStyle(Palette.muted)
            }
            Text(item.title).font(.system(.largeTitle, design: .rounded).weight(.bold))
            Text(item.organization).font(.headline).foregroundStyle(Palette.muted)
            Text(item.summary).font(.body).foregroundStyle(Palette.muted)
            Button {
                favorites = StoredIDs.toggling(item.id, in: favorites)
            } label: {
                Label(saved ? "Salvo nos favoritos" : (item.sourceURL == nil ? "Salvar exemplo" : "Salvar"), systemImage: saved ? "bookmark.fill" : "bookmark")
                    .font(.subheadline.bold()).padding(.horizontal, 16).padding(.vertical, 11)
                    .foregroundStyle(saved ? Palette.teal : Color.white)
                    .background(saved ? Palette.mint : Palette.teal, in: Capsule())
            }.buttonStyle(.plain)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(20).radarCard()
    }

    private var sourceNotice: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "info.circle.fill").foregroundStyle(Palette.teal)
            VStack(alignment: .leading, spacing: 4) {
                Text("Sem fonte oficial").font(.subheadline.bold())
                Text("Este conteúdo é fictício e serve apenas para demonstrar a experi\u{00ea}ncia. Não use como edital.")
                    .font(.subheadline).foregroundStyle(Palette.muted)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(18).radarCard()
    }

    private var publishedSource: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Documento de origem").font(.headline)
            if let page = item.sourcePage { Text("P\u{00e1}gina \(page)").font(.subheadline) }
            if let raw = item.sourceURL, let url = URL(string: raw) { Link("Abrir documento", destination: url) }
            if let sha = item.sourceSHA { Text("SHA-256: \(sha)").font(.caption2).textSelection(.enabled) }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(18).radarCard()
    }
    private var progress: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Label("Seu progresso", systemImage: "chart.bar.fill").font(.headline)
                Spacer()
                Text("\(doneCount) de \(item.topicCount)").font(.subheadline.bold()).foregroundStyle(Palette.teal)
            }
            ProgressView(value: Double(doneCount), total: Double(max(item.topicCount, 1))).tint(Palette.teal)
            Text(syncEnabled ? "O progresso fica salvo no dispositivo e sincroniza com a conta quando poss\u{00ed}vel." : "O progresso fica salvo apenas neste dispositivo.").font(.caption).foregroundStyle(Palette.muted)
        }
        .padding(20).radarCard()
    }

    private func sectionCard(_ section: StudySection) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(section.title).font(.headline).padding(.bottom, 12)
            ForEach(section.topics) { topic in
                let isDone = completedIDs.contains(topic.id)
                Button {
                    completed = StoredIDs.toggling(topic.id, in: completed)
                } label: {
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: isDone ? "checkmark.circle.fill" : "circle")
                            .foregroundStyle(isDone ? Palette.teal : Palette.muted)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(topic.title).foregroundStyle(Palette.ink)
                            if let start = topic.pageStart, let end = topic.pageEnd {
                                Text(start == end ? "P\u{00e1}gina \(start)" : "P\u{00e1}ginas \(start)\u{2013}\(end)").font(.caption).foregroundStyle(Palette.muted)
                            }
                        }
                        Spacer()
                    }
                    .padding(.vertical, 10).contentShape(Rectangle())
                }
                .buttonStyle(.plain).accessibilityValue(isDone ? "Concluído" : "Pendente")
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading).padding(20).radarCard()
    }
}

private struct DetailNavigationStyle: ViewModifier {
    func body(content: Content) -> some View {
        #if os(iOS)
        content.toolbar(.visible, for: .navigationBar)
        #else
        content
        #endif
    }
}
