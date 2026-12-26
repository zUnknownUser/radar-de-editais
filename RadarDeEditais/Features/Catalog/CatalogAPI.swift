import Foundation
enum CatalogFailure: Error, Equatable { case invalid, response, unauthorized, rateLimited, notFound }
struct CatalogSource: Decodable, Sendable {
    let url: String
    let sha256: String
    let page: Int

    var valid: Bool {
        guard let link = URLComponents(string: url), link.scheme == "https", link.host?.isEmpty == false,
              link.user == nil, link.password == nil, (1...2000).contains(page)
        else { return false }
        return sha256.utf8.count == 64 && sha256.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil
    }
}
private struct TopicDTO: Decodable { let id: String; let title: String; let page_start: Int; let page_end: Int }
private struct SectionDTO: Decodable { let id: String; let title: String; let topics: [TopicDTO] }
private struct ItemDTO: Decodable {
    let id: String
    let title: String
    let organization: String
    let area: String
    let source: CatalogSource
    let sections: [SectionDTO]?
    let board: String?
    let uf: String?
    let registrationStart: String?
    let registrationEnd: String?
    let registrationStatus: String?
    let summary: CitedSummary?
}
private struct PageDTO: Decodable { let items: [ItemDTO]; let nextOffset: Int? }
private struct CountDTO: Decodable { let count: Int }
struct CatalogPage: Sendable { let items: [Opportunity]; let nextOffset: Int? }

struct UnreviewedDocument: Identifiable, Decodable, Sendable {
    struct Evidence: Decodable, Sendable {
        let label: String
        let value: String
        let page: Int
    }
    let id: String
    let reviewStatus: String
    let title: String
    let organization: String
    let notice: String
    let source: CatalogSource
    let evidence: [Evidence]
    let laterPublication: Bool
    let observedAt: String?
    let publishedOn: String?
    private let originUrl: String?

    private static let approvedHosts: Set<String> = [
        "www.gov.br", "concursos.ufopa.edu.br", "progep.ufc.br", "www.ufsm.br", "jaguariaiva.pr.gov.br"
    ]

    private static func officialURL(_ raw: String) -> URL? {
        guard raw.utf8.count <= 2048, !raw.contains("%"),
              let url = URL(string: raw, encodingInvalidCharacters: false),
              let host = url.host, approvedHosts.contains(host),
              url.port == nil || url.port == 443, url.query == nil, url.fragment == nil,
              url.user == nil, url.password == nil, url.scheme == "https", url.path.hasPrefix("/"),
              raw.hasPrefix("https://\(host)/") || raw.hasPrefix("https://\(host):443/") else { return nil }
        return url
    }

    var pdfURL: URL? { source.valid ? Self.officialURL(source.url) : nil }

    var originURL: URL? {
        guard let originUrl, let origin = Self.officialURL(originUrl),
              let pdfURL, origin.host == pdfURL.host, origin != pdfURL else { return nil }
        return origin
    }

    var observationDate: Date? {
        // Formatting a parsed Date can round a millisecond down. Validate the
        // wire shape and civil date separately instead of comparing the round trip.
        guard let observedAt, observedAt.utf8.count == 24,
              observedAt.range(of: #"^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$"#,
                               options: .regularExpression) != nil,
              validCivilDate(String(observedAt.prefix(10))) else { return nil }
        return try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(observedAt)
    }

    var valid: Bool {
        guard reviewStatus == "unreviewed", id == source.sha256, !evidence.isEmpty,
              originUrl == nil || originURL != nil, observedAt == nil || observationDate != nil,
              publishedOn.map(validCivilDate) != false,
              pdfURL != nil, !title.isEmpty, !organization.isEmpty, !notice.isEmpty else { return false }
        return evidence.allSatisfy { !$0.label.isEmpty && !$0.value.isEmpty && (1...2000).contains($0.page) }
    }
}

struct UnreviewedPage: Decodable, Sendable {
    let items: [UnreviewedDocument]
    let nextOffset: Int?
}

private func validCivilDate(_ value: String) -> Bool {
    let format = Date.ISO8601FormatStyle().year().month().day()
    guard value.count == 10, !value.hasPrefix("0000"), let day = try? format.parse(value) else { return false }
    return format.format(day) == value
}

struct LatestInterest: Decodable, Sendable {
    let interest: String?
    let job: CatalogSearchJob?
}

struct CatalogSearchJob: Decodable, Sendable {
    enum State: String, Decodable, Sendable { case queued, running, complete, partial, failed }
    let id: UUID
    let state: State
    let sourcesChecked: Int
    let sourcesTotal: Int
    let sourcesCached: Int
    let expiresAt: String?

    var expiration: Date? {
        guard let expiresAt else { return nil }
        return try? Date.ISO8601FormatStyle(includingFractionalSeconds: true).parse(expiresAt)
    }

    static func validTerm(_ term: String) -> Bool {
        (2...100).contains(term.unicodeScalars.count) &&
            term.rangeOfCharacter(from: .alphanumerics) != nil &&
            term.rangeOfCharacter(from: .controlCharacters) == nil
    }

    func checked(id expected: UUID? = nil) throws -> Self {
        guard expected == nil || expected == id, sourcesChecked >= 0, sourcesChecked <= sourcesTotal,
              sourcesCached >= 0, sourcesCached <= sourcesChecked, expiresAt == nil || expiration != nil
        else { throw CatalogFailure.response }
        return self
    }
}

private extension CitedSummary {
    var valid: Bool {
        func validFact(_ fact: Fact?, limit: Int) -> Bool {
            guard let fact else { return true }
            return (1...2000).contains(fact.page) && fact.value.utf16.count <= limit &&
                !fact.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty &&
                fact.value.rangeOfCharacter(from: .controlCharacters) == nil
        }
        guard validFact(role, limit: 200), validFact(salary, limit: 500), validFact(examDate, limit: 10)
        else { return false }
        guard let date = examDate?.value else { return role != nil || salary != nil }
        return validCivilDate(date)
    }
}

private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
struct CatalogAPI: Sendable {
    private let base: URL
    private let token: @Sendable (Bool) async throws -> String
    private let onUnauthorized: @MainActor @Sendable () -> Void

    init?(raw: String, token: @escaping @Sendable (Bool) async throws -> String,
          onUnauthorized: @escaping @MainActor @Sendable () -> Void = {}) {
        guard let c = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)), let host = c.host, !host.isEmpty, c.user == nil, c.password == nil, c.query == nil, c.fragment == nil, c.path.isEmpty || c.path == "/" else { return nil }
        var allowed = c.scheme == "https"
        #if DEBUG
        allowed = allowed || (c.scheme == "http" && (host == "127.0.0.1" || host == "localhost"))
        #endif
        guard allowed, let url = c.url else { return nil }
        base = url
        self.token = token
        self.onUnauthorized = onUnauthorized
    }
    // A nil offset is the count endpoint. Both paths must use exactly the same search criteria.
    static func encodedQuery(query: String, filters: CatalogFilters, offset: Int? = nil, ids: [String] = []) throws -> String {
        let term = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard term.unicodeScalars.count <= 100, !term.contains("\0"), filters.isValid,
              ids.isEmpty || offset != nil, ids.count <= 100, Set(ids).count == ids.count,
              ids.allSatisfy({ UUID(uuidString: $0)?.uuidString.lowercased() == $0 }) else { throw CatalogFailure.invalid }
        var items = [URLQueryItem(name: "q", value: term)]
        if let offset {
            guard (0...1_000_000).contains(offset) else { throw CatalogFailure.invalid }
            items.append(URLQueryItem(name: "limit", value: ids.isEmpty ? "20" : "100"))
            items.append(URLQueryItem(name: "offset", value: String(offset)))
            items += ids.map { URLQueryItem(name: "id", value: $0) }
        }
        for (key, values) in [("board", filters.boards), ("uf", filters.ufs), ("area", filters.areas)] {
            items += values.sorted().map { URLQueryItem(name: key, value: $0) }
        }
        if let status = filters.registrationStatus {
            items.append(URLQueryItem(name: "registrationStatus", value: status))
        }
        if let days = filters.deadlineDays {
            items.append(URLQueryItem(name: "deadlineDays", value: String(days)))
        }
        var components = URLComponents()
        components.queryItems = items
        guard let encoded = components.percentEncodedQuery else { throw CatalogFailure.invalid }
        // URLComponents leaves '+' literal, but form-style parsers decode it as a space.
        return encoded.replacingOccurrences(of: "+", with: "%2B")
    }

    private func fetch<T: Decodable>(_ path: String, encodedQuery: String? = nil, body: Data? = nil) async throws -> T {
        guard var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false) else { throw CatalogFailure.invalid }
        c.percentEncodedQuery = encodedQuery
        guard let url = c.url else { throw CatalogFailure.invalid }
        let data = try await authorized { try await request(url, body: body, forceRefresh: $0) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    func authorized(_ attempt: @Sendable (Bool) async throws -> Data?) async throws -> Data {
        do {
            if let data = try await attempt(false) { return data }
            try Task.checkCancellation()
            if let data = try await attempt(true) { return data }
            throw CatalogFailure.unauthorized
        } catch CatalogFailure.unauthorized {
            try Task.checkCancellation()
            await MainActor.run { onUnauthorized() }
            throw CatalogFailure.unauthorized
        }
    }

    // Refresh only once on a 401. Never reuse another session's response.
    private func request(_ url: URL, body: Data?, forceRefresh: Bool) async throws -> Data? {
        try Task.checkCancellation()
        let bearer = try await token(forceRefresh)
        try Task.checkCancellation()
        guard !bearer.isEmpty, bearer.utf8.count <= 16384, !bearer.contains("\r"), !bearer.contains("\n") else {
            throw CatalogFailure.invalid
        }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        request.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (bytes, response) = try await URLSession.shared.bytes(for: request, delegate: NoRedirect())
        guard let http = response as? HTTPURLResponse else { throw CatalogFailure.response }
        if http.statusCode == 401 { return nil }
        if http.statusCode == 404 { throw CatalogFailure.notFound }
        if http.statusCode == 429 { throw CatalogFailure.rateLimited }
        guard http.statusCode == 200, response.expectedContentLength <= 2_097_152 else { throw CatalogFailure.response }
        var data = Data()
        for try await byte in bytes { guard data.count < 2_097_152 else { throw CatalogFailure.response }; data.append(byte) }
        return data
    }

    func latestInterest() async throws -> LatestInterest {
        let latest: LatestInterest = try await fetch("v1/searches/latest")
        if let term = latest.interest {
            guard CatalogSearchJob.validTerm(term), term == term.trimmingCharacters(in: .whitespacesAndNewlines)
            else { throw CatalogFailure.response }
            _ = try latest.job?.checked()
        } else if latest.job != nil { throw CatalogFailure.response }
        return latest
    }

    func startSearch(term: String) async throws -> CatalogSearchJob {
        guard CatalogSearchJob.validTerm(term) else { throw CatalogFailure.invalid }
        let job: CatalogSearchJob = try await fetch("v1/searches", body: JSONEncoder().encode(["q": term]))
        return try job.checked()
    }

    func searchStatus(id: UUID) async throws -> CatalogSearchJob {
        let job: CatalogSearchJob = try await fetch("v1/searches/" + id.uuidString.lowercased())
        return try job.checked(id: id)
    }

    func documents(jobID: UUID, offset: Int) async throws -> UnreviewedPage {
        guard (0...1_000_000).contains(offset) else { throw CatalogFailure.invalid }
        let page: UnreviewedPage = try await fetch("v1/searches/" + jobID.uuidString.lowercased() + "/documents",
                                                   encodedQuery: "limit=20&offset=\(offset)")
        guard page.items.count <= 20, page.items.allSatisfy(\.valid),
              Set(page.items.map(\.id)).count == page.items.count else { throw CatalogFailure.response }
        if let next = page.nextOffset {
            guard !page.items.isEmpty, next == offset + page.items.count, next <= 1_000_000
            else { throw CatalogFailure.response }
        }
        return page
    }

    func filterOptions() async throws -> CatalogFilterOptions {
        try await fetch("v1/opportunities/filters")
    }

    func count(query: String, filters: CatalogFilters) async throws -> Int {
        let search = try Self.encodedQuery(query: query, filters: filters)
        let dto: CountDTO = try await fetch("v1/opportunities/count", encodedQuery: search)
        guard dto.count >= 0 else { throw CatalogFailure.response }
        return dto.count
    }

    func list(query: String, offset: Int = 0, filters: CatalogFilters = CatalogFilters()) async throws -> CatalogPage {
        try await page(query: query, offset: offset, filters: filters, ids: [])
    }
    func savedPage(query: String, offset: Int, filters: CatalogFilters, ids: [String]) async throws -> CatalogPage {
        guard !ids.isEmpty else { throw CatalogFailure.invalid }
        return try await page(query: query, offset: offset, filters: filters, ids: ids)
    }
    private func page(query: String, offset: Int, filters: CatalogFilters, ids: [String]) async throws -> CatalogPage {
        var search = try Self.encodedQuery(query: query, filters: filters, offset: offset, ids: ids)
        if ids.isEmpty && !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            search += "&order=upcoming"
        }
        let dto: PageDTO = try await fetch("v1/opportunities", encodedQuery: search)
        guard dto.items.count <= (ids.isEmpty ? 20 : ids.count),
              dto.nextOffset == nil || (dto.nextOffset! > offset && dto.nextOffset! <= 1_000_000),
              Set(dto.items.map { $0.id.lowercased() }).count == dto.items.count else { throw CatalogFailure.invalid }
        return CatalogPage(items: try dto.items.map { try map($0, details: false) }, nextOffset: dto.nextOffset)
    }
    func detail(id: String) async throws -> Opportunity {
        guard let uuid = UUID(uuidString: id) else { throw CatalogFailure.invalid }
        let dto: ItemDTO = try await fetch("v1/opportunities/" + uuid.uuidString.lowercased())
        guard dto.id.lowercased() == uuid.uuidString.lowercased() else { throw CatalogFailure.invalid }
        return try map(dto, details: true)
    }
    private func map(_ item: ItemDTO, details: Bool) throws -> Opportunity {
        guard UUID(uuidString: item.id) != nil, item.source.valid else { throw CatalogFailure.invalid }
        guard !details || item.sections != nil else { throw CatalogFailure.invalid }
        guard item.summary?.valid != false else { throw CatalogFailure.invalid }
        let sections = try (item.sections ?? []).map { section -> StudySection in
            guard UUID(uuidString: section.id) != nil else { throw CatalogFailure.invalid }
            let topics = try section.topics.map { topic -> StudyTopic in
                guard UUID(uuidString: topic.id) != nil, topic.page_start > 0, topic.page_end >= topic.page_start else { throw CatalogFailure.invalid }
                return StudyTopic(id: topic.id.lowercased(), title: topic.title, pageStart: topic.page_start, pageEnd: topic.page_end)
            }
            return StudySection(id: section.id.lowercased(), title: section.title, topics: topics)
        }
        return Opportunity(
            id: item.id.lowercased(), title: item.title, organization: item.organization, area: item.area,
            location: "", summary: "", sections: sections, sourceURL: item.source.url,
            sourcePage: item.source.page, sourceSHA: item.source.sha256, loaded: details,
            board: item.board, uf: item.uf, registrationStart: item.registrationStart,
            registrationEnd: item.registrationEnd, registrationStatus: item.registrationStatus,
            citedSummary: item.summary
        )
    }
}
