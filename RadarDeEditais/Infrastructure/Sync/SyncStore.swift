import Foundation
import CryptoKit

enum SyncKind: String, Codable, CaseIterable, Sendable { case favorites, progress }
enum SyncStoreError: Error { case invalidIdentity, corrupt, tooLarge }
struct SyncSnapshot: Sendable { let generation: UInt64; let favorites: [SyncEntry]; let progress: [SyncEntry] }

// One live instance per (namespace, UID). Tokens never enter this store.
actor SyncStore {
    private struct Disk: Codable {
        var schema = 1
        var entries: [String: [String: SyncEntry]] = [:]
    }
    private let file: URL
    private var disk: Disk
    private var generation: UInt64 = 0

    init(root: URL, namespace: String, uid: String) throws {
        guard !namespace.isEmpty, namespace.utf8.count <= 2048, !uid.isEmpty, uid.utf8.count <= 1024 else { throw SyncStoreError.invalidIdentity }
        let identity = "\(namespace.utf8.count):\(namespace)\(uid.utf8.count):\(uid)"
        let name = SHA256.hash(data: Data(identity.utf8)).map { String(format: "%02x", $0) }.joined()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        file = root.appendingPathComponent(name + ".json", isDirectory: false)
        if FileManager.default.fileExists(atPath: file.path) {
            let size = try file.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size <= 16_777_216 else { throw SyncStoreError.tooLarge }
            disk = try JSONDecoder().decode(Disk.self, from: Data(contentsOf: file))
            try Self.validate(disk)
        } else { disk = Disk() }
    }

    static func defaultRoot() throws -> URL {
        try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent("RadarSync", isDirectory: true)
    }
    private static func validID(_ id: String) -> Bool {
        UUID(uuidString: id)?.uuidString.lowercased() == id
    }
    private static func validate(_ disk: Disk) throws {
        guard disk.schema == 1, disk.entries.keys.allSatisfy({ SyncKind(rawValue: $0) != nil }), disk.entries.values.reduce(0, { $0 + $1.count }) <= 100_000 else { throw SyncStoreError.corrupt }
        for rows in disk.entries.values {
            for (id, entry) in rows {
                guard validID(id), id == entry.id, entry.version >= 0, entry.revision >= 0 else { throw SyncStoreError.corrupt }
                if entry.unavailable == true {
                    guard entry.dirty, entry.conflict == nil else { throw SyncStoreError.corrupt }
                }
                if let c = entry.conflict {
                    guard entry.dirty, c.id == id, c.version > entry.version else { throw SyncStoreError.corrupt }
                }
            }
        }
    }
    private func persist(_ next: Disk) throws {
        try Self.validate(next)
        guard generation < UInt64.max else { throw SyncStoreError.tooLarge }
        let data = try JSONEncoder().encode(next)
        guard data.count <= 16_777_216 else { throw SyncStoreError.tooLarge }
        #if os(iOS)
        try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
        try data.write(to: file, options: .atomic)
        #endif
        disk = next
        generation += 1
    }
    func snapshotAll() -> SyncSnapshot {
        SyncSnapshot(generation: generation, favorites: snapshot(.favorites), progress: snapshot(.progress))
    }
    func snapshot(_ kind: SyncKind) -> [SyncEntry] {
        Array((disk.entries[kind.rawValue] ?? [:]).values).sorted { $0.id < $1.id }
    }
    func edit(_ kind: SyncKind, id: String, value: Bool, label: String? = nil) throws {
        guard Self.validID(id) else { throw SyncStoreError.corrupt }
        var next = disk
        var rows = next.entries[kind.rawValue] ?? [:]
        rows[id] = try SyncModel.edit(rows[id], id: id, value: value, label: label)
        next.entries[kind.rawValue] = rows
        try persist(next)
    }
    func pull(_ kind: SyncKind, remote: SyncServerValue) throws {
        guard Self.validID(remote.id) else { throw SyncStoreError.corrupt }
        var next = disk
        var rows = next.entries[kind.rawValue] ?? [:]
        rows[remote.id] = try SyncModel.pull(rows[remote.id], remote: remote)
        next.entries[kind.rawValue] = rows
        try persist(next)
    }
    func pullMany(_ kind: SyncKind, remotes: [SyncServerValue]) throws {
        guard remotes.count <= 100, Set(remotes.map(\.id)).count == remotes.count, remotes.allSatisfy({ Self.validID($0.id) }) else { throw SyncStoreError.corrupt }
        if remotes.isEmpty { return }
        var next = disk
        var rows = next.entries[kind.rawValue] ?? [:]
        var changed = false
        for remote in remotes {
            let merged = try SyncModel.pull(rows[remote.id], remote: remote)
            if merged != rows[remote.id] {
                rows[remote.id] = merged
                changed = true
            }
        }
        guard changed else { return }
        next.entries[kind.rawValue] = rows
        try persist(next)
    }
    func markUnavailable(_ kind: SyncKind, sent: SyncEntry) throws {
        guard let current = disk.entries[kind.rawValue]?[sent.id] else { throw SyncStoreError.corrupt }
        let updated = try SyncModel.unavailable(current: current, sent: sent)
        guard updated != current else { return }
        var next = disk
        next.entries[kind.rawValue]?[sent.id] = updated
        try persist(next)
    }
    func reply(_ kind: SyncKind, sent: SyncEntry, remote: SyncServerValue, conflict: Bool) throws {
        var next = disk
        var rows = next.entries[kind.rawValue] ?? [:]
        guard let current = rows[sent.id] else { throw SyncStoreError.corrupt }
        rows[sent.id] = try SyncModel.reply(current: current, sent: sent, remote: remote, conflict: conflict)
        next.entries[kind.rawValue] = rows
        try persist(next)
    }
    func resolve(_ kind: SyncKind, id: String, useLocal: Bool) throws {
        var next = disk
        var rows = next.entries[kind.rawValue] ?? [:]
        guard let current = rows[id] else { throw SyncStoreError.corrupt }
        rows[id] = try SyncModel.resolve(current, useLocal: useLocal)
        next.entries[kind.rawValue] = rows
        try persist(next)
    }
}
