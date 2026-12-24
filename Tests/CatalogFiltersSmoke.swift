import Foundation

private actor AuthorizationProbe {
    private(set) var calls = [Bool]()
    func respond(refresh: Bool, valid: Bool) -> Data? {
        calls.append(refresh)
        return refresh && valid ? Data("ok".utf8) : nil
    }
}

@MainActor private final class SessionAlerts {
    var count = 0
}

@main struct CatalogFiltersSmoke {
    @MainActor static func main() async throws {
        func check(_ condition: Bool, _ message: String) {
            if !condition { fatalError(message) }
        }
        func items(_ query: String) -> [URLQueryItem] {
            var components = URLComponents()
            components.percentEncodedQuery = query
            return components.queryItems ?? []
        }
        let empty = CatalogFilters()
        check(empty.isEmpty && empty.isValid, "initial filters")
        check(!CatalogFilters(deadlineDays: 0).isEmpty, "today is an active filter")
        let filters = CatalogFilters(
            boards: ["A+B", "Fundação & Ensino"], ufs: ["BR", "SP"], areas: ["Saúde", "C++ / Dados"],
            registrationStatus: "open", deadlineDays: 0
        )
        var draft = filters
        check(draft.categoryCount == 5 && draft.tokens.count == 8, "header counts categories, not chips")
        CatalogFilterToken.value(.uf, "SP").remove(from: &draft)
        check(draft.ufs == ["BR"] && draft.categoryCount == 5, "remove one UF without removing others")
        check(CatalogFacet.uf.label("BR") == "Nacional", "national coverage")
        check(CatalogFacet.uf.label("SP", full: true) == "SP · São Paulo", "full UF name")
        draft.toggleStatus("closed")
        check(draft.deadlineDays == nil && draft.registrationStatus == "closed", "closed clears active deadline")
        draft.toggleStatus("closed")
        check(draft.registrationStatus == nil, "toggle off selected status")
        for token in draft.tokens { token.remove(from: &draft) }
        check(draft.isEmpty && filters.ufs == ["SP", "BR"], "independent draft")
        var item = Opportunity(id: "test", title: "Cargo", organization: "Órgão", area: "Saúde",
                               location: "", summary: "", sections: [])
        check(item.registrationLabel == nil && item.searchIssuer == "Órgão", "missing metadata")
        item.registrationStatus = "open"
        item.registrationEnd = "2028-02-29"
        check(item.registrationLabel == "Abertas até 29/02/2028", "civil date")
        let count = try CatalogAPI.encodedQuery(query: "  C++ & ação  ", filters: filters)
        let page = try CatalogAPI.encodedQuery(query: "C++ & ação", filters: filters, offset: 20)
        check(!count.contains("+") && count.contains("%2B") && count.contains("%26"), "literal plus and ampersand")
        let criteria = items(count)
        func values(_ key: String) -> [String] {
            criteria.filter { $0.name == key }.compactMap(\.value)
        }
        check(values("q") == ["C++ & ação"], "UTF-8 query")
        check(values("board") == filters.boards.sorted(), "repeated board")
        check(values("uf") == filters.ufs.sorted(), "repeated uf, including national")
        check(values("area") == filters.areas.sorted(), "repeated area")
        check(values("registrationStatus") == ["open"] && values("deadlineDays") == ["0"], "status and deadline")
        check(values("limit").isEmpty && values("offset").isEmpty, "count has no pagination")
        let pageItems = items(page)
        check(pageItems.filter { $0.name != "limit" && $0.name != "offset" } == criteria, "list matches count")
        check(pageItems.contains(URLQueryItem(name: "limit", value: "20")) &&
              pageItems.contains(URLQueryItem(name: "offset", value: "20")), "list pagination")
        let ids = (0..<100).map { _ in UUID().uuidString.lowercased() }
        let saved = try items(CatalogAPI.encodedQuery(query: "C++ & ação", filters: filters, offset: 0, ids: ids))
        check(saved.contains(URLQueryItem(name: "limit", value: "100")), "saved limit")
        check(saved.filter { $0.name == "id" }.compactMap(\.value) == ids, "repeated saved IDs")
        check(saved.filter { !["limit", "offset", "id"].contains($0.name) } == criteria, "saved search uses all criteria")
        for bad in [["invalid"], [ids[0], ids[0]], ids + [UUID().uuidString.lowercased()]] {
            check((try? CatalogAPI.encodedQuery(query: "", filters: empty, offset: 0, ids: bad)) == nil, "invalid ID batch")
        }
        check((try? CatalogAPI.encodedQuery(query: "", filters: empty, ids: ids)) == nil, "count does not accept IDs")
        let midnight = ISO8601DateFormatter().date(from: "2026-12-25T03:00:00Z")!
        let yesterday = CatalogCalendar.day(containing: midnight.addingTimeInterval(-1))
        let today = CatalogCalendar.day(containing: midnight)
        check(yesterday.end == midnight && today.start == midnight, "Brasília change of day")
        check(CatalogCalendar.day(containing: midnight.addingTimeInterval(-3600)) == yesterday, "not device midnight")
        let tooMany: Set<String> = ["1", "2", "3", "4", "5", "6"]
        for invalid in [
            CatalogFilters(boards: tooMany), CatalogFilters(areas: tooMany), CatalogFilters(ufs: ["XX"]),
            CatalogFilters(boards: [" "]), CatalogFilters(areas: [String(repeating: "a", count: 201)]),
            CatalogFilters(deadlineDays: 1), CatalogFilters(registrationStatus: "active")
        ] {
            check((try? CatalogAPI.encodedQuery(query: "", filters: invalid)) == nil, "invalid filter accepted")
        }
        check((try? CatalogAPI.encodedQuery(query: "a\0b", filters: empty)) == nil, "invalid query accepted")
        check((try? CatalogAPI.encodedQuery(query: "", filters: empty, offset: -1)) == nil, "invalid offset accepted")
        for status in ["open", "upcoming", "closed", "unknown"] {
            check(CatalogFilters(registrationStatus: status).isValid, "valid status rejected")
        }
        for days in [0, 7, 15, 30] {
            check(CatalogFilters(deadlineDays: days).isValid, "valid deadline rejected")
        }
        let json = Data(#"{"boards":["A+B"],"ufs":["BR","SP"],"areas":["Saúde"]}"#.utf8)
        let options = try JSONDecoder().decode(CatalogFilterOptions.self, from: json)
        check(options.boards == ["A+B"] && options.ufs == ["BR", "SP"] && options.areas == ["Saúde"], "options contract")
        let probe = AuthorizationProbe()
        let alerts = SessionAlerts()
        let api = CatalogAPI(raw: "https://example.com", token: { _ in "unused" }, onUnauthorized: { alerts.count += 1 })!
        let successful = try await api.authorized { await probe.respond(refresh: $0, valid: true) }
        check(successful == Data("ok".utf8) && alerts.count == 0, "successful refresh")
        do {
            _ = try await api.authorized { await probe.respond(refresh: $0, valid: false) }
            fatalError("accepted repeated 401")
        } catch CatalogFailure.unauthorized {}
        let calls = await probe.calls
        check(calls == [false, true, false, true] && alerts.count == 1, "refresh once and notify only after second 401")
        do {
            _ = try await api.authorized { _ in throw URLError(.timedOut) }
            fatalError("ignored transport failure")
        } catch is URLError {}
        check(alerts.count == 1, "a timeout is not an expired session")
        print("CatalogFilters smoke OK")
    }
}
