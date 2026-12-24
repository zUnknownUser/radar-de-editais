plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}
val firebaseConfig: Map<String, String> = file("google-services.json").takeIf { it.isFile }?.let { f ->
    val root = groovy.json.JsonSlurper().parse(f) as Map<*, *>
    val info = root["project_info"] as Map<*, *>
    val clients = root["client"] as List<*>
    val client = clients.map { it as Map<*, *> }.firstOrNull {
        val ci = it["client_info"] as Map<*, *>
        (ci["android_client_info"] as Map<*, *>)["package_name"] == "com.example.radardeeditais"
    } ?: error("google-services.json nao corresponde ao applicationId")
    val ci = client["client_info"] as Map<*, *>
    val key = (client["api_key"] as List<*>).first() as Map<*, *>
    val webClient = (client["oauth_client"] as? List<*>)?.map { it as Map<*, *> }?.firstOrNull { it["client_type"] == 3 }?.get("client_id")?.toString() ?: ""
    mapOf("webClientId" to webClient, "appId" to ci["mobilesdk_app_id"].toString(), "apiKey" to key["current_key"].toString(), "projectId" to info["project_id"].toString())
} ?: emptyMap()

android {
    namespace = "com.example.radardeeditais"
    compileSdk = 36
    defaultConfig { applicationId = "com.example.radardeeditais"; minSdk = 24; targetSdk = 36; versionCode = 1; versionName = "0.1" }
    buildFeatures { compose = true; buildConfig = true }
    defaultConfig { resValue("string", "radar_api_url", providers.gradleProperty("radarApiUrl").orElse("https://radar-de-editais-production.up.railway.app").get()) }
    defaultConfig {
        resValue("string", "radar_firebase_app_id", providers.gradleProperty("radarFirebaseAppId").orElse(firebaseConfig["appId"] ?: "").get())
        resValue("string", "radar_firebase_api_key", providers.gradleProperty("radarFirebaseApiKey").orElse(firebaseConfig["apiKey"] ?: "").get())
        resValue("string", "radar_firebase_project_id", providers.gradleProperty("radarFirebaseProjectId").orElse(firebaseConfig["projectId"] ?: "").get())
        resValue("string", "radar_google_web_client_id", providers.gradleProperty("radarGoogleWebClientId").orElse(firebaseConfig["webClientId"] ?: "").get())
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
dependencies {
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20250517")
    implementation(platform("com.google.firebase:firebase-bom:34.12.0"))
    implementation("com.google.firebase:firebase-auth")
    implementation("androidx.credentials:credentials:1.3.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
    implementation(platform("androidx.compose:compose-bom:2025.05.01"))
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
}
