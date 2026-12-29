package com.t3tools.t3code.wear

import android.content.Context
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** Reads replies aloud with the watch's own text-to-speech engine. */
class ReplySpeaker(context: Context) {
    var speaking by mutableStateOf(false)
        private set
    private var ready = false
    private var pending: String? = null
    private val engine: TextToSpeech = TextToSpeech(context) { status -> onReady(status) }

    init {
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) { speaking = true }
            override fun onDone(utteranceId: String?) { speaking = false }
            override fun onStop(utteranceId: String?, interrupted: Boolean) { speaking = false }
            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) { speaking = false }
        })
    }

    private fun onReady(status: Int) {
        ready = status == TextToSpeech.SUCCESS
        pending?.let { pending = null; speak(it) }
    }

    fun speak(text: String) {
        val spoken = speakable(text)
        if (spoken.isEmpty()) return
        if (!ready) { pending = text; return }
        engine.speak(spoken, TextToSpeech.QUEUE_FLUSH, null, "reply")
    }

    fun stop() {
        pending = null
        engine.stop()
        speaking = false
    }

    fun close() = engine.shutdown()
}

/** Drops markdown that sounds wrong aloud and keeps within the engine's input limit. */
internal fun speakable(text: String): String = text
    .replace(Regex("```.*?(```|$)", RegexOption.DOT_MATCHES_ALL), " Code is on screen. ")
    .replace(Regex("!?\\[([^\\]]*)]\\([^)]*\\)"), "$1")
    .replace(Regex("https?://\\S+"), "link")
    .replace(Regex("(?m)^\\s*(#{1,6}|[-*+]|>)\\s+"), "")
    .replace(Regex("[*`|]|__"), "")
    .replace(Regex("\\s+"), " ")
    .trim()
    .take(3900)

internal fun latestReply(items: List<ChatItem>): ChatMessage? =
    items.lastOrNull { it is ChatMessage && !it.fromUser } as ChatMessage?
