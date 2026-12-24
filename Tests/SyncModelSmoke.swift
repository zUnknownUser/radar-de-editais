import Foundation
@main struct SyncModelSmoke {
    static func main() throws {
        let id = "test-id"
        let first = try SyncModel.edit(nil, id: id, value: true)
        precondition(first.dirty && first.revision == 1 && first.version == 0)
        let saved = try SyncModel.reply(current: first, sent: first, remote: .init(id: id, value: true, version: 1), conflict: false)
        precondition(!saved.dirty && saved.value && saved.version == 1)
        let changed = try SyncModel.edit(saved, id: id, value: false)
        let held = try SyncModel.pull(changed, remote: .init(id: id, value: true, version: 2))
        precondition(held == changed)
        let clash = try SyncModel.reply(current: changed, sent: changed, remote: .init(id: id, value: true, version: 2), conflict: true)
        precondition(clash.conflict?.version == 2 && !clash.value && clash.dirty)
        let local = try SyncModel.resolve(clash, useLocal: true)
        precondition(local.dirty && local.version == 2 && local.conflict == nil)
        let synced = try SyncModel.reply(current: local, sent: local, remote: .init(id: id, value: false, version: 3), conflict: false)
        precondition(!synced.dirty && !synced.value && synced.version == 3)
        let sent = try SyncModel.edit(synced, id: id, value: true)
        let newer = try SyncModel.edit(sent, id: id, value: false)
        let ack = try SyncModel.reply(current: newer, sent: sent, remote: .init(id: id, value: true, version: 4), conflict: false)
        precondition(ack.dirty && !ack.value && ack.version == 4 && ack.revision == newer.revision)
        let reverseClash = try SyncModel.reply(current: ack, sent: ack, remote: .init(id: id, value: true, version: 5), conflict: true)
        let useAccount = try SyncModel.resolve(reverseClash, useLocal: false)
        precondition(useAccount.value && !useAccount.dirty && useAccount.version == 5)
        let encoded = try JSONEncoder().encode(useAccount)
        let decoded = try JSONDecoder().decode(SyncEntry.self, from: encoded)
        precondition(decoded == useAccount)
        do { _ = try SyncModel.pull(useAccount, remote: .init(id: "other", value: false, version: 1)); fatalError("accepted mismatched ID") }
        catch SyncModelError.invalid { }
        print("SyncModel smoke PASS")
    }
}
