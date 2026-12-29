package com.t3tools.t3code.wear

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WatchUpdateTest {
    @Test
    fun `installs only a newer build that a tap approved`() {
        assertTrue(shouldInstall(installed = 1, staged = 2, approved = 2))
        assertFalse(shouldInstall(installed = 1, staged = 2, approved = 0))
        assertFalse(shouldInstall(installed = 1, staged = 3, approved = 2))
        assertFalse(shouldInstall(installed = 2, staged = 2, approved = 2))
        assertFalse(shouldInstall(installed = 1, staged = null, approved = 2))
    }

    @Test
    fun `reads the version and size a build arrives with`() {
        assertEquals(29_000_000L to 9_000_000L, parseApkPath("/t3code-update/apk/29000000/9000000"))
        assertNull(parseApkPath("/t3code-update/install"))
        assertNull(parseApkPath("/t3code-update/apk/latest/9"))
    }
}
