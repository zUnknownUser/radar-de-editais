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
    // Local-only fields are optional so older account files still decode.
    var unavailable: Bool? = nil
    var label: String? = nil
    var readyToSend: Bool { dirty && conflict == nil && unavailable != true }
}
nonisolated enum SyncModel {
    static func edit(_ old: SyncEntry?, id: String, value: Bool, label: String? = nil) throws -> SyncEntry {
        var entry = old ?? SyncEntry(id: id, value: false)
        guard entry.id == id, entry.revision < Int.max else { throw SyncModelError.invalid }
        if let remote = entry.conflict, remote.value == value {
            return try resolve(entry, useLocal: false)
        }
        if old != nil && entry.value == value { return entry }
        entry.value = value
        entry.dirty = true
        if let title = label?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty {
            entry.label = title
        }
        entry.unavailable = nil
        entry.revision += 1
        return entry
    }
    static func pull(_ old: SyncEntry?, remote: SyncServerValue) throws -> SyncEntry {
        guard remote.version > 0 else { throw SyncModelError.invalid }
        guard var entry = old else { return SyncEntry(id: remote.id, value: remote.value, version: remote.version) }
        guard entry.id == remote.id else { throw SyncModelError.invalid }
        if let conflict = entry.conflict {
            guard remote.version >= conflict.version else { return entry }
            entry.conflict = remote
            if remote.value == entry.value { return try resolve(entry, useLocal: false) }
            return entry
        }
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
        entry.unavailable = nil
        if !conflict || remote.value == sent.value || remote.value == current.value {
            entry.version = remote.version
            entry.dirty = current.value != remote.value
            entry.conflict = nil
        } else { entry.conflict = remote }
        return entry
    }
    static func unavailable(current: SyncEntry, sent: SyncEntry) throws -> SyncEntry {
        guard current.id == sent.id, sent.dirty else { throw SyncModelError.invalid }
        // A late 404 must not pause an edit accepted while the request was in flight.
        guard current == sent else { return current }
        var entry = current
        entry.unavailable = true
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
