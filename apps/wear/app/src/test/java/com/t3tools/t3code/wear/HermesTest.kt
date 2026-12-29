package com.t3tools.t3code.wear

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class HermesTest {
    private fun row(id: String, title: String, agent: String, at: String) =
        ThreadRow(id, title, "", ThreadStatus.Idle, at, agent = agent)

    @Test
    fun prefersThePermanentChatOverNewerHermesThreads() {
        val rows = listOf(
            row("side", "Research flights", "hermes", "2026-12-29T12:00:00Z"),
            row("main", "Assistant", "hermes", "2026-12-28T12:00:00Z"),
            row("claude", "Hermes", "claudeAgent", "2026-12-29T13:00:00Z"),
        )
        assertEquals("main", hermesThread(rows)?.id)
        assertEquals("side", hermesThread(rows.filter { it.id != "main" })?.id)
        assertNull(hermesThread(rows.filter { it.agent != "hermes" }))
    }

    @Test
    fun readsMarkdownAsPlainSpeech() {
        assertEquals(
            "Done The build passed. See the log. Code is on screen.",
            speakable("## Done\n- The **build** passed.\n- See [the log](https://example.com/a).\n```sh\nls\n```"),
        )
    }
}
