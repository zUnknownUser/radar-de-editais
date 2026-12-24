import Foundation

enum SyncHTTPError: Error { case invalid, status(Int), response }
struct SyncPage: Sendable { let items: [SyncServerValue]; let nextOffset: Int? }
struct SyncPutResult: Sendable { let value: SyncServerValue; let conflict: Bool }
protocol SyncRemote: Sendable {
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult
}
private struct SyncPageDTO: Decodable { let items: [SyncServerValue]; let nextOffset: Int? }
private struct SyncConflictDTO: Decodable { let current: SyncServerValue }
private struct SyncBody: Encodable { let value: Bool; let expectedVersion: Int }
private final class SyncNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
struct SyncAPI: SyncRemote {
    let base: URL
    init?(raw: String) {
        guard let c = URLComponents(string: raw.trimmingCharacters(in: .whitespacesAndNewlines)), let host = c.host, !host.isEmpty, c.user == nil, c.password == nil, c.query == nil, c.fragment == nil, c.path.isEmpty || c.path == "/" else { return nil }
        var allowed = c.scheme == "https"
        #if DEBUG
        allowed = allowed || (c.scheme == "http" && (host == "127.0.0.1" || host == "localhost"))
        #endif
        guard allowed, let url = c.url else { return nil }
        base = url
    }
    private func request(path: String, query: [URLQueryItem] = [], token: String, body: Data? = nil) async throws -> (Int, Data) {
        guard !token.isEmpty, token.utf8.count <= 16384, !token.contains("\r"), !token.contains("\n"), var c = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false) else { throw SyncHTTPError.invalid }
        c.queryItems = query.isEmpty ? nil : query
        guard let url = c.url else { throw SyncHTTPError.invalid }
        var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        if let body { req.httpMethod = "PUT"; req.httpBody = body; req.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        let (bytes, response) = try await URLSession.shared.bytes(for: req, delegate: SyncNoRedirect())
        guard let http = response as? HTTPURLResponse else { throw SyncHTTPError.response }
        guard http.statusCode == 200 || http.statusCode == 409 else { throw SyncHTTPError.status(http.statusCode) }
        guard http.expectedContentLength <= 1_048_576 else { throw SyncHTTPError.response }
        var data = Data()
        for try await byte in bytes { guard data.count < 1_048_576 else { throw SyncHTTPError.response }; data.append(byte) }
        return (http.statusCode, data)
    }
    private func valid(_ item: SyncServerValue) -> Bool {
        UUID(uuidString: item.id)?.uuidString.lowercased() == item.id && item.version > 0 && item.version <= Int32.max
    }
    func page(_ kind: SyncKind, offset: Int, token: String) async throws -> SyncPage {
        guard (0...1_000_000).contains(offset) else { throw SyncHTTPError.invalid }
        let (status, data) = try await request(path: "v1/me/\(kind.rawValue)", query: [.init(name: "limit", value: "100"), .init(name: "offset", value: String(offset))], token: token)
        guard status == 200 else { throw SyncHTTPError.response }
        let dto = try JSONDecoder().decode(SyncPageDTO.self, from: data)
        guard dto.items.count <= 100, dto.items.allSatisfy(valid), Set(dto.items.map(\.id)).count == dto.items.count, dto.nextOffset == nil || (dto.nextOffset! > offset && dto.nextOffset! <= 1_000_000) else { throw SyncHTTPError.response }
        return SyncPage(items: dto.items, nextOffset: dto.nextOffset)
    }
    func put(_ kind: SyncKind, sent: SyncEntry, token: String) async throws -> SyncPutResult {
        guard UUID(uuidString: sent.id)?.uuidString.lowercased() == sent.id, sent.dirty, sent.version >= 0, sent.version < Int32.max else { throw SyncHTTPError.invalid }
        let body = try JSONEncoder().encode(SyncBody(value: sent.value, expectedVersion: sent.version))
        let (status, data) = try await request(path: "v1/me/\(kind.rawValue)/\(sent.id)", token: token, body: body)
        let remote = status == 409 ? try JSONDecoder().decode(SyncConflictDTO.self, from: data).current : try JSONDecoder().decode(SyncServerValue.self, from: data)
        guard valid(remote), remote.id == sent.id, remote.version > sent.version else { throw SyncHTTPError.response }
        if status == 200 { guard remote.value == sent.value, remote.version == sent.version + 1 else { throw SyncHTTPError.response } }
        return SyncPutResult(value: remote, conflict: status == 409)
    }
}
