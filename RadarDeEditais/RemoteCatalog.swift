import SwiftUI
private let remoteBlue = Color(red: 0.10, green: 0.18, blue: 0.75)
private let remoteLime = Color(red: 0.84, green: 0.96, blue: 0.38)
struct RemoteCatalogView: View {
    let api: CatalogAPI
    @AppStorage("radar.remote.favorites.v1") private var favorites = "[]"
    @AppStorage("radar.remote.completed.v1") private var completed = "[]"
    var body: some View {
        RemoteCatalogBody(api: api, favorites: $favorites, completed: $completed, canEdit: true, accountPanel: nil)
    }
}
struct RemoteCatalogBody: View {
    let api: CatalogAPI
    @Binding var favorites: String
    @Binding var completed: String
    let canEdit: Bool
    var syncEnabled = false
    let accountPanel: AnyView?
    @State private var query = ""
    @State private var onlyFavorites = false
    @State private var items: [Opportunity] = []
    @State private var nextOffset: Int?
    @State private var loading = false
    @State private var errorMessage: String?
    @State private var retry = 0
    @State private var generation = 0
    private var visible: [Opportunity] { let ids = StoredIDs.decode(favorites); return onlyFavorites ? items.filter { ids.contains($0.id) } : items }
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    banner
                    if let accountPanel { accountPanel } else { Text("Modo convidado: dados neste dispositivo").font(.caption).foregroundStyle(.secondary) }
                    VStack(alignment: .leading, spacing: 16) {
                        TextField("Buscar cargo, \u{00e1}rea ou \u{00f3}rg\u{00e3}o", text: $query)
                            .textFieldStyle(.roundedBorder).onChange(of: query) { _, value in if value.count > 100 { query = String(value.prefix(100)) } }
                        HStack { Text("02").font(.caption.monospacedDigit().bold()).foregroundStyle(remoteBlue); Text("Explorar").font(.title3.bold()); Spacer(); Button(onlyFavorites ? "Todos" : "Favoritos") { onlyFavorites.toggle() } }
                        Text(onlyFavorites ? "Favoritos entre os resultados carregados" : "\(items.count) carregado(s)").font(.caption).foregroundStyle(.secondary)
                        if loading && items.isEmpty { ProgressView("Carregando...") }
                        if let errorMessage { Text(errorMessage).font(.subheadline); Button("Tentar novamente") { retry += 1 } }
                        if !loading && errorMessage == nil && visible.isEmpty { Text("Nenhum resultado encontrado.").foregroundStyle(.secondary) }
                        ForEach(visible) { item in
                            HStack(alignment: .top, spacing: 12) {
                                Rectangle().fill(remoteLime).frame(width: 4, height: 64)
                                NavigationLink(value: item.id) {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(item.area.uppercased()).font(.caption2.bold()).foregroundStyle(remoteBlue)
                                        Text(item.title).font(.headline).foregroundStyle(.primary)
                                        Text(item.organization).font(.subheadline).foregroundStyle(.secondary)
                                        Text("Ver conte\u{00fa}do").font(.caption).foregroundStyle(.secondary)
                                    }.frame(maxWidth: .infinity, alignment: .leading)
                                }.buttonStyle(.plain)
                                Button(StoredIDs.decode(favorites).contains(item.id) ? "Salvo" : "Salvar") { favorites = StoredIDs.toggling(item.id, in: favorites) }.font(.caption.bold()).disabled(!canEdit)
                            }.padding(16).frame(minHeight: 90).background(.white, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).stroke(.black.opacity(0.08)))
                        }
                        if nextOffset != nil && !loading { Button("Carregar mais") { Task { await loadMore() } } }
                        if loading && !items.isEmpty { ProgressView("Carregando mais...") }
                    }.padding(.horizontal, 20).padding(.bottom, 36)
                }.frame(maxWidth: 760)
            }.background(Color(red: 0.97, green: 0.97, blue: 0.95).ignoresSafeArea())
                .navigationDestination(for: String.self) { id in RemoteDetailView(api: api, id: id, favorites: $favorites, completed: $completed, canEdit: canEdit, syncEnabled: syncEnabled) }
        }.tint(remoteBlue).preferredColorScheme(.light)
            .task(id: query + "|" + String(retry)) { await refresh() }
    }
    private var banner: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("CADERNO DE ESTUDOS").font(.caption2.bold()).tracking(1.4).foregroundStyle(remoteLime)
            HStack { Text("Estudo com\nclareza.").font(.largeTitle.bold()); Spacer(); Image(systemName: "scope").font(.largeTitle).foregroundStyle(.white.opacity(0.55)) }
            Rectangle().fill(.white.opacity(0.3)).frame(height: 1)
            Text("Cat\u{00e1}logo publicado \u{2022} consulte a fonte").font(.caption)
        }.foregroundStyle(.white).padding(24).frame(maxWidth: .infinity, alignment: .leading).background(remoteBlue)
    }
    @MainActor private func refresh() async {
        generation += 1
        let current = generation
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        items = []; nextOffset = nil; errorMessage = nil; loading = true
        do {
            try await Task.sleep(nanoseconds: 300_000_000)
            let page = try await api.list(query: term)
            guard !Task.isCancelled, current == generation else { return }
            items = page.items; nextOffset = page.nextOffset; loading = false
        } catch {
            guard !Task.isCancelled, current == generation else { return }
            errorMessage = "N\u{00e3}o foi poss\u{00ed}vel carregar o cat\u{00e1}logo."; loading = false
        }
    }
    @MainActor private func loadMore() async {
        guard let offset = nextOffset, !loading else { return }
        let current = generation; let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        loading = true; errorMessage = nil
        do {
            let page = try await api.list(query: term, offset: offset)
            guard current == generation, term == query.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
            var seen = Set(items.map(\.id)); items += page.items.filter { seen.insert($0.id).inserted }
            nextOffset = page.nextOffset; loading = false
        } catch {
            guard current == generation else { return }
            errorMessage = "N\u{00e3}o foi poss\u{00ed}vel carregar mais resultados."; loading = false
        }
    }
}
private struct RemoteDetailView: View {
    let api: CatalogAPI
    let id: String
    @Binding var favorites: String
    @Binding var completed: String
    let canEdit: Bool
    var syncEnabled = false
    @State private var item: Opportunity?
    @State private var failed = false
    @State private var retry = 0
    var body: some View {
        Group {
            if let item { DetailView(item: item, favorites: $favorites, completed: $completed, syncEnabled: syncEnabled).disabled(!canEdit) }
            else if failed { VStack(spacing: 12) { Text("N\u{00e3}o foi poss\u{00ed}vel carregar o detalhe."); Button("Tentar novamente") { retry += 1 } } }
            else { ProgressView("Carregando detalhe...") }
        }.task(id: retry) {
            failed = false; item = nil
            do { let result = try await api.detail(id: id); if !Task.isCancelled { item = result } }
            catch { if !Task.isCancelled { failed = true } }
        }
    }
}
