import Foundation

enum CatalogFacet: String, CaseIterable, Identifiable {
    case board = "Banca", uf = "UF", area = "Área"

    var id: String { rawValue }
    var limit: Int { self == .uf ? 28 : 5 }
    var searchPrompt: String {
        switch self {
        case .board: return "Buscar banca"
        case .uf: return "Buscar por estado ou sigla"
        case .area: return "Buscar área"
        }
    }
    var selection: WritableKeyPath<CatalogFilters, Set<String>> {
        switch self {
        case .board: return \.boards
        case .uf: return \.ufs
        case .area: return \.areas
        }
    }

    func options(in catalog: CatalogFilterOptions) -> [String] {
        switch self {
        case .board: return catalog.boards
        case .uf: return catalog.ufs
        case .area: return catalog.areas
        }
    }

    func label(_ value: String, full: Bool = false) -> String {
        guard self == .uf else { return value }
        if value == "BR" { return "Nacional" }
        if full, let name = Self.states[value] { return "\(value) · \(name)" }
        return value
    }

    private static let states = [
        "AC": "Acre", "AL": "Alagoas", "AP": "Amapá", "AM": "Amazonas", "BA": "Bahia",
        "CE": "Ceará", "DF": "Distrito Federal", "ES": "Espírito Santo", "GO": "Goiás",
        "MA": "Maranhão", "MT": "Mato Grosso", "MS": "Mato Grosso do Sul", "MG": "Minas Gerais",
        "PA": "Pará", "PB": "Paraíba", "PR": "Paraná", "PE": "Pernambuco", "PI": "Piauí",
        "RJ": "Rio de Janeiro", "RN": "Rio Grande do Norte", "RS": "Rio Grande do Sul",
        "RO": "Rondônia", "RR": "Roraima", "SC": "Santa Catarina", "SP": "São Paulo",
        "SE": "Sergipe", "TO": "Tocantins"
    ]
}

enum CatalogFilterToken: Hashable {
    case value(CatalogFacet, String)
    case status(String)
    case deadline(Int)

    var label: String {
        switch self {
        case let .value(facet, value): return facet.label(value)
        case .status("open"): return "Abertas"
        case .status("upcoming"): return "Em breve"
        case .status("closed"): return "Encerradas"
        case .status: return "Sem informação"
        case .deadline(0): return "Hoje"
        case .deadline(let days): return "Em até \(days) dias"
        }
    }

    var accessibleLabel: String {
        switch self {
        case .value(let facet, let value): return "\(facet.rawValue), \(facet.label(value, full: true))"
        case .status: return "Status das inscrições, \(label)"
        case .deadline: return "Fim das inscrições, \(label)"
        }
    }

    func remove(from filters: inout CatalogFilters) {
        switch self {
        case .value(let facet, let value): filters[keyPath: facet.selection].remove(value)
        case .status: filters.registrationStatus = nil
        case .deadline: filters.deadlineDays = nil
        }
    }
}

extension CatalogFilters {
    var categoryCount: Int {
        [!boards.isEmpty, !ufs.isEmpty, !areas.isEmpty, registrationStatus != nil, deadlineDays != nil]
            .filter { $0 }.count
    }

    var tokens: [CatalogFilterToken] {
        var values: [CatalogFilterToken] = []
        for facet in CatalogFacet.allCases {
            values += self[keyPath: facet.selection].sorted().map { .value(facet, $0) }
        }
        if let registrationStatus { values.append(.status(registrationStatus)) }
        if let deadlineDays { values.append(.deadline(deadlineDays)) }
        return values
    }
}

extension Opportunity {
    var searchArea: String {
        guard let uf, !uf.isEmpty else { return area }
        return "\(area) · \(CatalogFacet.uf.label(uf))"
    }

    var searchIssuer: String {
        guard let board, !board.isEmpty, board.caseInsensitiveCompare(organization) != .orderedSame else { return organization }
        return "\(organization) · \(board)"
    }

    var registrationLabel: String? {
        // A civil date must not shift to the previous day in another time zone.
        func date(_ value: String?) -> String? {
            guard let parts = value?.split(separator: "-"), parts.map(\.count) == [4, 2, 2],
                  parts.allSatisfy({ $0.allSatisfy(\.isNumber) }) else { return nil }
            return parts.reversed().joined(separator: "/")
        }
        let end = date(registrationEnd)
        switch registrationStatus {
        case "open": return end.map { "Abertas até \($0)" } ?? "Inscrições abertas"
        case "upcoming": return date(registrationStart).map { "Abrem em \($0)" } ?? "Inscrições em breve"
        case "closed": return end.map { "Encerradas em \($0)" } ?? "Inscrições encerradas"
        default: return end.map { "Prazo até \($0)" }
        }
    }
}
