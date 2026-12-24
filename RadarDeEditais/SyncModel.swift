import Foundation
nonisolated enum SyncModelError: Error { case invalid }
nonisolated struct SyncServerValue: Codable, Equatable, Sendable {
    let id: String
    let value: Bool
    let version: Int
}
nonisolated struct SyncEntry: Codable, Equatable, Sendable {
    let id: String
    var value: Bool
    var version: Int = 0
    var dirty: Bool = false
    var revision: Int = 0
    var conflict: SyncServerValue? = nil
}
nonisolated enum SyncModel {
    static func edit(_ old: SyncEntry?, id: String, value: Bool) throws -> SyncEntry {
        var entry = old ?? SyncEntry(id: id, value: false)
        guard entry.id == id, entry.revision < Int.max else { throw SyncModelError.invalid }
        if old != nil && entry.value == value { return entry }
        entry.value = value
        entry.dirty = true
        entry.revision += 1
        return entry
    }
    static func pull(_ old: SyncEntry?, remote: SyncServerValue) throws -> SyncEntry {
        guard remote.version > 0 else { throw SyncModelError.invalid }
        guard var entry = old else { return SyncEntry(id: remote.id, value: remote.value, version: remote.version) }
        guard entry.id == remote.id else { throw SyncModelError.invalid }
        if entry.dirty || remote.version <= entry.version { return entry }
        entry.value = remote.value
        entry.version = remote.version
        entry.conflict = nil
        return entry
    }
    static func reply(current: SyncEntry, sent: SyncEntry, remote: SyncServerValue, conflict: Bool) throws -> SyncEntry {
        guard current.id == sent.id, sent.id == remote.id, sent.dirty, current.dirty, remote.version > 0 else { throw SyncModelError.invalid }
        if remote.version < current.version { return current }
        var entry = current
        if !conflict || remote.value == sent.value || remote.value == current.value {
            entry.version = remote.version
            entry.dirty = current.value != remote.value
            entry.conflict = nil
        } else { entry.conflict = remote }
        return entry
    }
    static func resolve(_ old: SyncEntry, useLocal: Bool) throws -> SyncEntry {
        guard let remote = old.conflict, remote.id == old.id, remote.version > 0, old.revision < Int.max else { throw SyncModelError.invalid }
        var entry = old
        entry.version = remote.version
        if useLocal { entry.dirty = entry.value != remote.value }
        else { entry.value = remote.value; entry.dirty = false; entry.revision += 1 }
        entry.conflict = nil
        return entry
    }
}
