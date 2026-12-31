package dev.yajatghule.vsigate

import android.app.Activity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.core.view.WindowCompat

@Composable
fun ResultScreen(model: AppModel) {
    val outcome = model.outcome ?: return
    val event = (outcome as? Outcome.Done)?.event
    val error = (outcome as? Outcome.Failed)?.error
    val field = when (event?.entry) {
        true -> Tone.caneSoft
        false -> Tone.rustSoft
        null -> Tone.paper
    }
    // the field is light, so the status bar icons turn dark while this screen shows
    val view = LocalView.current
    DisposableEffect(view) {
        val bars = WindowCompat.getInsetsController((view.context as Activity).window, view)
        bars.isAppearanceLightStatusBars = true
        onDispose { bars.isAppearanceLightStatusBars = false }
    }
    Surface(Modifier.fillMaxSize(), color = field, contentColor = Tone.ink) {
        Column(Modifier.background(field).safeDrawingPadding().padding(24.dp)) {
            BoxWithConstraints(Modifier.weight(1f).fillMaxWidth()) {
                Column(
                    Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).heightIn(min = maxHeight)
                        .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Assertive },
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    if (event != null) {
                        Centered(
                            if (event.entry) "Entry" else "Exit",
                            MaterialTheme.typography.displayMedium,
                            if (event.entry) Tone.cane else Tone.rust,
                        )
                        Centered(timeText(event.at), MaterialTheme.typography.headlineMedium)
                        Centered(event.gate.orEmpty(), MaterialTheme.typography.titleLarge)
                        Spacer(Modifier.height(16.dp))
                        Centered(
                            if (event.entry) "You are marked inside" else "You are marked outside",
                            MaterialTheme.typography.bodyLarge, Tone.ink2,
                        )
                    } else if (error != null) {
                        val (title, help) = explain(error)
                        Centered(title, MaterialTheme.typography.headlineMedium, Tone.error)
                        Spacer(Modifier.height(8.dp))
                        Centered(help, MaterialTheme.typography.bodyLarge, Tone.ink2)
                    }
                }
            }
            val retry = error != null && error.code != "too_soon" && error.code != "inactive"
            if (retry) {
                MainButton("Scan again", { model.go(Screen.Scan) }, icon = R.drawable.ic_scan)
                Box(Modifier.align(Alignment.CenterHorizontally)) { LinkButton("Back to home", { model.go(Screen.Home) }) }
            } else {
                MainButton("Done", { model.go(Screen.Home) })
            }
        }
    }
}

private fun explain(e: ApiError): Pair<String, String> = when (e.code) {
    "qr_expired" -> "QR expired" to "The gate QR changes every few seconds. Scan the one on the screen now"
    "bad_qr" -> "QR not recognised" to e.message
    "too_soon" -> "Too soon" to "You were just recorded. Wait a minute before scanning again"
    "inactive" -> "Account inactive" to "You cannot use the gate. Contact the security office"
    "network" -> "No connection" to "Connect to the internet and scan again. Home shows whether this scan was recorded"
    else -> "Scan not recorded" to e.message
}

@Composable
private fun Centered(
    text: String,
    style: androidx.compose.ui.text.TextStyle,
    color: androidx.compose.ui.graphics.Color = Tone.ink,
) = Text(text, color = color, style = style, textAlign = TextAlign.Center)
