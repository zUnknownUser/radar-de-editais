import Foundation
@main struct SyncAPISmoke {
    static func main() async throws {
        precondition(SyncAPI(raw: "http://example.com") == nil)
        precondition(SyncAPI(raw: "https://user@example.com") == nil)
        precondition(SyncAPI(raw: "https://example.com/prefix") == nil)
        let api = SyncAPI(raw: "http://127.0.0.1:3001")!
        let id = CommandLine.arguments[1]
        var request = URLRequest(url: URL(string: "http://127.0.0.1:3001/v1/opportunities/\(id)")!)
        request.setValue("Bearer test-a", forHTTPHeaderField: "Authorization")
        let (data, _) = try await URLSession.shared.data(for: request)
        let object = try JSONSerialization.jsonObject(with: data) as! [String: Any]
        let section = (object["sections"] as! [[String: Any]])[0]
        let topic = ((section["topics"] as! [[String: Any]])[0]["id"] as! String)
        do { _ = try await api.page(.favorites, offset: 0, token: "bad"); fatalError("bad auth accepted") } catch SyncHTTPError.status(401) { }
        let start = try await api.page(.favorites, offset: 0, token: "test-a")
        precondition(start.items.isEmpty)
        let first = try SyncModel.edit(nil, id: id, value: true)
        let saved = try await api.put(.favorites, sent: first, token: "test-a")
        precondition(!saved.conflict && saved.value.value && saved.value.version == 1)
        let other = try await api.page(.favorites, offset: 0, token: "test-b")
        precondition(other.items.isEmpty)
        let stale = try SyncModel.edit(nil, id: id, value: false)
        let collision = try await api.put(.favorites, sent: stale, token: "test-a")
        precondition(collision.conflict && collision.value.version == 1 && collision.value.value)
        let clash = try SyncModel.reply(current: stale, sent: stale, remote: collision.value, conflict: true)
        let resolved = try SyncModel.resolve(clash, useLocal: true)
        let saved2 = try await api.put(.favorites, sent: resolved, token: "test-a")
        precondition(!saved2.conflict && !saved2.value.value && saved2.value.version == 2)
        let progress = try SyncModel.edit(nil, id: topic, value: true)
        let p = try await api.put(.progress, sent: progress, token: "test-a")
        precondition(p.value.version == 1 && p.value.value)
        let rows = try await api.page(.progress, offset: 0, token: "test-a")
        precondition(rows.items == [p.value] && rows.nextOffset == nil)
        do { _ = try await api.page(.progress, offset: -1, token: "test-a"); fatalError("bad offset accepted") } catch SyncHTTPError.invalid { }
        print("SyncAPI integration PASS")
    }
}
