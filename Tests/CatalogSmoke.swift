import Foundation
@main struct CatalogSmoke {
    static func main() async throws {
        func check(_ ok: @autoclosure () -> Bool, _ message: String) {
            if !ok() { fatalError(message) }
        }
        guard let api = CatalogAPI(raw: "http://127.0.0.1:3000") else { fatalError("debug endpoint") }
        check(CatalogAPI(raw: "http://example.com") == nil, "insecure origin")
        check(CatalogAPI(raw: "https://user:pass@example.com") == nil, "credentials")
        check(CatalogAPI(raw: "https://example.com/path") == nil, "path")
        let first = try await api.list(query: "")
        check(first.items.count == 20 && first.nextOffset == 20, "first page")
        let second = try await api.list(query: "", offset: 20)
        check(second.items.count == 2 && second.nextOffset == nil, "last page")
        let all = first.items + second.items
        check(Set(all.map(\.id)).count == 22, "unique ids")
        let found = try await api.list(query: "tecnologia")
        check(!found.items.isEmpty && found.items.allSatisfy { $0.area.lowercased().contains("tecnologia") }, "search")
        let detail = try await api.detail(id: first.items[0].id)
        check(detail.loaded && detail.id == first.items[0].id && !detail.sections.isEmpty, "detail")
        check(detail.sourceURL?.hasPrefix("https://") == true && detail.sourcePage != nil && detail.sourceSHA?.count == 64, "provenance")
        check(detail.sections.flatMap(\.topics).allSatisfy { ($0.pageStart ?? 0) > 0 && ($0.pageEnd ?? 0) >= ($0.pageStart ?? 0) }, "topic pages")
        do { _ = try await api.detail(id: "../invalid"); fatalError("invalid id accepted") } catch {}
        guard let offline = CatalogAPI(raw: "http://127.0.0.1:1") else { fatalError("offline endpoint") }
        do { _ = try await offline.list(query: ""); fatalError("offline accepted") } catch {}
        print("Catalog smoke OK: list, pagination, search, detail, provenance, invalid input, offline")
    }
}
