import SwiftUI

private enum HomeStyle {
    static let blue = Color(red: 0.16, green: 0.23, blue: 0.77)
    static let ink = Color(red: 0.08, green: 0.10, blue: 0.20)
    static let muted = Color(red: 0.37, green: 0.40, blue: 0.48)
    static let paper = Color(red: 0.97, green: 0.97, blue: 0.95)
    static let lime = Color(red: 0.84, green: 0.96, blue: 0.38)
}

struct ContentView: View {
    private let opportunities: [Opportunity]
    @AppStorage("radar.favorites.v1") private var favorites = "[]"
    @AppStorage("radar.completed.v1") private var completed = "[]"
    @State private var query = ""
    @State private var onlyFavorites = false

    init(repository: any OpportunityRepository = DemoRepository()) {
        opportunities = repository.all()
    }

    private var visible: [Opportunity] {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let saved = StoredIDs.decode(favorites)
        return opportunities.filter { item in
            let matches = term.isEmpty || [item.title, item.organization, item.area].joined(separator: " ").localizedStandardContains(term)
            return matches && (!onlyFavorites || saved.contains(item.id))
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    HomeMasthead()
                    content
                }
                .frame(maxWidth: 760, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .background(HomeStyle.paper.ignoresSafeArea())
            .navigationDestination(for: Opportunity.self) { item in
                DetailView(item: item, favorites: $favorites, completed: $completed)
            }
            .modifier(RootNavigationStyle())
        }
        .tint(HomeStyle.blue)
        .preferredColorScheme(.light)
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 22) {
            search
            if query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !onlyFavorites, let focus = opportunities.first {
                VStack(alignment: .leading, spacing: 10) {
                    sectionLabel("01", "Em foco")
                    NavigationLink(value: focus) {
                        StudyCard(item: focus, completed: StoredIDs.decode(completed))
                    }.buttonStyle(.plain)
                }
            }
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .center) {
                    sectionLabel("02", onlyFavorites ? "Favoritos" : "Explorar")
                    Spacer(minLength: 8)
                    Button { onlyFavorites.toggle() } label: {
                        Label(onlyFavorites ? "Todos" : "Favoritos", systemImage: onlyFavorites ? "square.grid.2x2" : "bookmark")
                            .font(.caption.weight(.semibold))
                            .padding(.horizontal, 12).padding(.vertical, 9)
                            .background(.white, in: Capsule())
                            .overlay(Capsule().stroke(HomeStyle.ink.opacity(0.16), lineWidth: 1))
                    }.buttonStyle(.plain)
                }
                Text(visible.count == 1 ? "1 exemplo fict\u{00ed}cio" : "\(visible.count) exemplos fict\u{00ed}cios")
                    .font(.caption).foregroundStyle(HomeStyle.muted)
                if visible.isEmpty {
                    Text(onlyFavorites ? "Nenhum exemplo salvo ainda." : "Nenhum exemplo encontrado.")
                        .font(.subheadline).foregroundStyle(HomeStyle.muted)
                        .frame(maxWidth: .infinity, alignment: .leading).padding(20)
                        .background(.white, in: RoundedRectangle(cornerRadius: 12))
                } else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 290), spacing: 10)], spacing: 10) {
                        ForEach(visible) { item in
                            NavigationLink(value: item) {
                                CatalogRow(item: item, isSaved: StoredIDs.decode(favorites).contains(item.id))
                            }.buttonStyle(.plain)
                        }
                    }
                }
            }
        }
        .foregroundStyle(HomeStyle.ink)
        .padding(.horizontal, 20).padding(.bottom, 36)
    }

    private func sectionLabel(_ number: String, _ title: String) -> some View {
        HStack(spacing: 9) {
            Text(number).font(.caption2.monospacedDigit().weight(.bold))
                .foregroundStyle(HomeStyle.blue)
            Text(title).font(.title3.weight(.bold))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(title)
    }

    private var search: some View {
        HStack(spacing: 12) {
            Image(systemName: "magnifyingglass").foregroundStyle(HomeStyle.blue)
            TextField("Buscar cargo, \u{00e1}rea ou \u{00f3}rg\u{00e3}o", text: $query)
                .textFieldStyle(.plain).accessibilityLabel("Buscar exemplos")
            if !query.isEmpty {
                Button { query = "" } label: { Image(systemName: "xmark.circle.fill") }
                    .buttonStyle(.plain).foregroundStyle(HomeStyle.muted).accessibilityLabel("Limpar busca")
            }
        }
        .padding(16)
        .background(.white, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(HomeStyle.ink.opacity(0.18), lineWidth: 1))
    }
}

private struct HomeMasthead: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(alignment: .center) {
                Text("CADERNO DE ESTUDOS").font(.caption2.weight(.bold)).tracking(1.5)
                Spacer()
                Image(systemName: "scope").font(.title3.weight(.medium))
            }
            .foregroundStyle(HomeStyle.lime)
            HStack(alignment: .bottom, spacing: 15) {
                Text("Estudo com\nclareza.").font(.largeTitle.weight(.bold)).fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                RadarMark().frame(width: 78, height: 78).accessibilityHidden(true)
            }
            Rectangle().fill(Color.white.opacity(0.3)).frame(height: 1)
            Text("Exemplos fict\u{00ed}cios \u{2022} sem fonte oficial")
                .font(.caption.weight(.medium)).foregroundStyle(Color.white.opacity(0.85))
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 24).padding(.vertical, 24)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(HomeStyle.blue)
    }
}

private struct RadarMark: View {
    var body: some View {
        ZStack {
            Circle().stroke(Color.white.opacity(0.35), lineWidth: 1)
            Circle().stroke(Color.white.opacity(0.35), lineWidth: 1).padding(16)
            Rectangle().fill(Color.white.opacity(0.35)).frame(width: 1)
            Rectangle().fill(Color.white.opacity(0.35)).frame(height: 1)
            Circle().fill(HomeStyle.lime).frame(width: 8, height: 8)
        }
    }
}

private struct StudyCard: View {
    let item: Opportunity
    let completed: Set<String>
    private var done: Int { item.sections.flatMap(\.topics).filter { completed.contains($0.id) }.count }
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("EXEMPLO EM FOCO").font(.caption2.weight(.bold)).tracking(1)
                Spacer()
                Text(item.area.uppercased()).font(.caption2.weight(.semibold))
            }.foregroundStyle(HomeStyle.blue)
            VStack(alignment: .leading, spacing: 4) {
                Text(item.title).font(.title3.weight(.bold)).fixedSize(horizontal: false, vertical: true)
                Text(item.organization).font(.subheadline).foregroundStyle(HomeStyle.muted)
            }
            HStack {
                Text("Seu progresso").font(.caption.weight(.semibold))
                Spacer()
                Text("\(done) de \(item.topicCount) t\u{00f3}picos").font(.caption.monospacedDigit()).foregroundStyle(HomeStyle.muted)
            }
            ProgressView(value: Double(done), total: Double(max(item.topicCount, 1))).tint(HomeStyle.blue)
            Text("Abrir estudo").font(.caption.weight(.bold)).foregroundStyle(HomeStyle.blue)
        }
        .foregroundStyle(HomeStyle.ink)
        .padding(18).frame(maxWidth: .infinity, alignment: .leading)
        .background(.white, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(HomeStyle.ink.opacity(0.18), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}

private struct CatalogRow: View {
    let item: Opportunity
    let isSaved: Bool
    var body: some View {
        HStack(alignment: .top, spacing: 14) {
            Rectangle().fill(HomeStyle.lime).frame(width: 5)
            VStack(alignment: .leading, spacing: 5) {
                Text(item.area.uppercased()).font(.caption2.weight(.bold)).tracking(0.8).foregroundStyle(HomeStyle.blue)
                Text(item.title).font(.headline).fixedSize(horizontal: false, vertical: true)
                Text(item.organization).font(.subheadline).foregroundStyle(HomeStyle.muted)
                Text("\(item.topicCount) t\u{00f3}picos").font(.caption).foregroundStyle(HomeStyle.muted)
            }
            Spacer(minLength: 0)
            if isSaved { Image(systemName: "bookmark.fill").foregroundStyle(HomeStyle.blue) }
        }
        .foregroundStyle(HomeStyle.ink)
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(.white, in: RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(HomeStyle.ink.opacity(0.12), lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityValue(isSaved ? "Salvo nos favoritos" : "")
    }
}

private struct RootNavigationStyle: ViewModifier {
    func body(content: Content) -> some View {
        #if os(iOS)
        content.toolbar(.hidden, for: .navigationBar)
        #else
        content
        #endif
    }
}
