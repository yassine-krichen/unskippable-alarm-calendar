package com.yassine.alarmcalendar.engine

import java.io.File
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test

/** The sound rules of packages/core/test-vectors/alarm-sound.json, which core checks too. */
class AlarmSoundTest {
    private val vectors = JSONObject(File("../../packages/core/test-vectors/alarm-sound.json").readText())

    @Test
    fun bundlesTheSameSoundsWithTheSameDefault() {
        val sounds = vectors.getJSONArray("sounds")
        assertEquals((0 until sounds.length()).map(sounds::getString).toSet(), AlarmSound.BUNDLED)
        assertEquals(vectors.getString("default"), AlarmSound.DEFAULT)
        assertEquals(vectors.getLong("decisionSilenceMs"), AlarmSound.DECISION_SILENCE_MS)
    }

    @Test
    fun rampsLikeTheDesktop() {
        val rows = vectors.getJSONArray("volume")
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            assertEquals(row.toString(), row.getDouble("volume"), AlarmSound.volumeAt(row.getString("level"), row.getLong("elapsedMs")), 1e-9)
        }
    }
}
