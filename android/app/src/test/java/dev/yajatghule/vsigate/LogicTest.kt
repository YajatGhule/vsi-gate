package dev.yajatghule.vsigate

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.LocalDate

class LogicTest {
    private fun event(id: Int, at: String, gate: String = "\"Main gate\"") =
        """{"id":$id,"direction":"in","source":"scan","at":"$at","gate":$gate}"""

    @Test
    fun parsesMeWithNullGateAndNoLastEvent() {
        val person = """{"id":1,"name":"Asha","phone":"+919000000001","code":"E1","category":"staff","department":"Lab","active":true}"""
        val me = parseMe(JSONObject("""{"person":$person,"inside":false,"last":null}"""))
        assertEquals(Person("Asha", "E1", "Lab"), me.person)
        assertNull(me.last)
        assertNull(parseEvent(JSONObject(event(1, "2026-12-31T04:00:00.000Z", "null"))).gate)
    }

    @Test
    fun parsesErrorsEvenWhenTheBodyIsNotJson() {
        assertEquals("too_soon", parseError(429, """{"error":"too_soon","message":"Wait"}""").code)
        assertEquals("server", parseError(502, "<html>").code)
    }

    @Test
    fun groupsByKolkataDayNotUtcDay() {
        // 18:30 UTC is midnight in Kolkata
        val json = """{"events":[${event(3, "2026-12-30T18:30:00Z")},${event(2, "2026-12-30T18:29:59Z")},${event(1, "2026-12-30T01:00:00Z")}]}"""
        val days = groupByDay(parseEvents(JSONObject(json)))
        assertEquals(listOf(LocalDate.of(2026, 12, 31), LocalDate.of(2026, 12, 30)), days.map { it.first })
        assertEquals(listOf(listOf(3L), listOf(2L, 1L)), days.map { d -> d.second.map { it.id } })
        assertEquals("Yesterday", dayText(days[1].first, days[0].first))
        assertEquals("12:00 AM", timeText(days[0].second[0].at))
    }

    @Test
    fun readsPhoneNumbersWithAnyPrefix() {
        listOf("9000000001", "09000000001", "919000000001", "+91 90000-00001")
            .forEach { assertEquals(it, "9000000001", phoneDigits(it)) }
        // an extra key press on a number that starts with 91 must not eat its first digits
        assertEquals("9123456789", phoneDigits("91234567890"))
    }
}
