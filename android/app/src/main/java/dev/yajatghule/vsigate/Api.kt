package dev.yajatghule.vsigate

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant

data class Person(val name: String, val code: String, val department: String)
data class Event(val id: Long, val entry: Boolean, val byAdmin: Boolean, val at: Instant, val gate: String?)
data class Me(val person: Person, val inside: Boolean, val last: Event?)

class ApiError(val code: String, override val message: String, val status: Int = 0) : Exception(message)

fun parsePerson(o: JSONObject) = Person(o.getString("name"), o.getString("code"), o.optText("department").orEmpty())

fun parseEvent(o: JSONObject) = Event(
    id = o.getLong("id"),
    entry = o.getString("direction") == "in",
    byAdmin = o.getString("source") == "admin",
    at = Instant.parse(o.getString("at")),
    gate = o.optText("gate"),
)

fun parseMe(o: JSONObject) = Me(
    parsePerson(o.getJSONObject("person")),
    o.getBoolean("inside"),
    o.optJSONObject("last")?.let(::parseEvent),
)

fun parseEvents(o: JSONObject): List<Event> =
    o.getJSONArray("events").let { a -> List(a.length()) { parseEvent(a.getJSONObject(it)) } }

fun parseError(status: Int, body: String): ApiError {
    val o = runCatching { JSONObject(body) }.getOrNull()
    return ApiError(
        o?.optText("error") ?: "server",
        o?.optText("message") ?: "The server could not do that. Try again",
        status,
    )
}

// optString turns JSON null into the string "null"
private fun JSONObject.optText(key: String): String? = if (isNull(key)) null else optString(key).ifEmpty { null }

/** Blocking. Call off the main thread. */
fun http(path: String, token: String? = null, body: JSONObject? = null): JSONObject {
    try {
        val c = URL(BuildConfig.API_URL + path).openConnection() as HttpURLConnection
        try {
            c.connectTimeout = 10_000
            c.readTimeout = 15_000
            c.instanceFollowRedirects = false
            token?.let { c.setRequestProperty("Authorization", "Bearer $it") }
            if (body != null) {
                val bytes = body.toString().toByteArray()
                c.requestMethod = "POST"
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                // streaming mode also stops the platform from silently sending a POST twice
                c.setFixedLengthStreamingMode(bytes.size)
                c.outputStream.use { it.write(bytes) }
            }
            val status = c.responseCode
            val stream = if (status < 400) c.inputStream else c.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status !in 200..299) throw parseError(status, text)
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        } finally {
            c.disconnect()
        }
    } catch (e: IOException) {
        throw ApiError("network", "Could not reach the server. Check your connection")
    } catch (e: org.json.JSONException) {
        throw ApiError("server", "The server sent a reply the app could not read")
    }
}
