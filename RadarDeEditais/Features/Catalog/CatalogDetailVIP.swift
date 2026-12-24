import Combine
import Foundation

protocol CatalogDetailFetching: Sendable {
    func detail(id: String) async throws -> Opportunity
}
extension CatalogAPI: CatalogDetailFetching {}

enum CatalogDetailResponse {
    case started
    case loaded(Opportunity)
    case failed
}

enum CatalogDetailViewModel {
    case loading
    case loaded(Opportunity)
    case failed
}

@MainActor final class CatalogDetailPresenter: ObservableObject {
    @Published private(set) var model: CatalogDetailViewModel = .loading
    func present(_ response: CatalogDetailResponse) {
        switch response {
        case .started: model = .loading
        case .loaded(let item): model = .loaded(item)
        case .failed: model = .failed
        }
    }
}

@MainActor final class CatalogDetailInteractor: ObservableObject {
    private let api: any CatalogDetailFetching
    private let presenter: CatalogDetailPresenter
    private var generation = 0
    init(api: any CatalogDetailFetching, presenter: CatalogDetailPresenter) {
        self.api = api
        self.presenter = presenter
    }
    func load(id: String) async {
        generation += 1
        let current = generation
        presenter.present(.started)
        do {
            let item = try await api.detail(id: id)
            guard current == generation, !Task.isCancelled else { return }
            presenter.present(.loaded(item))
        } catch {
            guard current == generation, !Task.isCancelled else { return }
            presenter.present(.failed)
        }
    }
}
