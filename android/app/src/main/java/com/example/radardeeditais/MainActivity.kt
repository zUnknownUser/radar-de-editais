package com.example.radardeeditais
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
private val Ink = Color(0xFF172F30)
private val Teal = Color(0xFF5544DB)
private val Paper = Color(0xFFF7F8FA)
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightStatusBars = true
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).isAppearanceLightNavigationBars = true
        setContent { MaterialTheme(colorScheme = lightColorScheme(primary = Teal, background = Paper, onBackground = Ink)) { RadarIntroGate { val url = getString(R.string.radar_api_url); if (url.isBlank()) RadarApp() else RemoteRadarApp(url) } } }
    }
}
@Composable
fun RadarApp() {
    val context = LocalContext.current
    val store = remember(context) { LocalProgressStore(context.applicationContext) }
    val all = remember { DemoRepository().all() }
    var favorites by remember { mutableStateOf(store.read("favorites")) }
    var done by remember { mutableStateOf(store.read("topics")) }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    var query by rememberSaveable { mutableStateOf("") }
    var favoritesOnly by rememberSaveable { mutableStateOf(false) }
    val current = all.firstOrNull { it.id == selected }
    BackHandler(enabled = current != null) { selected = null }
    fun toggleFavorite(id: String) { favorites = if (id in favorites) favorites - id else favorites + id; store.write("favorites", favorites) }
    fun toggleTopic(id: String) { done = if (id in done) done - id else done + id; store.write("topics", done) }
    Scaffold(containerColor = Paper, topBar = { StandaloneAccount() }) { padding ->
        if (current == null) {
            val term = normalized(query)
            val filtered = all.filter { (!favoritesOnly || it.id in favorites) && normalized("${it.title} ${it.organization} ${it.area}").contains(term) }
            HomeV4(filtered, all.firstOrNull { it.id in favorites } ?: all.firstOrNull(), favorites, done, query, { query = it }, favoritesOnly, { favoritesOnly = !favoritesOnly }, { selected = it }, ::toggleFavorite, Modifier.padding(padding))
        } else {
            DetailV3(current, current.id in favorites, done, { selected = null }, { toggleFavorite(current.id) }, ::toggleTopic, Modifier.padding(padding))
        }
    }
}
@Composable
private fun Home(entries: List<Opportunity>, favorites: Set<String>, query: String, onQuery: (String) -> Unit, favoritesOnly: Boolean, onFilter: () -> Unit, onOpen: (String) -> Unit, onFavorite: (String) -> Unit, modifier: Modifier = Modifier) {
    LazyColumn(modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                Surface(color = Teal, shape = RoundedCornerShape(12.dp)) { Text("◎", color = Color.White, fontSize = 26.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 5.dp)) }
                Column(Modifier.padding(start = 12.dp).weight(1f)) {
                    Text("Radar de Editais", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = Ink)
                    Text("Seu caminho, mais claro", style = MaterialTheme.typography.bodySmall, color = Ink.copy(alpha = .65f))
                }
                Text("PRÉVIA", color = Teal, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
            }
        }
        item {
            Box(Modifier.fillMaxWidth().background(Brush.linearGradient(listOf(Color(0xFF173943), Color(0xFF0D7765))), RoundedCornerShape(24.dp)).padding(24.dp)) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("SEU PRIMO PASSO", color = Color(0xFFB9DBD2), style = MaterialTheme.typography.labelSmall)
                    Text("Seu estudo,\ncom direção.", color = Color.White, style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                    Text("Explore oportunidades e organize o conteúdo em um só lugar.", color = Color(0xFFD5E9E1), style = MaterialTheme.typography.bodyMedium)
                    Text("Prévia com dados fictícios", color = Color.White, style = MaterialTheme.typography.labelMedium)
                }
            }
        }
        item { OutlinedTextField(value = query, onValueChange = onQuery, modifier = Modifier.fillMaxWidth(), singleLine = true, label = { Text("Buscar cargo, área ou órgão") }, shape = RoundedCornerShape(16.dp)) }
        item {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Column {
                    Text("Explore exemplos", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Ink)
                    Text("${entries.size} exemplo(s) fictício(s)", style = MaterialTheme.typography.bodySmall, color = Ink.copy(alpha = .65f))
                }
                FilterChip(selected = favoritesOnly, onClick = onFilter, label = { Text("Favoritos") })
            }
        }
        if (entries.isEmpty()) item { Text("Nenhum exemplo encontrado. Ajuste a busca ou o filtro.", color = Ink) }
        items(entries, key = { it.id }) { opportunity ->
            Surface(color = Color.White, shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(opportunity.area.uppercase(), color = Teal, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                    Text(opportunity.title, color = Ink, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(opportunity.organization, color = Ink.copy(alpha = .65f), style = MaterialTheme.typography.bodyMedium)
                    Text("Exemplo fictício - sem fonte oficial", color = Ink.copy(alpha = .65f), style = MaterialTheme.typography.bodySmall)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { onOpen(opportunity.id) }) { Text("Explorar") }
                        TextButton(onClick = { onFavorite(opportunity.id) }) { Text(if (opportunity.id in favorites) "Remover favorito" else "Favoritar") }
                    }
                }
            }
        }
    }
}
@Composable
private fun Detail(opportunity: Opportunity, isFavorite: Boolean, done: Set<String>, onBack: () -> Unit, onFavorite: () -> Unit, onTopic: (String) -> Unit, modifier: Modifier = Modifier) {
    val topics = opportunity.sections.flatMap { it.topics }
    val completed = topics.count { it.id in done }
    LazyColumn(modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 20.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        item { TextButton(onClick = onBack) { Text(" Voltar à exploração") } }
        item {
            Surface(color = Color.White, shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(opportunity.area.uppercase(), color = Teal, style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                    Text(opportunity.title, color = Ink, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                    Text(opportunity.organization, color = Ink.copy(alpha = .7f))
                    Text("Exemplo fictício - sem fonte oficial", color = Ink.copy(alpha = .65f), style = MaterialTheme.typography.bodySmall)
                    TextButton(onClick = onFavorite) { Text(if (isFavorite) "Remover favorito" else "Favoritar") }
                }
            }
        }
        item {
            Surface(color = Color(0xFFDDEFE6), shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Seu progresso", color = Ink, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text("$completed de ${topics.size} tópicos", color = Teal, style = MaterialTheme.typography.bodyMedium)
                    LinearProgressIndicator(progress = { if (topics.isEmpty()) 0f else completed.toFloat() / topics.size }, modifier = Modifier.fillMaxWidth())
                    Text("Salvo neste dispositivo", color = Ink.copy(alpha = .65f), style = MaterialTheme.typography.bodySmall)
                }
            }
        }
        item { Text("Edital verticalizado", color = Ink, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold) }
        items(opportunity.sections, key = { it.title }) { section ->
            Surface(color = Color.White, shape = RoundedCornerShape(20.dp), modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp)) {
                    Text(section.title, color = Ink, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.padding(start = 8.dp, bottom = 8.dp))
                    section.topics.forEach { topic ->
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                            Checkbox(checked = topic.id in done, onCheckedChange = { onTopic(topic.id) })
                            Text(topic.title, color = Ink, style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }
    }
}
