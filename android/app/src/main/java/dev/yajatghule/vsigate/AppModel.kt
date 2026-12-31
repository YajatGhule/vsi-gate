package dev.yajatghule.vsigate

import android.app.Application
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

enum class Screen { Phone, Code, Home, Scan, Result }

sealed interface Outcome {
    data class Done(val event: Event) : Outcome
    data class Failed(val error: ApiError) : Outcome
}

class AppModel(app: Application, private val saved: SavedStateHandle) : AndroidViewModel(app) {
    private val tokens = TokenStore(app)
    private var token = tokens.read()

    var screen by mutableStateOf(startScreen())
        private set
    var phone by mutableStateOf(saved.get<String>("phone").orEmpty())
        private set
    var code by mutableStateOf("")
        private set
    var channel = saved.get<String>("channel").orEmpty()
        private set
    var resendAt by mutableStateOf(saved.get<Long>("resendAt") ?: 0L)
        private set
    var busy by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var me by mutableStateOf<Me?>(null)
        private set
    var events by mutableStateOf<List<Event>>(emptyList())
        private set
    var outcome by mutableStateOf<Outcome?>(null)
        private set
    private var refreshing: Job? = null

    // The result of a scan is not saved, so after process death it falls back to home
    private fun startScreen(): Screen {
        val last = saved.get<String>("screen")?.let(Screen::valueOf)
        return if (token != null) {
            if (last == Screen.Scan) Screen.Scan else Screen.Home
        } else {
            if (last == Screen.Code) Screen.Code else Screen.Phone
        }
    }

    fun go(to: Screen) {
        screen = to
        saved["screen"] = to.name
        error = null
    }

    fun typePhone(text: String) {
        phone = phoneDigits(text)
        saved["phone"] = phone
        error = null
    }

    fun typeCode(text: String) {
        code = text.filter { it in '0'..'9' }.take(6)
        error = null
    }

    fun requestCode() {
        if (phone.length != 10) {
            error = "Enter all 10 digits of your phone number"
            return
        }
        call({ http("/api/otp/request", body = JSONObject().put("phone", "+91$phone")) }) {
            channel = it.getString("channel")
            saved["channel"] = channel
            resendAt = System.currentTimeMillis() + 30_000
            saved["resendAt"] = resendAt
            code = ""
            go(Screen.Code)
        }
    }

    fun verify() {
        if (code.length != 6) {
            error = "Enter all 6 digits of the code"
            return
        }
        val body = JSONObject().put("phone", "+91$phone").put("code", code)
        call({ http("/api/otp/verify", body = body).getString("token") }) {
            tokens.write(it)
            token = it
            code = ""
            me = null
            events = emptyList()
            go(Screen.Home)
            refresh()
        }
    }

    fun refresh() {
        val t = token ?: return
        if (refreshing?.isActive == true) return
        refreshing = viewModelScope.launch {
            try {
                val (m, e) = withContext(Dispatchers.IO) {
                    parseMe(http("/api/me", t)) to parseEvents(http("/api/me/events", t))
                }
                if (t != token) return@launch
                me = m
                events = e
                error = null
            } catch (e: ApiError) {
                if (t != token) return@launch
                if (e.status == 401) expired() else error = e.message
            }
        }
    }

    fun scan(qr: String) {
        val t = token ?: return
        // the camera can deliver one more frame after the result is in and before it is torn down
        if (busy || screen != Screen.Scan) return
        busy = true
        viewModelScope.launch {
            outcome = try {
                val event = withContext(Dispatchers.IO) {
                    parseEvent(http("/api/scan", t, JSONObject().put("qr", qr)).getJSONObject("event"))
                }
                // show the new state at once even if the next refresh fails
                me = me?.copy(inside = event.entry, last = event)
                events = listOf(event) + events
                Outcome.Done(event)
            } catch (e: ApiError) {
                if (e.status == 401) {
                    busy = false
                    expired()
                    return@launch
                }
                Outcome.Failed(e)
            }
            busy = false
            // the person may have left the camera while the request was in flight
            if (screen == Screen.Scan) go(Screen.Result)
            refreshing?.cancel()
            refresh()
        }
    }

    fun signOut() {
        val t = token
        forget()
        go(Screen.Phone)
        if (t != null) viewModelScope.launch(Dispatchers.IO) {
            // best effort, the phone has already dropped the token
            runCatching { http("/api/logout", t, JSONObject()) }
        }
    }

    private fun expired() {
        forget()
        go(Screen.Phone)
        error = "You have been signed out. Sign in again"
    }

    private fun forget() {
        refreshing?.cancel()
        tokens.clear()
        token = null
        me = null
        events = emptyList()
        outcome = null
    }

    private fun <T> call(request: () -> T, done: (T) -> Unit) {
        if (busy) return
        busy = true
        error = null
        viewModelScope.launch {
            try {
                done(withContext(Dispatchers.IO) { request() })
            } catch (e: ApiError) {
                error = e.message
            } finally {
                busy = false
            }
        }
    }
}
