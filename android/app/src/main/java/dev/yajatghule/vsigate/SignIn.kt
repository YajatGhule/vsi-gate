package dev.yajatghule.vsigate

import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay

@Composable
fun PhoneScreen(model: AppModel) = Page {
    Form {
        Title("Sign in")
        Text("Use the phone number the admin added for you", color = Tone.ink2)
        NumberField(
            value = model.phone,
            onValue = model::typePhone,
            label = "Phone number",
            type = ContentType.PhoneNumberNational,
            prefix = "+91",
            isError = model.error != null,
            onDone = model::requestCode,
        )
        ErrorText(model.error)
        MainButton("Get code", model::requestCode, model.busy)
    }
}

@Composable
fun CodeScreen(model: AppModel) = Page(onBack = { model.go(Screen.Phone) }) {
    Form {
        Title("Enter the code")
        val number = "+91 ${model.phone.take(5)} ${model.phone.drop(5)}"
        Text(
            when (model.channel) {
                "whatsapp" -> "A 6 digit code was sent on WhatsApp to $number"
                "phone" -> "A 6 digit code was sent by SMS to $number"
                "email" -> "A 6 digit code was sent to the email saved for this number"
                else -> "Test mode: ask the admin for the code on the Test codes page"
            },
            color = Tone.ink2,
        )
        NumberField(
            value = model.code,
            onValue = model::typeCode,
            label = "6 digit code",
            type = ContentType.SmsOtpCode,
            isError = model.error != null,
            onDone = model::verify,
        )
        ErrorText(model.error)
        MainButton("Sign in", model::verify, model.busy)
        var wait by remember { mutableLongStateOf(0) }
        LaunchedEffect(model.resendAt) {
            do {
                wait = ((model.resendAt - System.currentTimeMillis() + 999) / 1000).coerceAtLeast(0)
                delay(250)
            } while (wait > 0)
        }
        LinkButton(if (wait > 0) "Resend code in $wait s" else "Resend code", model::requestCode, wait == 0L && !model.busy)
        LinkButton("Change number", { model.go(Screen.Phone) })
    }
}

@Composable
private fun NumberField(
    value: String,
    onValue: (String) -> Unit,
    label: String,
    type: ContentType,
    isError: Boolean,
    onDone: () -> Unit,
    prefix: String? = null,
) {
    // The cursor stays at the end after the text is filtered
    var field by remember { mutableStateOf(TextFieldValue(value, TextRange(value.length))) }
    if (field.text != value) field = TextFieldValue(value, TextRange(value.length))
    OutlinedTextField(
        value = field,
        onValueChange = {
            if (it.text == field.text) field = it else onValue(it.text)
        },
        modifier = Modifier.fillMaxWidth().semantics {
            contentType = type
            contentDescription = if (prefix != null) "$label, after plus 91" else label
        },
        label = { Text(label) },
        // leadingIcon stays visible while the field is empty, the prefix slot does not
        leadingIcon = prefix?.let { { Text(it, Modifier.padding(start = 16.dp), style = MaterialTheme.typography.titleLarge) } },
        textStyle = MaterialTheme.typography.titleLarge.copy(letterSpacing = 2.sp),
        singleLine = true,
        isError = isError,
        shape = MaterialTheme.shapes.small,
        keyboardOptions = KeyboardOptions(
            keyboardType = if (prefix != null) KeyboardType.Phone else KeyboardType.NumberPassword,
            imeAction = ImeAction.Done,
        ),
        keyboardActions = KeyboardActions(onDone = { onDone() }),
    )
}
