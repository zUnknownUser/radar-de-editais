import Foundation
private enum CatalogFailure: Error { case invalid, response }
private struct SourceDTO: Decodable { let url: String; let sha256: String; let page: Int }
private struct TopicDTO: Decodable { let id: String; let title: String; let page_start: Int; let page_end: Int }
private struct SectionDTO: Decodable { let id: String; let title: String; let topics: [TopicDTO] }
private struct ItemDTO: Decodable { let id: String; let title: String; let organization: String; let area: String; let source: SourceDTO; let sections: [SectionDTO]? }
private struct PageDTO: Decodable { let items: [ItemDTO]; let nextOffset: Int? }
struct CatalogPage { let items: [Opportunity]; let nextOffset: Int? }
private final class NoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
struct CatalogAPI {
    private let base: URL
    init?(raw: String) {
        guard let c = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)), let host = c.host, !host.isEmpty, c.user == nil, c.password == nil, c.query == nil, c.fragment == nil, c.path.isEmpty || c.path == "/" else { return nil }
        var allowed = c.scheme == "https"
        #if DEBUG
        allowed = allowed || (c.scheme == "http" && (host == "127.0.0.1" || host == "localhost"))
        #endif
        guard allowed, let url = c.url else { return nil }
        base = url
    }
    private func fetch<T: Decodable>(_ path: String, query: [URLQueryItem] = []) async throws -> T {
        guard var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false) else { throw CatalogFailure.invalid }
        c.queryItems = query.isEmpty ? nil : query
        guard let url = c.url else { throw CatalogFailure.invalid }
        var request = URLRequest(url: url, timeoutInterval: 15)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let (bytes, response) = try await URLSession.shared.bytes(for: request, delegate: NoRedirect())
        guard let http = response as? HTTPURLResponse, http.statusCode == 200, response.expectedContentLength <= 2_097_152 else { throw CatalogFailure.response }
        var data = Data()
        for try await byte in bytes { guard data.count < 2_097_152 else { throw CatalogFailure.response }; data.append(byte) }
        return try JSONDecoder().decode(T.self, from: data)
    }
    func list(query: String, offset: Int = 0) async throws -> CatalogPage {
        guard query.count <= 100, offset >= 0, offset <= 1_000_000 else { throw CatalogFailure.invalid }
        let dto: PageDTO = try await fetch("v1/opportunities", query: [URLQueryItem(name: "q", value: query), URLQueryItem(name: "limit", value: "20"), URLQueryItem(name: "offset", value: String(offset))])
        guard dto.items.count <= 20, dto.nextOffset == nil || dto.nextOffset! > offset else { throw CatalogFailure.invalid }
        return CatalogPage(items: try dto.items.map { try map($0, details: false) }, nextOffset: dto.nextOffset)
    }
    func detail(id: String) async throws -> Opportunity {
        guard let uuid = UUID(uuidString: id) else { throw CatalogFailure.invalid }
        let dto: ItemDTO = try await fetch("v1/opportunities/" + uuid.uuidString.lowercased())
        guard dto.id.lowercased() == uuid.uuidString.lowercased() else { throw CatalogFailure.invalid }
        return try map(dto, details: true)
    }
    private func map(_ item: ItemDTO, details: Bool) throws -> Opportunity {
        guard UUID(uuidString: item.id) != nil, let u = URLComponents(string: item.source.url), u.scheme == "https", u.host != nil, u.user == nil, u.password == nil, item.source.page > 0, item.source.sha256.range(of: "^[0-9a-f]{64}$", options: .regularExpression) != nil else { throw CatalogFailure.invalid }
        guard !details || item.sections != nil else { throw CatalogFailure.invalid }
        let sections = try (item.sections ?? []).map { section -> StudySection in
            guard UUID(uuidString: section.id) != nil else { throw CatalogFailure.invalid }
            let topics = try section.topics.map { topic -> StudyTopic in
                guard UUID(uuidString: topic.id) != nil, topic.page_start > 0, topic.page_end >= topic.page_start else { throw CatalogFailure.invalid }
                return StudyTopic(id: topic.id.lowercased(), title: topic.title, pageStart: topic.page_start, pageEnd: topic.page_end)
            }
            return StudySection(id: section.id.lowercased(), title: section.title, topics: topics)
        }
        return Opportunity(id: item.id.lowercased(), title: item.title, organization: item.organization, area: item.area, location: "", summary: "", sections: sections, sourceURL: item.source.url, sourcePage: item.source.page, sourceSHA: item.source.sha256, loaded: details)
    }
}
