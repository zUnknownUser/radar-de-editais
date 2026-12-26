import Foundation
import Combine

protocol CatalogListing: Sendable {
    func list(query: String, offset: Int, filters: CatalogFilters) async throws -> CatalogPage
}
extension CatalogAPI: CatalogListing {}

struct CatalogListViewModel {
    var items: [Opportunity] = []
    var nextOffset: Int?
    var loading = false
    var errorMessage: String?
    var unavailableCount = 0

    // Include saved search hits without changing the order or offset of the API pages.
    func includingSaved(_ hits: [Opportunity], favorites: Set<String>) -> Self {
        guard !hits.isEmpty, !favorites.isEmpty else { return self }
        var result = self
        var seen = Set(items.map(\.id))
        result.items += hits.filter { favorites.contains($0.id) && seen.insert($0.id).inserted }
        return result
    }
}

protocol SavedCatalogListing: Sendable {
    func savedPage(query: String, offset: Int, filters: CatalogFilters, ids: [String]) async throws -> CatalogPage
}
extension CatalogAPI: SavedCatalogListing {}

struct SavedCatalogRequest: Equatable, Sendable {
    let ids: Set<String>
    let revision: UUID
    var query = ""
    var filters = CatalogFilters()
    var filtered: Bool { !query.isEmpty || !filters.isEmpty }

    func matches(_ previous: Self?) -> Bool {
        previous?.revision == revision && previous?.query == query && previous?.filters == filters
    }
}

// One cache per account and view (Radar or filtered search). Reuse both published
// and absent IDs only within the same successful query and refresh revision.
@MainActor final class SavedCatalogInteractor: ObservableObject {
    @Published private(set) var model = CatalogListViewModel()
    private var active: SavedCatalogRequest?
    private var cached: SavedCatalogRequest?
    private var rows: [Opportunity] = []
    private var generation = 0

    func presentation(for request: SavedCatalogRequest, fallback: [Opportunity] = []) -> CatalogListViewModel {
        guard !request.ids.isEmpty else { return CatalogListViewModel() }
        var result = request == active ? model : CatalogListViewModel(loading: true)
        if !request.filtered && (result.loading || result.errorMessage != nil) {
            let retained = rows.filter { request.ids.contains($0.id) }
            result = result.includingSaved(retained, favorites: request.ids)
            let unknown = request.ids.subtracting(cached?.ids ?? [])
            result = result.includingSaved(fallback, favorites: unknown)
        }
        return result
    }

    func refresh(_ request: SavedCatalogRequest, api: any SavedCatalogListing) async {
        guard !Task.isCancelled else { return }
        generation += 1
        let current = generation
        active = request
        let matches = request.matches(cached)
        var items = matches ? rows.filter { request.ids.contains($0.id) } : []
        let missing = matches ? request.ids.subtracting(cached?.ids ?? []) : request.ids
        model = CatalogListViewModel(items: items, loading: true)
        do {
            if request.filtered && !missing.isEmpty { try await Task.sleep(nanoseconds: 300_000_000) }
            let ids = missing.sorted()
            for start in stride(from: 0, to: ids.count, by: 100) {
                let batch = Array(ids[start..<min(start + 100, ids.count)])
                var remaining = Set(batch)
                var offset = 0
                while true {
                    try Task.checkCancellation()
                    guard current == generation else { return }
                    let page = try await api.savedPage(query: request.query, offset: offset, filters: request.filters, ids: batch)
                    try Task.checkCancellation()
                    guard current == generation else { return }
                    guard page.items.allSatisfy({ remaining.remove($0.id) != nil }) else { throw CatalogFailure.response }
                    items += page.items
                    guard let next = page.nextOffset else { break }
                    guard next > offset, next <= batch.count, !page.items.isEmpty else { throw CatalogFailure.response }
                    if next == batch.count || remaining.isEmpty { break }
                    offset = next
                }
            }
            cached = request
            rows = items
            model = CatalogListViewModel(items: items, unavailableCount: request.filtered ? 0 : request.ids.count - items.count)
        } catch {
            guard current == generation else { return }
            if Task.isCancelled { active = nil; return }
            let message = (error as? CatalogFailure) == .unauthorized
                ? "Entre novamente para consultar os editais." : "Não foi possível carregar todos os salvos."
            model = CatalogListViewModel(items: items, errorMessage: message)
        }
    }
}

enum CatalogListResponse {
    case started(reset: Bool)
    case loaded(items: [Opportunity], nextOffset: Int?)
    case failed(more: Bool)
    case unauthorized
    case cancelled
}

@MainActor final class CatalogListPresenter: ObservableObject {
    @Published private(set) var model = CatalogListViewModel()
    func present(_ response: CatalogListResponse) {
        switch response {
        case .started(let reset):
            if reset { model = CatalogListViewModel() }
            model.loading = true
            model.errorMessage = nil
        case .loaded(let items, let nextOffset):
            model = CatalogListViewModel(items: items, nextOffset: nextOffset, loading: false, errorMessage: nil)
        case .cancelled:
            model.loading = false
        case .failed(let more):
            model.loading = false
            model.errorMessage = more ? "Não foi possível carregar mais resultados." : "Não foi possível carregar o catálogo."
        case .unauthorized:
            model.loading = false
            model.errorMessage = "Entre novamente para consultar os editais."
        }
    }
}

@MainActor final class CatalogListInteractor: ObservableObject {
    private let api: any CatalogListing
    private let presenter: CatalogListPresenter
    private let debounceNanoseconds: UInt64
    private var generation = 0
    private var items: [Opportunity] = []
    private var nextOffset: Int?
    private var loading = false
    private var activeTerm = ""
    private var activeFilters = CatalogFilters()
    init(api: any CatalogListing, presenter: CatalogListPresenter, debounceNanoseconds: UInt64 = 300_000_000) {
        self.api = api
        self.presenter = presenter
        self.debounceNanoseconds = debounceNanoseconds
    }
    func invalidate() {
        generation += 1
        items = []; nextOffset = nil; loading = true
        presenter.present(.started(reset: true))
    }

    func refresh(query: String, filters: CatalogFilters = CatalogFilters(), retainingItems: Bool = false) async {
        generation += 1
        let current = generation
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let retain = retainingItems && term == activeTerm && filters == activeFilters
        activeTerm = term
        activeFilters = filters
        if !retain { items = []; nextOffset = nil }
        loading = true
        presenter.present(.started(reset: !retain))
        do {
            try await Task.sleep(nanoseconds: debounceNanoseconds)
            let page = try await api.list(query: term, offset: 0, filters: filters)
            guard current == generation else { return }
            guard !Task.isCancelled else { loading = false; presenter.present(.cancelled); return }
            items = page.items; nextOffset = page.nextOffset; loading = false
            presenter.present(.loaded(items: items, nextOffset: nextOffset))
        } catch {
            guard current == generation else { return }
            if Task.isCancelled { loading = false; presenter.present(.cancelled); return }
            loading = false
            presenter.present((error as? CatalogFailure) == .unauthorized ? .unauthorized : .failed(more: false))
        }
    }
    func loadMore(query: String, filters: CatalogFilters = CatalogFilters()) async {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let offset = nextOffset, !loading, term == activeTerm, filters == activeFilters else { return }
        let current = generation
        loading = true
        presenter.present(.started(reset: false))
        do {
            let page = try await api.list(query: term, offset: offset, filters: filters)
            guard current == generation else { return }
            guard !Task.isCancelled else { loading = false; presenter.present(.cancelled); return }
            var seen = Set(items.map(\.id))
            items += page.items.filter { seen.insert($0.id).inserted }
            nextOffset = page.nextOffset; loading = false
            presenter.present(.loaded(items: items, nextOffset: nextOffset))
        } catch {
            guard current == generation else { return }
            if Task.isCancelled { loading = false; presenter.present(.cancelled); return }
            loading = false
            presenter.present((error as? CatalogFailure) == .unauthorized ? .unauthorized : .failed(more: true))
        }
    }
}
