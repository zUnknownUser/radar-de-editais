import Foundation
@main struct CatalogSmoke {
    static func main() async throws {
        func check(_ ok: @autoclosure () -> Bool, _ message: String) {
            if !ok() { fatalError(message) }
        }
        guard let api = CatalogAPI(raw: "http://127.0.0.1:3001", token: { _ in "test-a" }) else { fatalError("debug endpoint") }
        check(CatalogAPI(raw: "http://example.com", token: { _ in "test-a" }) == nil, "insecure origin")
        check(CatalogAPI(raw: "https://user:pass@example.com", token: { _ in "test-a" }) == nil, "credentials")
        check(CatalogAPI(raw: "https://example.com/path", token: { _ in "test-a" }) == nil, "path")
        let first = try await api.list(query: "")
        check(first.items.count == 20 && first.nextOffset == 20, "first page")
        let second = try await api.list(query: "", offset: 20)
        check(second.items.count == 2 && second.nextOffset == nil, "last page")
        let all = first.items + second.items
        check(Set(all.map(\.id)).count == 22, "unique ids")
        let selected = [first.items[0].id, second.items[1].id]
        let saved = try await api.savedPage(query: "", offset: 0, filters: CatalogFilters(), ids: selected)
        check(Set(saved.items.map(\.id)) == Set(selected) && saved.nextOffset == nil, "saved IDs across catalog pages")
        let found = try await api.list(query: "tecnologia")
        check(!found.items.isEmpty && found.items.allSatisfy { $0.area.lowercased().contains("tecnologia") }, "search")
        let options = try await api.filterOptions()
        let area = first.items[0].area
        check(options.areas.contains(area), "published area available")
        let filters = CatalogFilters(areas: [area])
        let total = try await api.count(query: "", filters: filters)
        let matches = try await api.savedPage(query: "", offset: 0, filters: filters, ids: selected)
        check(Set(matches.items.map(\.id)) == Set(saved.items.filter { $0.area == area }.map(\.id)), "saved IDs combined with filters")
        let filtered = try await api.list(query: "", filters: filters)
        check(total == all.filter { $0.area == area }.count, "filtered count")
        check(filtered.items.count == min(total, 20) && filtered.items.allSatisfy { $0.area == area }, "filter without q")
        let detail = try await api.detail(id: first.items[0].id)
        check(detail.loaded && detail.id == first.items[0].id && !detail.sections.isEmpty, "detail")
        let summary = first.items[0]
        check(detail.board == summary.board && detail.uf == summary.uf &&
              detail.registrationStart == summary.registrationStart && detail.registrationEnd == summary.registrationEnd &&
              detail.registrationStatus == summary.registrationStatus, "list and detail metadata agree")
        check(detail.sourceURL?.hasPrefix("https://") == true && detail.sourcePage != nil && detail.sourceSHA?.count == 64, "provenance")
        check(detail.sections.flatMap(\.topics).allSatisfy { ($0.pageStart ?? 0) > 0 && ($0.pageEnd ?? 0) >= ($0.pageStart ?? 0) }, "topic pages")
        do { _ = try await api.detail(id: "../invalid"); fatalError("invalid id accepted") } catch {}
        guard let offline = CatalogAPI(raw: "http://127.0.0.1:1", token: { _ in "test-a" }) else { fatalError("offline endpoint") }
        do { _ = try await offline.list(query: ""); fatalError("offline accepted") } catch {}
        print("Catalog smoke OK: list, pagination, search, detail, provenance, invalid input, offline")
    }
}
