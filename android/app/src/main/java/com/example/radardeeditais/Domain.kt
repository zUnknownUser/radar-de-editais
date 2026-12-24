package com.example.radardeeditais
import android.content.Context
import java.text.Normalizer
data class Topic(val id: String, val title: String, val pageStart: Int = 0, val pageEnd: Int = 0)
data class Section(val title: String, val topics: List<Topic>, val id: String = "")
data class Opportunity(val id: String, val title: String, val organization: String, val area: String, val sections: List<Section>, val sourceUrl: String? = null, val sourcePage: Int? = null, val sourceSha: String? = null, val loaded: Boolean = true)
interface OpportunityRepository { fun all(): List<Opportunity> }
class DemoRepository : OpportunityRepository {
    override fun all() = listOf(
        Opportunity("admin", "Analista administrativo", "Instituição exemplo A", "Administrativa", listOf(
            Section("Conhecimentos básicos", listOf(Topic("admin-port", "Língua portuguesa"), Topic("admin-logica", "Raciocínio lógico"), Topic("admin-info", "Noções de informática"))),
            Section("Gestão", listOf(Topic("admin-publico", "Atendimento ao público"), Topic("admin-docs", "Gestão de documentos")))
        )),
        Opportunity("tech", "Analista de tecnologia", "Instituição exemplo B", "Tecnologia", listOf(
            Section("Conhecimentos básicos", listOf(Topic("tech-port", "Língua portuguesa"), Topic("tech-logica", "Raciocínio lógico"))),
            Section("Tecnologia", listOf(Topic("tech-dev", "Desenvolvimento de software"), Topic("tech-dados", "Banco de dados")))
        ))
    )
}
fun normalized(value: String): String = Normalizer.normalize(value, Normalizer.Form.NFD).replace(Regex("\\p{M}+"), "").lowercase().trim()
class LocalProgressStore(context: Context) {
    private val prefs = context.getSharedPreferences("radar_preview", Context.MODE_PRIVATE)
    fun read(key: String): Set<String> = prefs.getStringSet(key, emptySet())?.toSet() ?: emptySet()
    fun write(key: String, values: Set<String>) { prefs.edit().putStringSet(key, values.toSet()).apply() }
}
