package com.yassine.alarmcalendar.alarm

/**
 * Why an alarm was not done. The same ids and labels as MISS_REASONS in packages/core/src/misses.ts (a test there
 * compares the two): the app sums them up by id.
 */
object MissReasons {
    class Reason(val id: String, val label: String, val audience: String)

    val ALL = listOf(
        Reason("janaba", "Janaba", "prayer"),
        Reason("no_place", "No place to pray", "prayer"),
        Reason("work", "Work", "all"),
        Reason("exam", "Exam or class", "all"),
        Reason("traffic", "Stuck in traffic", "all"),
        Reason("outside", "Out, not at home", "all"),
        Reason("asleep", "Was asleep", "all"),
        Reason("sick", "Sick or in pain", "all"),
        Reason("tired", "Too tired", "task"),
        Reason("no_time", "Ran out of time", "task"),
        Reason("not_motivated", "Didn't feel like it", "task"),
        Reason("forgot", "Forgot", "all"),
        Reason("other", "Other", "all"),
    )

    fun forAlarm(isPrayer: Boolean): List<Reason> =
        ALL.filter { it.audience == "all" || it.audience == (if (isPrayer) "prayer" else "task") }
}
