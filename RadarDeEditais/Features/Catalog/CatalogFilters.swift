import Foundation

enum CatalogCalendar {
    static func day(containing date: Date) -> DateInterval {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "America/Sao_Paulo") ?? TimeZone(secondsFromGMT: -3 * 3600)!
        return calendar.dateInterval(of: .day, for: date)!
    }
}

nonisolated struct CatalogFilters: Equatable, Sendable {
    var boards: Set<String> = []
    var ufs: Set<String> = []
    var areas: Set<String> = []
    var registrationStatus: String? = nil
    var deadlineDays: Int? = nil

    var isEmpty: Bool {
        boards.isEmpty && ufs.isEmpty && areas.isEmpty && registrationStatus == nil && deadlineDays == nil
    }

    mutating func toggleStatus(_ status: String) {
        registrationStatus = registrationStatus == status ? nil : status
        if registrationStatus == "closed" { deadlineDays = nil }
    }

    private static let validUFs: Set<String> = [
        "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA",
        "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO", "BR"
    ]

    var isValid: Bool {
        func validLabel(_ text: String) -> Bool {
            text.unicodeScalars.count <= 200 && !text.contains("\0") &&
                !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        guard boards.count <= 5, areas.count <= 5, ufs.isSubset(of: Self.validUFs),
              boards.allSatisfy(validLabel), areas.allSatisfy(validLabel) else { return false }
        if let registrationStatus, !["open", "upcoming", "closed", "unknown"].contains(registrationStatus) { return false }
        if let deadlineDays, registrationStatus == "closed" || ![0, 7, 15, 30].contains(deadlineDays) { return false }
        return true
    }
}

struct CatalogFilterOptions: Decodable, Sendable {
    let boards: [String]
    let ufs: [String]
    let areas: [String]
}
