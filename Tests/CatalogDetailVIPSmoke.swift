import Foundation
actor MockDetail: CatalogDetailFetching {
    private var pending: [String: CheckedContinuation<Opportunity, Error>] = [:]
    func detail(id: String) async throws -> Opportunity {
        try await withCheckedThrowingContinuation { pending[id] = $0 }
    }
    func has(_ id: String) -> Bool { pending[id] != nil }
    func respond(_ id: String, _ result: Result<Opportunity, Error>) {
        guard let continuation = pending.removeValue(forKey: id) else { fatalError("missing request") }
        continuation.resume(with: result)
    }
}
enum DetailFailure: Error { case offline }
func item(_ id: String) -> Opportunity { Opportunity(id: id, title: id, organization: "", area: "", location: "", summary: "", sections: []) }
func check(_ condition: Bool, _ message: String) { if !condition { fatalError(message) } }
func waitFor(_ mock: MockDetail, _ id: String) async {
    for _ in 0..<5000 {
        if await mock.has(id) { return }
        try? await Task.sleep(nanoseconds: 1_000_000)
    }
    fatalError("request timed out")
}
@main struct CatalogDetailVIPSmoke {
    @MainActor static func main() async {
        let mock = MockDetail()
        let presenter = CatalogDetailPresenter()
        let flow = CatalogDetailInteractor(api: mock, presenter: presenter)
        let first = Task { await flow.load(id: "first") }
        await waitFor(mock, "first")
        await mock.respond("first", .success(item("first")))
        await first.value
        if case .loaded(let value) = presenter.model { check(value.id == "first", "loaded item") } else { fatalError("expected item") }
        let fail = Task { await flow.load(id: "fail") }
        await waitFor(mock, "fail")
        await mock.respond("fail", .failure(DetailFailure.offline))
        await fail.value
        if case .failed = presenter.model {} else { fatalError("expected failure") }
        let retry = Task { await flow.load(id: "retry") }
        await waitFor(mock, "retry")
        await mock.respond("retry", .success(item("retry")))
        await retry.value
        if case .loaded(let value) = presenter.model { check(value.id == "retry", "retry") } else { fatalError("expected retry") }
        let old = Task { await flow.load(id: "old") }
        await waitFor(mock, "old")
        let new = Task { await flow.load(id: "new") }
        await waitFor(mock, "new")
        await mock.respond("new", .success(item("new")))
        await new.value
        await mock.respond("old", .success(item("old")))
        await old.value
        if case .loaded(let value) = presenter.model { check(value.id == "new", "stale result") } else { fatalError("expected new") }
        let cancelled = Task { await flow.load(id: "cancel") }
        await waitFor(mock, "cancel")
        cancelled.cancel()
        await mock.respond("cancel", .failure(DetailFailure.offline))
        await cancelled.value
        if case .loading = presenter.model {} else { fatalError("cancel must not show failure") }
        print("CatalogDetailVIP smoke OK")
    }
}
