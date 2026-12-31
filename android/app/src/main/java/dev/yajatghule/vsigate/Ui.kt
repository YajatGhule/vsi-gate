package dev.yajatghule.vsigate

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp

/** Navy signboard header, content, and an optional action bar that stays above the keyboard. */
@Composable
fun Page(
    onBack: (() -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(Modifier.fillMaxSize(), color = Tone.paper) {
        Column {
            Row(
                Modifier.fillMaxWidth().background(Tone.navy)
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal))
                    .heightIn(min = 56.dp).padding(horizontal = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (onBack != null) IconButton(onBack) {
                    Icon(painterResource(R.drawable.ic_back), "Back", tint = Tone.surface)
                }
                Text(
                    "VSI Gate",
                    Modifier.weight(1f).padding(start = if (onBack == null) 16.dp else 4.dp),
                    color = Tone.surface,
                    style = MaterialTheme.typography.titleLarge,
                )
                actions()
            }
            Column(
                Modifier.fillMaxSize()
                    .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)),
                content = content,
            )
        }
    }
}

/** A scrolling form, so large fonts and the keyboard never cut anything off. */
@Composable
fun Form(content: @Composable ColumnScope.() -> Unit) = Column(
    Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
    verticalArrangement = Arrangement.spacedBy(16.dp),
    content = content,
)

@Composable
fun Title(text: String) =
    Text(text, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineMedium)

@Composable
fun ErrorText(text: String?) {
    if (text != null) Text(
        text,
        Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        color = Tone.error,
        style = MaterialTheme.typography.bodyMedium,
    )
}

@Composable
fun MainButton(text: String, onClick: () -> Unit, busy: Boolean = false, icon: Int? = null) {
    Button(
        onClick,
        Modifier.fillMaxWidth().heightIn(min = 52.dp),
        enabled = !busy,
        shape = MaterialTheme.shapes.small,
    ) {
        if (icon != null && !busy) {
            Icon(painterResource(icon), null)
            Spacer(Modifier.width(8.dp))
        }
        Text(if (busy) "Please wait" else text, textAlign = TextAlign.Center)
    }
}

@Composable
fun LinkButton(text: String, onClick: () -> Unit, enabled: Boolean = true) {
    // no side padding, so the label starts on the same line as the text above it
    TextButton(
        onClick, Modifier.heightIn(min = 48.dp), enabled = enabled, shape = MaterialTheme.shapes.small,
        contentPadding = PaddingValues(vertical = 8.dp),
    ) {
        Text(text)
    }
}
