package dev.yajatghule.vsigate

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleResumeEffect
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory

@Composable
fun ScanScreen(model: AppModel) = Page(onBack = { model.go(Screen.Home) }) {
    val context = LocalContext.current
    fun allowed() = context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
    var granted by remember { mutableStateOf(allowed()) }
    var asked by rememberSaveable { mutableStateOf(false) }
    var blocked by rememberSaveable { mutableStateOf(false) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        granted = ok
        // no rationale after a refusal means Android will not show the prompt again
        blocked = !ok && !(context as Activity).shouldShowRequestPermissionRationale(Manifest.permission.CAMERA)
    }
    // the answer can change while the app is in Settings
    LifecycleResumeEffect(Unit) {
        granted = allowed()
        onPauseOrDispose {}
    }
    LaunchedEffect(Unit) {
        if (!granted && !asked) {
            asked = true
            ask.launch(Manifest.permission.CAMERA)
        }
    }

    if (!granted) {
        Form {
            Title("Allow the camera")
            Text("The camera is used only to read the QR on the gate screen. No photo is saved", color = Tone.ink2)
            if (blocked) {
                Text("Camera access is turned off. Turn it on under Permissions in app settings", color = Tone.ink2)
                MainButton("Open app settings", {
                    context.startActivity(
                        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
                    )
                })
            } else {
                MainButton("Allow camera", { ask.launch(Manifest.permission.CAMERA) })
            }
        }
    } else {
        var wrong by remember { mutableStateOf(false) }
        Box(Modifier.weight(1f).fillMaxWidth().clipToBounds()) {
            Camera { text ->
                if (text.startsWith("VSI-")) model.scan(text) else wrong = true
            }
            Brackets()
        }
        Text(
            when {
                model.busy -> "Checking the code"
                wrong -> "That is not a gate QR. Point at the QR on the gate screen"
                else -> "Point the camera at the QR on the gate screen"
            },
            Modifier.fillMaxWidth().padding(24.dp).semantics { liveRegion = LiveRegionMode.Polite },
            style = MaterialTheme.typography.titleMedium,
        )
        if (model.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    }
}

/** Four corners around the area the scanner reads, which is the middle 80% of the shorter side. */
@Composable
private fun Brackets() = Canvas(Modifier.fillMaxSize()) {
    val half = size.minDimension * 0.4f
    val arm = 40.dp.toPx()
    val corners = Path()
    for (x in listOf(-1f, 1f)) for (y in listOf(-1f, 1f)) {
        val corner = center + Offset(x * half, y * half)
        corners.moveTo(corner.x, corner.y - y * arm)
        corners.lineTo(corner.x, corner.y)
        corners.lineTo(corner.x - x * arm, corner.y)
    }
    // the dark edge keeps the white corners visible over a white gate screen
    drawPath(corners, Tone.navy, style = Stroke(8.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
    drawPath(corners, Color.White, style = Stroke(4.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
}

@Composable
private fun Camera(onText: (String) -> Unit) {
    val context = LocalContext.current
    val latest by rememberUpdatedState(onText)
    val view = remember {
        BarcodeView(context).apply {
            decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
            decodeContinuous { latest(it.text) }
        }
    }
    LifecycleResumeEffect(view) {
        view.resume()
        onPauseOrDispose { view.pause() }
    }
    AndroidView({ view }, Modifier.fillMaxSize().semantics { contentDescription = "Camera view" })
}
