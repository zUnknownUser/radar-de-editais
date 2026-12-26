package com.example.radardeeditais

import java.io.Serializable

internal enum class CatalogFacet(val title: String, val limit: Int) {
    Board("Banca", 5), UF("UF", 28), Area("Área", 5)
}

internal val deadlineLabels = mapOf(
    0 to "Hoje", 7 to "Em até 7 dias", 15 to "Em até 15 dias", 30 to "Em até 30 dias"
)

internal val ufNames = mapOf(
    "BR" to "Nacional", "AC" to "Acre", "AL" to "Alagoas", "AP" to "Amapá",
    "AM" to "Amazonas", "BA" to "Bahia", "CE" to "Ceará", "DF" to "Distrito Federal",
    "ES" to "Espírito Santo", "GO" to "Goiás", "MA" to "Maranhão", "MT" to "Mato Grosso",
    "MS" to "Mato Grosso do Sul", "MG" to "Minas Gerais", "PA" to "Pará", "PB" to "Paraíba",
    "PR" to "Paraná", "PE" to "Pernambuco", "PI" to "Piauí", "RJ" to "Rio de Janeiro",
    "RN" to "Rio Grande do Norte", "RS" to "Rio Grande do Sul", "RO" to "Rondônia",
    "RR" to "Roraima", "SC" to "Santa Catarina", "SP" to "São Paulo", "SE" to "Sergipe",
    "TO" to "Tocantins"
)

internal data class CatalogOptions(val boards: List<String>, val ufs: List<String>, val areas: List<String>) {
    operator fun get(facet: CatalogFacet): List<String> = when (facet) {
        CatalogFacet.Board -> boards
        CatalogFacet.UF -> ufs
        CatalogFacet.Area -> areas
    }
}

internal data class CatalogFilters(
    val boards: Set<String> = emptySet(),
    val ufs: Set<String> = emptySet(),
    val areas: Set<String> = emptySet(),
    val registrationStatus: RegistrationStatus? = null,
    val deadlineDays: Int? = null
) : Serializable {
    init {
        for (facet in CatalogFacet.entries) {
            require(this[facet].size <= facet.limit && this[facet].none { it.isBlank() })
        }
        require(ufs.all { it in ufNames })
        require(deadlineDays == null || (deadlineDays in deadlineLabels && registrationStatus != RegistrationStatus.Closed))
    }

    val categoryCount: Int get() = CatalogFacet.entries.count { this[it].isNotEmpty() } +
        listOfNotNull(registrationStatus, deadlineDays).size

    fun usesFeed(query: String) = query.isBlank() && categoryCount == 0

    operator fun get(facet: CatalogFacet): Set<String> = when (facet) {
        CatalogFacet.Board -> boards
        CatalogFacet.UF -> ufs
        CatalogFacet.Area -> areas
    }

    fun withValues(facet: CatalogFacet, values: Set<String>): CatalogFilters = when (facet) {
        CatalogFacet.Board -> copy(boards = values)
        CatalogFacet.UF -> copy(ufs = values)
        CatalogFacet.Area -> copy(areas = values)
    }

    fun toggleStatus(status: RegistrationStatus) = copy(
        registrationStatus = status.takeUnless { it == registrationStatus },
        deadlineDays = deadlineDays.takeUnless { status == RegistrationStatus.Closed }
    )
}

// Registration dates are civil dates. Their display must never shift with the device time zone.
private val isoDate = Regex("""([0-9]{4})-([0-9]{2})-([0-9]{2})""")

internal fun String?.formattedDate(): String? {
    val (year, month, day) = isoDate.matchEntire(this ?: return null)?.destructured ?: return null
    return "$day/$month/$year"
}

internal fun Opportunity.registrationCaption(): String? {
    val start = registrationStart.formattedDate()
    val end = registrationEnd.formattedDate()
    return when (registrationStatus) {
        RegistrationStatus.Open -> if (end != null) "Abertas até $end" else "Abertas"
        RegistrationStatus.Upcoming -> if (start != null) "Abrem em $start" else "Em breve"
        RegistrationStatus.Closed -> if (end != null) "Encerradas em $end" else "Encerradas"
        RegistrationStatus.Unknown, null -> end?.let { "Prazo até $it" }
    }
}
