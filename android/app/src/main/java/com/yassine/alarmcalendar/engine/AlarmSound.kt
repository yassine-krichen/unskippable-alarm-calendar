package com.yassine.alarmcalendar.engine

/**
 * How an alarm sounds: the Kotlin side of packages/core/src/alarm-sound.ts. test-vectors/alarm-sound.json pins the
 * two to each other.
 */
object AlarmSound {
    /** Files in the web app's sounds folder, copied into the assets by `cap sync`. */
    val BUNDLED: Set<String> = setOf("dawn", "harbor", "lantern", "meadow", "bell", "chime", "pulse")
    const val DEFAULT = "dawn"
    /** While a choice is open on the alarm screen the alarm is silent for at most this long. */
    const val DECISION_SILENCE_MS = 60_000L

    private const val HARD_FROM = 0.3
    private const val HARD_OVER_MS = 30_000.0
    private const val GENTLE_FROM = 0.12
    private const val GENTLE_OVER_MS = 60_000.0

    /** Player volume (0 to 1) `elapsedMs` after the sound started: it rises in a straight line to full. */
    fun volumeAt(level: String?, elapsedMs: Long): Double {
        val gentle = level == Level.NORMAL || level == Level.SOFT
        val from = if (gentle) GENTLE_FROM else HARD_FROM
        val overMs = if (gentle) GENTLE_OVER_MS else HARD_OVER_MS
        if (elapsedMs <= 0) return from
        return minOf(1.0, from + (1 - from) * elapsedMs / overMs)
    }
}

/** Alarm levels as they travel in the schedule. Null (an older push) is treated as [HARD]: it always rings. */
object Level {
    const val HARD = "hard"
    const val NORMAL = "normal"
    const val SOFT = "soft"
    val ALL = setOf(HARD, NORMAL, SOFT)
}
