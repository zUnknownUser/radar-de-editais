import Foundation
@main struct SyncStoreSmoke {
    static func main() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("radar-store-" + UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let id = UUID().uuidString.lowercased()
        let a = try SyncStore(root: root, namespace: "test-api", uid: "person-a")
        try await a.edit(.favorites, id: id, value: true, label: "Analista de Saúde")
        let sent = await a.snapshot(.favorites)[0]
        try await a.edit(.favorites, id: id, value: false)
        try await a.reply(.favorites, sent: sent, remote: .init(id: id, value: true, version: 1), conflict: false)
        let after = await a.snapshot(.favorites)[0]
        precondition(!after.value && after.dirty && after.version == 1)
        let b = try SyncStore(root: root, namespace: "test-api", uid: "person-b")
        let bRows = await b.snapshot(.favorites)
        precondition(bRows.isEmpty)
        let other = try SyncStore(root: root, namespace: "other-api", uid: "person-a")
        let otherRows = await other.snapshot(.favorites)
        precondition(otherRows.isEmpty)
        let reopened = try SyncStore(root: root, namespace: "test-api", uid: "person-a")
        let rows = await reopened.snapshot(.favorites)
        precondition(rows == [after] && rows[0].label == "Analista de Saúde")
        try await reopened.reply(.favorites, sent: after, remote: .init(id: id, value: true, version: 2), conflict: true)
        let clash = await reopened.snapshot(.favorites)[0]
        precondition(clash.conflict?.version == 2 && clash.label == "Analista de Saúde")
        let previous = await reopened.snapshotAll()
        try await reopened.pullMany(.favorites, remotes: [.init(id: id, value: true, version: 2)])
        let current = await reopened.snapshotAll()
        precondition(previous.generation == current.generation)
        try await reopened.resolve(.favorites, id: id, useLocal: true)
        let resolved = await reopened.snapshot(.favorites)[0]
        precondition(resolved.version == 2 && resolved.dirty && resolved.conflict == nil)
        do { try await reopened.edit(.progress, id: "../bad", value: true); fatalError("bad ID accepted") } catch SyncStoreError.corrupt { }
        let names = try FileManager.default.contentsOfDirectory(atPath: root.path)
        precondition(names.count == 1 && !names[0].contains("person-a"))
        try Data("not json".utf8).write(to: root.appendingPathComponent(names[0]), options: .atomic)
        do { _ = try SyncStore(root: root, namespace: "test-api", uid: "person-a"); fatalError("corruption ignored") } catch { }
        print("SyncStore smoke PASS")
    }
}
