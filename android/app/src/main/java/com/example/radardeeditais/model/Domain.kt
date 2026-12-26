package com.example.radardeeditais

data class Topic(val id: String, val title: String, val pageStart: Int, val pageEnd: Int)
data class Section(val title: String, val topics: List<Topic>, val id: String)
data class CitedValue(val value: String, val page: Int)
data class OpportunitySummary(val role: CitedValue?, val salary: CitedValue?, val examDate: CitedValue?)
enum class RegistrationStatus(val wireValue: String, val label: String) {
    Open("open", "Abertas"), Upcoming("upcoming", "Em breve"),
    Closed("closed", "Encerradas"), Unknown("unknown", "Sem informação")
}

data class Opportunity(
    val id: String,
    val title: String,
    val organization: String,
    val area: String,
    val sections: List<Section>,
    val sourceUrl: String? = null,
    val sourcePage: Int? = null,
    val sourceSha: String? = null,
    val loaded: Boolean = true,
    val board: String? = null,
    val uf: String? = null,
    val registrationStart: String? = null,
    val registrationEnd: String? = null,
    val registrationStatus: RegistrationStatus? = null,
    val summary: OpportunitySummary? = null
)

internal fun Opportunity.topicLabel(id: String): String {
    for (section in sections) for (topic in section.topics) {
        if (topic.id == id) return "$title · ${section.title} · ${topic.title}"
    }
    return title
}
