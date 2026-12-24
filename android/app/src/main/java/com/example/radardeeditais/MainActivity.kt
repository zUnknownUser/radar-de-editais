package com.example.radardeeditais

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.MaterialTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT))
        val url = getString(R.string.radar_api_url).trim()
        setContent {
            MaterialTheme(colorScheme = accessColorScheme()) {
                RadarIntroGate {
                    if (url.isEmpty()) AccessUnavailable() else RemoteRadarApp(url)
                }
            }
        }
    }
}
