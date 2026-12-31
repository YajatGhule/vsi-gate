package dev.yajatghule.vsigate

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

val KOLKATA: ZoneId = ZoneId.of("Asia/Kolkata")
private val TIME = DateTimeFormatter.ofPattern("h:mm a", Locale.US)
private val DAY = DateTimeFormatter.ofPattern("EEE, d MMM", Locale.US)

fun timeText(at: Instant): String = TIME.format(at.atZone(KOLKATA))

fun dayText(day: LocalDate, today: LocalDate): String = when (day) {
    today -> "Today"
    today.minusDays(1) -> "Yesterday"
    else -> DAY.format(day)
}

/** Keeps the server's newest-first order, split by Kolkata calendar day. */
fun groupByDay(events: List<Event>): List<Pair<LocalDate, List<Event>>> =
    events.groupBy { it.at.atZone(KOLKATA).toLocalDate() }.toList()

/** Digits of the 10 digit number from typed or pasted text with an optional 0 or 91 prefix. */
fun phoneDigits(input: String): String {
    val d = input.filter { it in '0'..'9' }
    val local = when {
        input.trim().startsWith("+91") -> d.drop(2)
        d.length >= 12 && d.startsWith("91") -> d.drop(2)
        d.startsWith("0") -> d.drop(1)
        else -> d
    }
    return local.take(10)
}
