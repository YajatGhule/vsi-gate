package dev.yajatghule.vsigate

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleResumeEffect
import java.time.LocalDate

@Composable
fun HomeScreen(model: AppModel) {
    LifecycleResumeEffect(Unit) {
        model.refresh()
        onPauseOrDispose {}
    }
    var menu by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf(false) }
    Page(actions = {
        Box {
            IconButton({ menu = true }) { Icon(painterResource(R.drawable.ic_more), "Menu", tint = Tone.surface) }
            DropdownMenu(menu, { menu = false }) {
                DropdownMenuItem({ Text("Sign out") }, { menu = false; confirm = true })
            }
        }
    }) {
        val me = model.me
        if (me == null) {
            Form {
                if (model.error == null) Text("Loading", color = Tone.ink2)
                else {
                    ErrorText(model.error)
                    MainButton("Try again", model::refresh)
                }
            }
        } else {
            val today = LocalDate.now(KOLKATA)
            LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(16.dp)) {
                item {
                    Column(Modifier.padding(bottom = 16.dp)) {
                        Text(me.person.name, style = MaterialTheme.typography.titleLarge)
                        Text(
                            listOf(me.person.code, me.person.department).filter { it.isNotBlank() }.joinToString(", "),
                            color = Tone.ink2,
                        )
                    }
                    Status(me, today)
                    model.error?.let {
                        Spacer(Modifier.height(12.dp))
                        ErrorText(it)
                        LinkButton("Try again", model::refresh)
                    }
                    Spacer(Modifier.height(24.dp))
                    Text("Recent", Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
                    if (model.events.isEmpty()) Text("Your entries and exits will show here", color = Tone.ink3)
                }
                groupByDay(model.events).forEach { (day, events) ->
                    item(key = day.toString()) {
                        Text(
                            dayText(day, today),
                            Modifier.padding(top = 16.dp, bottom = 4.dp).semantics { heading() },
                            color = Tone.ink3,
                            style = MaterialTheme.typography.bodySmall,
                        )
                    }
                    itemsIndexed(events, key = { _, e -> e.id }) { i, e -> JointRow(e, i == 0, i == events.lastIndex) }
                }
            }
            HorizontalDivider(color = Tone.line)
            Box(Modifier.padding(16.dp)) {
                MainButton(
                    if (me.inside) "Scan to exit" else "Scan to enter",
                    { model.go(Screen.Scan) },
                    icon = R.drawable.ic_scan,
                )
            }
        }
    }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { Text("Sign out?") },
        text = { Text("You will need a new code to sign in again") },
        confirmButton = { TextButton({ confirm = false; model.signOut() }) { Text("Sign out") } },
        dismissButton = { TextButton({ confirm = false }) { Text("Cancel") } },
    )
}

@Composable
private fun Status(me: Me, today: LocalDate) = Card(
    Modifier.fillMaxWidth(),
    shape = MaterialTheme.shapes.medium,
    colors = CardDefaults.cardColors(containerColor = Tone.surface),
    border = BorderStroke(1.dp, Tone.line),
) {
    Column(Modifier.padding(16.dp).semantics(mergeDescendants = true) {}) {
        Text(
            if (me.inside) "Inside" else "Outside",
            color = if (me.inside) Tone.cane else Tone.rust,
            style = MaterialTheme.typography.headlineMedium,
        )
        val last = me.last
        Text(
            if (last == null) "No entries recorded yet"
            else {
                val day = dayText(last.at.atZone(KOLKATA).toLocalDate(), today)
                    .let { if (it == "Today" || it == "Yesterday") it.lowercase() else "on $it" }
                "Since ${timeText(last.at)} $day, ${place(last)}"
            },
            color = Tone.ink2,
        )
    }
}

fun place(e: Event) = when {
    e.byAdmin -> "marked by admin"
    e.gate != null -> "at ${e.gate}"
    else -> "gate not recorded"
}

/** One event on the cane-joint line: a stalk with a short node for each entry or exit. */
@Composable
private fun JointRow(e: Event, first: Boolean, last: Boolean) {
    val tone = if (e.entry) Tone.cane else Tone.rust
    Column(
        Modifier.fillMaxWidth()
            .drawBehind {
                val x = 10.dp.toPx()
                // the node sits level with the first line of text at any font scale
                val y = 8.dp.toPx() + 12.5f * density * fontScale
                drawLine(Tone.line, Offset(x, if (first) y else 0f), Offset(x, if (last) y else size.height), 3.dp.toPx())
                drawRoundRect(
                    tone, Offset(x - 8.dp.toPx(), y - 2.dp.toPx()),
                    Size(16.dp.toPx(), 4.dp.toPx()), CornerRadius(2.dp.toPx()),
                )
            }
            .padding(start = 32.dp, top = 8.dp, bottom = 8.dp)
            .semantics(mergeDescendants = true) {},
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(if (e.entry) "Entry" else "Exit", color = tone, style = MaterialTheme.typography.titleMedium)
            Text(timeText(e.at), style = MaterialTheme.typography.titleMedium)
        }
        Text(place(e).replaceFirstChar { it.uppercase() }.removePrefix("At "), color = Tone.ink3, style = MaterialTheme.typography.bodyMedium)
    }
}
