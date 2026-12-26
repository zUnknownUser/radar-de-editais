import Foundation
import Combine

protocol CatalogInterestSearching: Sendable {
    func startSearch(term: String) async throws -> CatalogSearchJob
    func searchStatus(id: UUID) async throws -> CatalogSearchJob
}
extension CatalogAPI: CatalogInterestSearching {}

struct CatalogInterestRequest: Equatable {
    let id = UUID()
    let term: String
    let resumeID: UUID?
}

struct DocumentPageRequest: Equatable {
    let id = UUID()
    let jobID: UUID
    let offset: Int
}

struct DocumentListModel {
    var items: [UnreviewedDocument] = []
    var nextOffset: Int?
    var loading = false
    var error: String?
    var empty = false

    var visible: Bool { !items.isEmpty || loading || error != nil }
}

struct CatalogInterestStatus {
    let message: String
    var busy = false
    var retry: String? = nil
    var expired = false
    var waiting = false
    var needsReconciliation: Bool { expired || waiting }

    static func present(_ job: CatalogSearchJob) -> Self {
        let counts = "\(job.sourcesChecked) de \(job.sourcesTotal) fontes"
        let cache = switch job.sourcesCached {
        case 0: ""
        case 1: " Uma fonte usou dados de uma consulta anterior."
        default: " \(job.sourcesCached) fontes usaram dados de consultas anteriores."
        }
        switch job.state {
        case .queued:
            return Self(message: "Busca na fila. Você pode continuar usando o app.", busy: true)
        case .running:
            return Self(message: "Verificando as fontes cadastradas… \(counts).", busy: true)
        case .complete:
            return Self(message: "Busca concluída em \(counts) cadastradas.\(cache) A cobertura é limitada.")
        case .partial:
            return Self(message: "Busca parcial. \(counts) verificadas.\(cache) Outros editais podem estar fora do catálogo.",
                        retry: "Tentar novamente")
        case .failed:
            return Self(message: "Não foi possível concluir a consulta às fontes. Os resultados são do catálogo.",
                        retry: "Tentar novamente")
        }
    }
}

// The server owns the job. This observer lives with the authenticated catalog,
// independent of its current tab and of the list's filter/pagination requests.
@MainActor final class CatalogInterestInteractor: ObservableObject {
    @Published private(set) var request: CatalogInterestRequest?
    @Published private(set) var status: CatalogInterestStatus?
    @Published private(set) var expiration: Date?
    @Published private(set) var documentRequest: DocumentPageRequest?
    @Published private(set) var documents = DocumentListModel()
    private var completedJob: UUID?
    private var pausedJob: (term: String, id: UUID)?

    func reset() {
        request = nil
        status = nil
        expiration = nil
        completedJob = nil
        pausedJob = nil
        documentRequest = nil
        documents = DocumentListModel()
    }

    func restore(_ latest: LatestInterest, reconciling: Bool = false) {
        guard let term = latest.interest else { return }
        if latest.job == nil, status?.expired == true { return }
        // Preserve pages and scroll position when the server still points to this job.
        if let job = latest.job, job.id == completedJob, job.expiration == expiration { return }
        reset()
        guard let job = latest.job else { expire(); return }
        expiration = job.expiration
        guard !expireIfNeeded() else { return }
        if reconciling && (job.state == .queued || job.state == .running) {
            waitForWorker(term: term, id: job.id)
            return
        }
        status = CatalogInterestStatus(message: "Retomando a busca…", busy: true)
        // Revalidate with the current user's token. No documents are cached on device.
        request = CatalogInterestRequest(term: term, resumeID: job.id)
    }

    private func waitForWorker(term: String, id: UUID) {
        pausedJob = (term, id)
        status = CatalogInterestStatus(message: "Aguardando a conclusão. O Radar voltará a consultar o andamento.",
                                       retry: "Ver andamento", waiting: true)
        request = nil
    }

    private func expire() {
        reset()
        status = CatalogInterestStatus(message: "Este resultado expirou. A atualização automática depende do serviço de busca.",
                                       retry: "Buscar novamente", expired: true)
    }

    @discardableResult func expireIfNeeded(now: Date = Date()) -> Bool {
        if let expiration, expiration <= now { expire() }
        return status?.expired == true
    }

    func waitForExpiration(_ deadline: Date) async {
        while !Task.isCancelled, expiration == deadline, !expireIfNeeded() {
            do { try await Task.sleep(for: .seconds(min(86400, max(0, deadline.timeIntervalSinceNow)))) }
            catch { return }
        }
    }

    func submit(_ term: String) {
        guard request?.term != term else { return }
        let resumeID = pausedJob?.term == term ? pausedJob?.id : nil
        let previousDeadline = expiration
        reset()
        guard CatalogSearchJob.validTerm(term) else {
            status = CatalogInterestStatus(message: "Digite de 2 a 100 caracteres, incluindo uma letra ou um número.")
            return
        }
        if resumeID != nil { expiration = previousDeadline }
        status = CatalogInterestStatus(message: "Iniciando busca nas fontes cadastradas…", busy: true)
        request = CatalogInterestRequest(term: term, resumeID: resumeID)
    }

    func observe(_ current: CatalogInterestRequest, api: any CatalogInterestSearching,
                 canPoll: () -> Bool = { true }) async -> Bool {
        guard current == request, !Task.isCancelled else { return false }
        let clock = ContinuousClock()
        let deadline = clock.now.advanced(by: .seconds(60))
        var knownJob = current.resumeID
        do {
            var job: CatalogSearchJob
            if let id = current.resumeID {
                job = try await api.searchStatus(id: id)
            } else {
                job = try await api.startSearch(term: current.term)
            }
            while current == request && !Task.isCancelled {
                knownJob = job.id
                expiration = job.expiration ?? expiration
                guard !expireIfNeeded() else { return false }
                let display = CatalogInterestStatus.present(job)
                status = display
                if !display.busy {
                    request = nil
                    guard job.state == .complete || job.state == .partial else { return false }
                    completedJob = job.id
                    documents.nextOffset = 0
                    requestDocuments()
                    return true
                }
                guard canPoll(), clock.now.advanced(by: .seconds(3)) < deadline else {
                    waitForWorker(term: current.term, id: job.id)
                    return false
                }
                try await Task.sleep(for: .seconds(3))
                guard current == request, !Task.isCancelled else { return false }
                guard canPoll() else {
                    waitForWorker(term: current.term, id: job.id)
                    return false
                }
                job = try await api.searchStatus(id: job.id)
            }
        } catch {
            guard current == request, !Task.isCancelled else { return false }
            request = nil
            switch error as? CatalogFailure {
            case .notFound where knownJob != nil:
                expire()
            case .unauthorized:
                status = CatalogInterestStatus(message: "Entre novamente para consultar as fontes.")
            case .rateLimited:
                status = CatalogInterestStatus(message: "Limite de buscas atingido. Tente novamente mais tarde.",
                                               retry: "Tentar novamente")
            default:
                if let knownJob { waitForWorker(term: current.term, id: knownJob) }
                else {
                    status = CatalogInterestStatus(message: "Busca em segundo plano indisponível. A lista consulta apenas o catálogo.",
                                                   retry: "Tentar novamente")
                }
            }
        }
        return false
    }

    func requestDocuments() {
        guard !expireIfNeeded(), let jobID = completedJob, let offset = documents.nextOffset,
              documentRequest == nil else { return }
        documents.error = nil
        documents.loading = true
        documentRequest = DocumentPageRequest(jobID: jobID, offset: offset)
    }

    func loadDocuments(_ current: DocumentPageRequest, api: CatalogAPI) async {
        guard current == documentRequest, !Task.isCancelled else { return }
        do {
            let page = try await api.documents(jobID: current.jobID, offset: current.offset)
            guard current == documentRequest, !Task.isCancelled, !expireIfNeeded() else { return }
            var seen = Set(documents.items.map(\.id))
            documents.items += page.items.filter { seen.insert($0.id).inserted }
            documents.nextOffset = page.nextOffset
            documents.empty = documents.items.isEmpty
        } catch {
            guard current == documentRequest, !Task.isCancelled else { return }
            if (error as? CatalogFailure) == .notFound { expire(); return }
            documents.error = (error as? CatalogFailure) == .unauthorized
                ? "Entre novamente para consultar os documentos."
                : "Não foi possível carregar os documentos não revisados. O catálogo continua disponível."
        }
        documents.loading = false
        documentRequest = nil
    }
}
