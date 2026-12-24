import Foundation
actor MockCatalog: CatalogListing {
    private struct Request {
        let key: String
        let filters: CatalogFilters
        let continuation: CheckedContinuation<CatalogPage, Error>
    }
    private var pending: [Request] = []
    func list(query: String, offset: Int, filters: CatalogFilters) async throws -> CatalogPage {
        try await withCheckedThrowingContinuation { continuation in
            pending.append(Request(key: "\(query):\(offset)", filters: filters, continuation: continuation))
        }
    }
    func has(_ key: String, filters: CatalogFilters) -> Bool {
        pending.contains { $0.key == key && $0.filters == filters }
    }
    func respond(_ key: String, _ result: Result<CatalogPage, Error>, filters: CatalogFilters = CatalogFilters()) {
        guard let index = pending.firstIndex(where: { $0.key == key && $0.filters == filters }) else {
            fatalError("missing request \(key) with \(filters)")
        }
        pending.remove(at: index).continuation.resume(with: result)
    }
}
enum TestFailure: Error { case offline }
actor SavedPages: SavedCatalogListing {
    private(set) var requests = [[String]]()
    private var published = false
    func publish() { published = true }
    func savedPage(query: String, offset: Int, filters: CatalogFilters, ids: [String]) async throws -> CatalogPage {
        precondition(!ids.isEmpty && ids.count <= 100)
        requests.append(ids)
        if query == "offline" { throw TestFailure.offline }
        if query == "wrong" { return page(["outside-account"], nil) }
        if query == "match" {
            precondition(filters.deadlineDays == 0 && filters.ufs == ["SP"])
            return page(ids.filter { $0 == "id-101" }, nil)
        }
        let available = ids.filter { published || $0 != "id-000" }
        let end = min(available.count, offset + 75)
        return page(Array(available[offset..<end]), end < available.count ? end : nil)
    }
}
func item(_ id: String) -> Opportunity { Opportunity(id: id, title: id, organization: "", area: "", location: "", summary: "", sections: []) }
func page(_ ids: [String], _ next: Int?) -> CatalogPage { CatalogPage(items: ids.map(item), nextOffset: next) }
func check(_ condition: Bool, _ message: String) { if !condition { fatalError(message) } }
func waitFor(_ mock: MockCatalog, _ key: String, filters: CatalogFilters = CatalogFilters()) async {
    for _ in 0..<5000 {
        if await mock.has(key, filters: filters) { return }
        try? await Task.sleep(nanoseconds: 1_000_000)
    }
    fatalError("request timed out: \(key)")
}
@main struct CatalogListVIPSmoke {
    @MainActor static func main() async {
        let mock = MockCatalog()
        let presenter = CatalogListPresenter()
        let flow = CatalogListInteractor(api: mock, presenter: presenter, debounceNanoseconds: 0)
        let first = Task { await flow.refresh(query: "  base  ") }
        await waitFor(mock, "base:0")
        await mock.respond("base:0", .success(page(["a"], 20)))
        await first.value
        check(presenter.model.items.map(\.id) == ["a"] && presenter.model.nextOffset == 20, "first page")
        let saved = presenter.model.includingSaved(["a", "b", "b", "c"].map(item), favorites: ["a", "b"])
        check(saved.items.map(\.id) == ["a", "b"] && saved.nextOffset == 20, "include saved search hits once")
        check(presenter.model.items.map(\.id) == ["a"], "the original page remains unchanged")
        let failing = Task { await flow.loadMore(query: "base") }
        await waitFor(mock, "base:20")
        await mock.respond("base:20", .failure(TestFailure.offline))
        await failing.value
        check(presenter.model.items.map(\.id) == ["a"] && presenter.model.nextOffset == 20 && presenter.model.errorMessage != nil, "failure retains pagination")
        let retry = Task { await flow.loadMore(query: "base") }
        await waitFor(mock, "base:20")
        await mock.respond("base:20", .success(page(["a", "b"], nil)))
        await retry.value
        check(presenter.model.items.map(\.id) == ["a", "b"] && presenter.model.nextOffset == nil && presenter.model.errorMessage == nil, "retry and deduplication")
        let old = Task { await flow.refresh(query: "old") }
        await waitFor(mock, "old:0")
        flow.invalidate()
        check(presenter.model.items.isEmpty && presenter.model.loading, "invalidate immediately clears old results")
        let new = Task { await flow.refresh(query: "new") }
        await waitFor(mock, "new:0")
        await mock.respond("new:0", .success(page(["new"], 20)))
        await new.value
        await mock.respond("old:0", .success(page(["old"], nil)))
        await old.value
        check(presenter.model.items.map(\.id) == ["new"], "stale refresh ignored")
        let more = Task { await flow.loadMore(query: "new") }
        await waitFor(mock, "new:20")
        flow.invalidate()
        let latest = Task { await flow.refresh(query: "latest") }
        await waitFor(mock, "latest:0")
        await mock.respond("latest:0", .success(page(["latest"], nil)))
        await latest.value
        await mock.respond("new:20", .success(page(["stale"], nil)))
        await more.value
        check(presenter.model.items.map(\.id) == ["latest"], "stale page ignored")
        let cancelled = Task { await flow.refresh(query: "cancel") }
        await waitFor(mock, "cancel:0")
        cancelled.cancel()
        await mock.respond("cancel:0", .success(page(["ignored"], nil)))
        await cancelled.value
        check(!presenter.model.loading && presenter.model.errorMessage == nil && presenter.model.items.isEmpty, "cancellation clears loading without error")
        let prime = Task { await flow.refresh(query: "pages") }
        await waitFor(mock, "pages:0")
        await mock.respond("pages:0", .success(page(["kept"], 20)))
        await prime.value
        let cancelledMore = Task { await flow.loadMore(query: "pages") }
        await waitFor(mock, "pages:20")
        cancelledMore.cancel()
        await mock.respond("pages:20", .failure(TestFailure.offline))
        await cancelledMore.value
        check(!presenter.model.loading && presenter.model.errorMessage == nil && presenter.model.items.map(\.id) == ["kept"] && presenter.model.nextOffset == 20, "cancelled page retains state")
        let retryMore = Task { await flow.loadMore(query: "pages") }
        await waitFor(mock, "pages:20")
        await mock.respond("pages:20", .success(page(["next"], nil)))
        await retryMore.value
        check(presenter.model.items.map(\.id) == ["kept", "next"], "cancelled page can retry")

        let firstFilter = CatalogFilters(ufs: ["BR"])
        let secondFilter = CatalogFilters(boards: ["A+B"], ufs: ["SP", "RJ"], areas: ["Saúde"], deadlineDays: 0)
        let previous = Task { await flow.refresh(query: "", filters: firstFilter) }
        await waitFor(mock, ":0", filters: firstFilter)
        flow.invalidate()
        let current = Task { await flow.refresh(query: "", filters: secondFilter) }
        await waitFor(mock, ":0", filters: secondFilter)
        await mock.respond(":0", .success(page(["match"], 20)), filters: secondFilter)
        await current.value
        await mock.respond(":0", .success(page(["old"], nil)), filters: firstFilter)
        await previous.value
        check(presenter.model.items.map(\.id) == ["match"], "filter-only change rejects late response")
        let failedPage = Task { await flow.loadMore(query: "", filters: secondFilter) }
        await waitFor(mock, ":20", filters: secondFilter)
        await mock.respond(":20", .failure(TestFailure.offline), filters: secondFilter)
        await failedPage.value
        check(presenter.model.items.map(\.id) == ["match"] && presenter.model.nextOffset == 20, "filtered page retained")
        let next = Task { await flow.loadMore(query: "", filters: secondFilter) }
        await waitFor(mock, ":20", filters: secondFilter)
        await mock.respond(":20", .success(page(["match", "next"], 40)), filters: secondFilter)
        await next.value
        check(presenter.model.items.map(\.id) == ["match", "next"], "retry preserves all filters and pagination")
        let latePage = Task { await flow.loadMore(query: "", filters: secondFilter) }
        await waitFor(mock, ":40", filters: secondFilter)
        flow.invalidate()
        let reset = Task { await flow.refresh(query: "") }
        await waitFor(mock, ":0")
        await mock.respond(":0", .success(page(["unfiltered"], nil)))
        await reset.value
        await mock.respond(":40", .success(page(["old"], nil)), filters: secondFilter)
        await latePage.value
        check(presenter.model.items.map(\.id) == ["unfiltered"], "clearing filters ignores old pagination")
        await savedPages()
        print("CatalogListVIP smoke OK")
    }

    @MainActor static func savedPages() async {
        let api = SavedPages()
        let flow = SavedCatalogInteractor()
        let ids = Set((0..<102).map { String(format: "id-%03d", $0) })
        let request = SavedCatalogRequest(ids: ids, revision: UUID())
        await flow.refresh(request, api: api)
        let saved = flow.presentation(for: request)
        check(saved.items.count == 101 && saved.unavailableCount == 1, "off-page saved IDs and unavailable publication")
        check(saved.items.last?.id == "id-101" && !saved.loading && saved.nextOffset == nil, "saved batches complete")
        let batches = await api.requests
        check(batches.map(\.count) == [100, 100, 2], "follow nextOffset within each batch")
        await flow.refresh(request, api: api)
        let loaded = await api.requests
        check(loaded == batches, "cached results include absent IDs")
        let added = SavedCatalogRequest(ids: ids.union(["opened"]), revision: request.revision)
        let immediate = flow.presentation(for: added, fallback: [item("opened"), item("id-000"), item("unrelated")])
        check(immediate.items.count == 102 && immediate.items.last?.id == "opened", "opened detail visible before network completion")
        await flow.refresh(added, api: api)
        let updated = await api.requests
        check(updated.count == 4 && updated.last == ["opened"], "fetch only newly saved IDs")
        let filtered = SavedCatalogRequest(ids: ids, revision: UUID(), query: "match", filters: .init(ufs: ["SP"], deadlineDays: 0))
        await flow.refresh(filtered, api: api)
        check(flow.model.items.map(\.id) == ["id-101"] && flow.model.unavailableCount == 0, "filtered-out IDs are not unavailable")
        for query in ["offline", "wrong"] {
            await flow.refresh(SavedCatalogRequest(ids: ids, revision: UUID(), query: query), api: api)
            check(flow.model.errorMessage != nil && flow.model.unavailableCount == 0, "failed request is not a missing publication")
        }
        await api.publish()
        await flow.refresh(SavedCatalogRequest(ids: ids, revision: UUID()), api: api)
        check(flow.model.items.count == 102 && flow.model.unavailableCount == 0, "republished item recovered")
        let empty = SavedCatalogRequest(ids: [], revision: UUID())
        await flow.refresh(empty, api: api)
        check(flow.model.items.isEmpty && !flow.model.loading, "no fallback to general catalog for empty favorites")
    }
}
