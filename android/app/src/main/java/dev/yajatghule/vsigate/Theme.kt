package dev.yajatghule.vsigate

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object Tone {
    val paper = Color(0xFFF6F6F2)
    val surface = Color(0xFFFFFFFF)
    val sunken = Color(0xFFECEDE7)
    val line = Color(0xFFDADCD3)
    val ink = Color(0xFF1B2030)
    val ink2 = Color(0xFF4E5566)
    val ink3 = Color(0xFF676D7C)
    val navy = Color(0xFF1F2B6C)
    val navyDark = Color(0xFF172154)
    val cane = Color(0xFF23610A)
    val caneSoft = Color(0xFFE6EFDF)
    val rust = Color(0xFF8F4312)
    val rustSoft = Color(0xFFF5E8DD)
    val error = Color(0xFFA3261E)
}

private val colors = lightColorScheme(
    primary = Tone.navy, onPrimary = Tone.surface,
    primaryContainer = Tone.sunken, onPrimaryContainer = Tone.ink,
    secondary = Tone.navy, onSecondary = Tone.surface,
    secondaryContainer = Tone.sunken, onSecondaryContainer = Tone.ink,
    tertiary = Tone.navy,
    background = Tone.paper, onBackground = Tone.ink,
    surface = Tone.paper, onSurface = Tone.ink,
    surfaceVariant = Tone.sunken, onSurfaceVariant = Tone.ink2,
    surfaceTint = Tone.surface,
    surfaceContainerLowest = Tone.surface, surfaceContainerLow = Tone.surface,
    surfaceContainer = Tone.surface, surfaceContainerHigh = Tone.surface,
    surfaceContainerHighest = Tone.sunken,
    outline = Tone.ink3, outlineVariant = Tone.line,
    error = Tone.error, onError = Tone.surface,
)

private val mukta = FontFamily(
    Font(R.font.mukta_regular, FontWeight.Normal),
    Font(R.font.mukta_medium, FontWeight.Medium),
    Font(R.font.mukta_semibold, FontWeight.SemiBold),
)

private fun style(size: Int, weight: FontWeight = FontWeight.Normal) = TextStyle(
    fontFamily = mukta, fontSize = size.sp, lineHeight = (size * 1.45f).sp,
    fontWeight = weight, fontFeatureSettings = "tnum",
)

private val type = Typography(
    displayMedium = style(40, FontWeight.SemiBold),
    headlineMedium = style(28, FontWeight.SemiBold),
    headlineSmall = style(22, FontWeight.SemiBold),
    titleLarge = style(22, FontWeight.SemiBold),
    titleMedium = style(17, FontWeight.Medium),
    bodyLarge = style(17),
    bodyMedium = style(15),
    bodySmall = style(13),
    labelLarge = style(17, FontWeight.Medium),
    labelMedium = style(13, FontWeight.Medium),
)

@Composable
fun GateTheme(content: @Composable () -> Unit) = MaterialTheme(
    colorScheme = colors,
    typography = type,
    shapes = Shapes(
        extraSmall = RoundedCornerShape(8.dp), small = RoundedCornerShape(8.dp),
        medium = RoundedCornerShape(12.dp), large = RoundedCornerShape(12.dp),
        extraLarge = RoundedCornerShape(12.dp),
    ),
    content = content,
)
