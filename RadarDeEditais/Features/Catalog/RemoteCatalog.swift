import Foundation
import SwiftUI

private enum CatalogTab: Hashable { case radar, search, detail }

private struct InterestLookup: Equatable {
    let tab: CatalogTab
    let active: Bool
    let reconciling: Bool
}

// A distinct request lets a retry rerun the same query without resetting a later page.
private struct CatalogRequest: Equatable {
    enum Action: Equatable { case initial, retry, more, reconcile }
    let id = UUID()
    var term = ""
    var filters = CatalogFilters()
    var action: Action = .initial
    var filtered: Bool { !term.isEmpty || !filters.isEmpty }
}

private struct FocusRequest: Equatable {
    let id: String?
    let attempt: Int
}

struct RemoteCatalogBody: View {
    @EnvironmentObject private var feedback: RadarFeedback
    @Environment(\.colorScheme) private var scheme
    @Environment(\.scenePhase) private var phase
    @Binding var favorites: Set<String>
    @Binding var completed: Set<String>
    private let api: CatalogAPI
    let canEdit: Bool
    let accountPanel: AccountPanel

    @State private var tab = CatalogTab.radar
    @State private var origin = CatalogTab.radar
    @State private var showingAccount = false
    @State private var opened: Opportunity?
    @State private var query = ""
    @State private var homeTerm = ""
    @State private var mayRestoreInterest = true
    @State private var interestRevision = UUID()
    @StateObject private var interest = CatalogInterestInteractor()
    @State private var savedSearchItems: [Opportunity] = []
    @State private var onlyFavorites = false
    @StateObject private var saved = SavedCatalogInteractor()
    @StateObject private var savedResults = SavedCatalogInteractor()
    @State private var savedRevision = UUID()
    @FocusState private var typing: Bool
    @Binding private var labels: [String: String]

    // Keep the unfiltered pages available while the search tab is displaying another query.
    @StateObject private var catalog: CatalogListPresenter
    @StateObject private var catalogInteractor: CatalogListInteractor
    @StateObject private var results: CatalogListPresenter
    @StateObject private var searchInteractor: CatalogListInteractor
    @State private var catalogRequest = CatalogRequest()
    @State private var searchRequest = CatalogRequest()
    @State private var completedCatalogRequest: UUID?
    @State private var completedSearchRequest: UUID?
    @State private var starting = true

    // Home and Edital share one detail request, including while it is still in flight.
    @StateObject private var detail: CatalogDetailPresenter
    @StateObject private var detailInteractor: CatalogDetailInteractor
    @State private var detailID: String?
    @State private var detailAttempt = 0
    @State private var retryingDetail = false

    @MainActor init(api: CatalogAPI, favorites: Binding<Set<String>>, completed: Binding<Set<String>>, canEdit: Bool,
                    accountPanel: AccountPanel, labels: Binding<[String: String]>) {
        self.api = api
        self._favorites = favorites
        self._completed = completed
        self.canEdit = canEdit
        self.accountPanel = accountPanel
        self._labels = labels

        let catalog = CatalogListPresenter()
        let results = CatalogListPresenter()
        let detail = CatalogDetailPresenter()
        _catalog = StateObject(wrappedValue: catalog)
        _catalogInteractor = StateObject(wrappedValue: CatalogListInteractor(api: api, presenter: catalog, debounceNanoseconds: 0))
        _results = StateObject(wrappedValue: results)
        _searchInteractor = StateObject(wrappedValue: CatalogListInteractor(api: api, presenter: results))
        _detail = StateObject(wrappedValue: detail)
        _detailInteractor = StateObject(wrappedValue: CatalogDetailInteractor(api: api, presenter: detail))
    }

    private var colors: AccessColors { AccessColors(dark: scheme == .dark) }
    private var unfiltered: CatalogListViewModel {
        starting ? CatalogListViewModel(loading: true) : catalog.model
    }
    private var activeSearch: CatalogRequest? {
        searchRequest.filtered && !onlyFavorites ? searchRequest : nil
    }
    private var activeDocuments: DocumentPageRequest? {
        canObserveInterest && searchRequest.filters.isEmpty ? interest.documentRequest : nil
    }
    private var canObserveInterest: Bool {
        phase == .active && tab != .detail && !onlyFavorites && !showingAccount
    }
    private var savedRequest: SavedCatalogRequest {
        SavedCatalogRequest(ids: favorites, revision: savedRevision)
    }
    private var filteredSavedRequest: SavedCatalogRequest? {
        guard onlyFavorites && searchRequest.filtered else { return nil }
        return SavedCatalogRequest(ids: favorites, revision: searchRequest.id,
                                   query: searchRequest.term, filters: searchRequest.filters)
    }
    private var knownItems: [Opportunity] {
        [opened].compactMap { $0 } + results.model.items + savedSearchItems
    }
    private var savedModel: CatalogListViewModel {
        saved.presentation(for: savedRequest, fallback: unfiltered.items + knownItems)
    }
    private var searchModel: CatalogListViewModel {
        if let request = filteredSavedRequest { return savedResults.presentation(for: request) }
        if onlyFavorites { return savedModel }
        return searchRequest.filtered ? results.model : unfiltered
    }
    private var withSaved: CatalogListViewModel {
        let bookmarks = savedModel
        var list = unfiltered
        let ids = favorites
        if bookmarks.unavailableCount > 0 {
            let available = Set(bookmarks.items.map(\.id))
            list.items.removeAll { ids.contains($0.id) && !available.contains($0.id) }
        }
        if list.items.isEmpty && bookmarks.loading { list.loading = true }
        if list.errorMessage == nil { list.errorMessage = bookmarks.errorMessage }
        return list.includingSaved(bookmarks.items, favorites: ids)
    }
    private var focus: Opportunity? {
        if let opened { return opened }
        let saved = favorites
        let items = withSaved.items
        return items.first { saved.contains($0.id) } ?? items.first
    }
    private var focusRequest: FocusRequest { FocusRequest(id: focus?.id, attempt: detailAttempt) }
    private var loadedFocus: Opportunity? {
        guard case let .loaded(item) = detail.model, item.id == focus?.id else { return nil }
        return item
    }
    private var loadingProgress: Bool {
        guard let focus else { return false }
        if detailID != focus.id { return true }
        if case .loading = detail.model { return true }
        return false
    }
    private var tabSelection: Binding<CatalogTab> {
        Binding { tab } set: { next in
            guard next != tab else { return }
            if next == .detail {
                if let focus { open(focus); return }
                origin = tab
            }
            tab = next
        }
    }

    var body: some View {
        tabs
            .tint(colors.link)
            .background(AccessColors.petroleum.ignoresSafeArea(edges: .top))
            #if os(iOS)
            .overlay {
                // Keep the status bar petroleum even when a scroll view extends behind it.
                GeometryReader { proxy in
                    AccessColors.petroleum
                        .frame(height: proxy.safeAreaInsets.top)
                        .frame(maxHeight: .infinity, alignment: .top)
                        .ignoresSafeArea(edges: .top)
                }
                .accessibilityHidden(true)
                .allowsHitTesting(false)
            }
            #endif
            .allowsHitTesting(!showingAccount)
            .accessibilityHidden(showingAccount)
            .overlay {
                if showingAccount {
                    accountPanel.presented(labels: labels) { showingAccount = false }
                }
            }
            .onChange(of: tab) { _, current in
                if current != .search { typing = false }
                if current != .detail { feedback.dismissIfVisible(.detailFailed) }
                if current == .detail || searchRequest.filtered { clearListNotices() }
            }
            .onChange(of: phase) { _, current in
                if current == .active { interest.expireIfNeeded() }
            }
            .task(id: InterestLookup(tab: tab, active: canObserveInterest,
                                     reconciling: interest.status?.needsReconciliation == true)) {
                await restoreInterest()
            }
            .task(id: interest.expiration) { [expiration = interest.expiration] in
                if let expiration { await interest.waitForExpiration(expiration) }
            }
            .onChange(of: favorites) { _, _ in rememberSavedItems() }
            .onChange(of: accountPanel.controller.catalogRevision) { _, _ in refreshSaved() }
            .onChange(of: accountPanel.controller.unavailableCount) { old, new in
                if new > old { refreshSaved() }
            }
            .modifier(CatalogDayRefresh { refreshCatalog() })
            .task(id: catalogRequest) { [request = catalogRequest] in
                if completedCatalogRequest != request.id { await loadList(request) }
            }
            .task(id: activeSearch) { [request = activeSearch] in
                if let request, completedSearchRequest != request.id { await loadList(request) }
            }
            .task(id: interest.request) { [request = interest.request] in
                guard let request, await interest.observe(request, api: api, canPoll: { canObserveInterest }),
                      request.term == searchRequest.term, !onlyFavorites,
                      searchRequest.action != .more else { return }
                searchRequest = CatalogRequest(term: request.term, filters: searchRequest.filters, action: .reconcile)
            }
            .task(id: activeDocuments) { [request = activeDocuments] in
                if let request { await interest.loadDocuments(request, api: api) }
            }
            .task(id: savedRequest) { [request = savedRequest] in
                await loadSaved(request)
            }
            .task(id: filteredSavedRequest) { [request = filteredSavedRequest] in
                if let request { await loadSaved(request) }
            }
            .task(id: focusRequest) { [request = focusRequest] in await loadDetail(request) }
    }

    @ViewBuilder private var tabs: some View {
        #if os(iOS)
        if #available(iOS 26.1, *) {
            tabView.tabViewBottomAccessory(isEnabled: tab == .search && !typing && opened != nil) {
                if let opened {
                    CatalogResumeAccessory(item: opened, colors: colors) { open(opened) }
                }
            }
        } else {
            tabView
        }
        #else
        tabView
        #endif
    }

    private var tabView: some View {
        TabView(selection: tabSelection) {
            Tab("Radar", systemImage: "dot.radiowaves.left.and.right", value: CatalogTab.radar) {
                home.catalogBackground(colors)
            }
            Tab("Buscar", systemImage: "magnifyingglass", value: CatalogTab.search) {
                CatalogSearch(
                    colors: colors, model: searchModel,
                    api: api, status: interest.status,
                    submit: {
                        interestRevision = UUID()
                        mayRestoreInterest = false
                        if CatalogSearchJob.validTerm(searchRequest.term) { homeTerm = searchRequest.term }
                        interest.submit(searchRequest.term)
                    },
                    documents: interest.documents, requestDocuments: interest.requestDocuments,
                    filters: Binding(get: { searchRequest.filters }, set: { updateSearch(query, filters: $0, reapply: true) }),
                    query: Binding(get: { query }, set: { updateSearch($0, filters: searchRequest.filters) }),
                    onlyFavorites: $onlyFavorites,
                    favorites: $favorites, canEdit: canEdit, open: open,
                    loadPage: {
                        if onlyFavorites { retrySaved(filtered: searchRequest.filtered) }
                        else { requestPage(filtered: searchRequest.filtered) }
                    }, typing: $typing
                )
                #if os(iOS)
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    // On 26.0 an empty bottom accessory would reserve space on every tab.
                    if #unavailable(iOS 26.1) {
                        if !typing, let opened {
                            CatalogResumeAccessory(item: opened, colors: colors) { open(opened) }
                                .frame(height: 58)
                                .glassEffect()
                                .padding(.horizontal, 18).padding(.vertical, 6)
                        }
                    }
                }
                #endif
                .catalogBackground(colors)
            }
            Tab("Edital", systemImage: "book", value: CatalogTab.detail) {
                detailPage.catalogBackground(colors)
            }
        }
        #if os(iOS)
        .tabBarMinimizeBehavior(.onScrollDown)
        #endif
    }

    private var home: some View {
        let controller = accountPanel.controller
        return RadarHome(
            colors: colors, identity: CatalogIdentity(accountPanel.displayName), status: controller.status,
            needsAttention: controller.networkIssue || controller.authIssue || controller.syncStorageIssue || controller.localError != nil ||
                !controller.conflicts.isEmpty || controller.pending > 0,
            catalog: withSaved, focus: focus, detail: loadedFocus, loadingProgress: loadingProgress,
            favorites: $favorites, completed: completed, canEdit: canEdit,
            showAccount: { showingAccount = true }, search: search,
            interest: Binding(get: { homeTerm }, set: {
                interestRevision = UUID()
                mayRestoreInterest = false
                homeTerm = $0
                if homeTerm.trimmingCharacters(in: .whitespacesAndNewlines) != searchRequest.term {
                    interest.reset()
                }
            }),
            searchStatus: homeTerm == searchRequest.term ? interest.status : nil,
            showSearch: { onlyFavorites = false; tab = .search },
            submit: searchFromHome, open: open,
            loadPage: {
                if savedModel.errorMessage != nil { retrySaved(filtered: false) }
                if unfiltered.errorMessage != nil { requestPage(filtered: false) }
            }
        )
    }

    @ViewBuilder private var detailPage: some View {
        if let item = loadedFocus {
            DetailView(item: item, favorites: $favorites, completed: $completed, canEdit: canEdit,
                       onBack: { tab = origin }, syncStatus: accountPanel.controller.status)
                .id(item.id)
        } else {
            VStack(spacing: 0) {
                HStack(spacing: 12) {
                    Button { tab = origin } label: {
                        Image(systemName: "chevron.left").font(.headline).frame(width: 44, height: 44)
                    }
                    .accessibilityLabel("Voltar")
                    CatalogHeading(title: "Edital")
                    Spacer()
                }
                .buttonStyle(.plain).foregroundStyle(.white)
                .padding(.horizontal, 12).padding(.vertical, 14)
                .background(AccessColors.petroleum)
                Spacer()
                VStack(spacing: 12) {
                    if focus == nil && !withSaved.loading {
                        Text("Escolha um edital").font(.title2.bold())
                        Button("Buscar editais") { search(false) }.foregroundStyle(.white)
                    } else if detailID == focus?.id, case .failed = detail.model {
                        Text(accountPanel.controller.authIssue ? RadarNotice.syncAuth.copy.title : RadarNotice.detailFailed.copy.title)
                            .font(.headline)
                        Button("Tentar novamente") { retryDetail(explicit: true) }.foregroundStyle(.white)
                    } else {
                        ProgressView("Carregando edital…").tint(colors.link)
                    }
                }
                .foregroundStyle(colors.ink).multilineTextAlignment(.center)
                .buttonStyle(.borderedProminent).tint(AccessColors.action).padding(22)
                Spacer()
            }
        }
    }

    private func open(_ item: Opportunity) {
        if tab != .detail { origin = tab }
        if detailID == item.id, case .failed = detail.model { retryDetail(explicit: false) }
        opened = item
        tab = .detail
    }

    private func search(_ savedOnly: Bool) {
        updateSearch("", filters: CatalogFilters())
        onlyFavorites = savedOnly
        tab = .search
    }

    private func searchFromHome(_ term: String) {
        homeTerm = term
        onlyFavorites = false
        updateSearch(term, filters: searchRequest.filters, reapply: true)
        tab = .search
        interest.submit(term)
    }

    // Only the initial restore may fill empty fields. Subsequent lookups
    // follow server-side renewals of the same term without sending a new POST.
    private func restoreInterest() async {
        guard canObserveInterest, !Task.isCancelled,
              interest.request == nil else { return }
        let initial = mayRestoreInterest && tab == .radar && query.isEmpty &&
            homeTerm.isEmpty && searchRequest.filters.isEmpty
        guard initial || (interest.status != nil && homeTerm == searchRequest.term) else { return }
        let revision = interestRevision
        let reconciling = interest.status?.needsReconciliation == true
        var wait = 0
        repeat {
            if wait > 0 {
                do { try await Task.sleep(for: .seconds(wait)) } catch { return }
            }
            wait = min(240, max(60, wait * 2))
            guard !Task.isCancelled, canObserveInterest, revision == interestRevision,
                  interest.request == nil else { return }
            let latest: LatestInterest
            do {
                latest = try await api.latestInterest()
            } catch CatalogFailure.unauthorized, CatalogFailure.notFound {
                return
            } catch {
                continue
            }
            guard !Task.isCancelled, revision == interestRevision, canObserveInterest, !initial || mayRestoreInterest,
                  interest.request == nil else { return }
            guard let term = latest.interest else { interest.reset(); return }
            if initial {
                homeTerm = term
                updateSearch(term, filters: searchRequest.filters)
            } else if term != searchRequest.term {
                interest.reset()
                return
            }
            interest.restore(latest, reconciling: reconciling)
        } while reconciling && interest.status?.needsReconciliation == true
    }

    private func clearListNotices() {
        feedback.dismissIfVisible(.catalogFailed)
        feedback.dismissIfVisible(.moreFailed)
    }

    private func rememberSavedItems() {
        savedSearchItems = CatalogListViewModel().includingSaved(knownItems, favorites: favorites).items
    }

    private func refreshCatalog() {
        rememberSavedItems()
        catalogRequest = CatalogRequest()
        savedRevision = UUID()
        if opened != nil { retryDetail(explicit: false) }
        if searchRequest.filtered {
            searchInteractor.invalidate()
            searchRequest = CatalogRequest(term: searchRequest.term, filters: searchRequest.filters)
        }
    }

    private func refreshSaved() {
        savedRevision = UUID()
        if filteredSavedRequest != nil { retrySaved(filtered: true) }
    }

    private func updateSearch(_ value: String, filters: CatalogFilters, reapply: Bool = false) {
        mayRestoreInterest = false
        // Match the API's 100-code-point limit without splitting a composed character.
        var length = 0
        query = String(value.replacingOccurrences(of: "\0", with: "").prefix { character in
            length += character.unicodeScalars.count
            return length <= 100
        })
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if term != searchRequest.term {
            interestRevision = UUID()
            interest.reset()
        }
        guard reapply || term != searchRequest.term || filters != searchRequest.filters else { return }
        clearListNotices()
        rememberSavedItems()
        searchInteractor.invalidate()
        searchRequest = CatalogRequest(term: term, filters: filters)
        if reapply {
            if onlyFavorites { savedRevision = UUID() }
            else if !searchRequest.filtered { catalogRequest = CatalogRequest() }
        }
    }

    private func retrySaved(filtered: Bool) {
        clearListNotices()
        if filtered {
            searchRequest = CatalogRequest(term: searchRequest.term, filters: searchRequest.filters)
        } else {
            savedRevision = UUID()
        }
    }

    private func loadSaved(_ request: SavedCatalogRequest) async {
        let interactor = request.filtered ? savedResults : saved
        await interactor.refresh(request, api: api)
        guard !Task.isCancelled, request == (request.filtered ? filteredSavedRequest : savedRequest) else { return }
        labels.merge(interactor.model.items.lazy.map { ($0.id, $0.title) }) { _, title in title }
    }

    private func requestPage(filtered: Bool) {
        let model = filtered ? results.model : unfiltered
        guard !model.loading else { return }
        clearListNotices()
        let action: CatalogRequest.Action = model.nextOffset == nil ? .retry : .more
        if filtered {
            searchRequest = CatalogRequest(term: searchRequest.term, filters: searchRequest.filters, action: action)
        } else {
            catalogRequest = CatalogRequest(action: action)
        }
    }

    private func loadList(_ request: CatalogRequest) async {
        let filtered = request.filtered
        guard !Task.isCancelled, request == (filtered ? searchRequest : catalogRequest) else { return }
        let interactor = filtered ? searchInteractor : catalogInteractor
        if request.action == .more {
            await interactor.loadMore(query: request.term, filters: request.filters)
        } else {
            await interactor.refresh(query: request.term, filters: request.filters, retainingItems: request.action == .reconcile)
        }
        guard !Task.isCancelled, request == (filtered ? searchRequest : catalogRequest) else { return }
        if filtered { completedSearchRequest = request.id }
        else { starting = false; completedCatalogRequest = request.id }
        let model = filtered ? results.model : catalog.model
        labels.merge(model.items.lazy.map { ($0.id, $0.title) }) { _, title in title }
        let visible = tab == .search ? !onlyFavorites && filtered == searchRequest.filtered : (tab == .radar && !filtered)
        guard visible, !accountPanel.controller.authIssue else { return }
        if model.errorMessage != nil {
            feedback.show(model.nextOffset == nil ? .catalogFailed : .moreFailed)
        } else if request.action == .retry || request.action == .more {
            feedback.show(.catalogUpdated)
        }
    }

    private func retryDetail(explicit: Bool) {
        feedback.dismissIfVisible(.detailFailed)
        detailID = nil
        retryingDetail = explicit
        detailAttempt += 1
    }

    private func loadDetail(_ request: FocusRequest) async {
        guard !Task.isCancelled, request == focusRequest, let id = request.id else { return }
        detailID = id
        let retry = retryingDetail
        retryingDetail = false
        await detailInteractor.load(id: id)
        guard !Task.isCancelled, request == focusRequest else { return }
        if tab == .detail && opened == nil { opened = focus }
        switch detail.model {
        case .loaded(let item):
            var titles = [item.id: item.title]
            for section in item.sections {
                for topic in section.topics { titles[topic.id] = topic.title }
            }
            labels.merge(titles) { _, title in title }
            if tab == .detail && retry { feedback.show(.detailRestored) }
        case .failed:
            if tab == .detail && !accountPanel.controller.authIssue { feedback.show(.detailFailed) }
        case .loading: break
        }
    }
}

private extension View {
    func catalogBackground(_ colors: AccessColors) -> some View {
        frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(colors.catalogCanvas, ignoresSafeAreaEdges: [.horizontal, .bottom])
            .background(AccessColors.petroleum.ignoresSafeArea(edges: .top))
    }
}
