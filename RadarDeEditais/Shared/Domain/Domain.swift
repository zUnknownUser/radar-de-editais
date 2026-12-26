import Foundation

struct StudyTopic: Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    var pageStart: Int? = nil
    var pageEnd: Int? = nil
}

struct StudySection: Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let topics: [StudyTopic]
}

struct CitedSummary: Decodable, Hashable, Sendable {
    struct Fact: Decodable, Hashable, Sendable {
        let value: String
        let page: Int
    }

    let role: Fact?
    let salary: Fact?
    let examDate: Fact?
}

struct Opportunity: Identifiable, Hashable, Sendable {
    let id: String
    let title: String
    let organization: String
    let area: String
    let location: String
    let summary: String
    let sections: [StudySection]
    var sourceURL: String? = nil
    var sourcePage: Int? = nil
    var sourceSHA: String? = nil
    var loaded: Bool = true
    var board: String? = nil
    var uf: String? = nil
    var registrationStart: String? = nil
    var registrationEnd: String? = nil
    var registrationStatus: String? = nil
    var citedSummary: CitedSummary? = nil
    var topicCount: Int { sections.reduce(0) { $0 + $1.topics.count } }
}
