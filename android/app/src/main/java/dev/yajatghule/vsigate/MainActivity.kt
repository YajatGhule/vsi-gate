package dev.yajatghule.vsigate

import android.graphics.Color
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.viewmodel.compose.viewModel

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT),
        )
        setContent {
            GateTheme {
                val model: AppModel = viewModel()
                BackHandler(model.screen == Screen.Code) { model.go(Screen.Phone) }
                BackHandler(model.screen == Screen.Scan || model.screen == Screen.Result) { model.go(Screen.Home) }
                when (model.screen) {
                    Screen.Phone -> PhoneScreen(model)
                    Screen.Code -> CodeScreen(model)
                    Screen.Home -> HomeScreen(model)
                    Screen.Scan -> ScanScreen(model)
                    Screen.Result -> ResultScreen(model)
                }
            }
        }
    }
}
