package com.yassine.alarmcalendar.alarm

import android.content.Context

/**
 * Done on an alarm with a checklist opens the app on that list. The alarm screen leaves the alarm's event id here
 * and the app takes it when it comes to the front.
 */
object ChecklistRequest {
    private const val PREFS = "checklist-request"
    private const val KEY = "checklist_event"
    private const val KEY_AT = "checklist_event_at"

    /**
     * A request older than this is stale: the person opened the app for something else. Long enough to unlock the
     * phone later or answer another ringing alarm first.
     */
    private const val FRESH_MS = 15 * 60 * 1000L

    /** Item lines of the notes, as parseChecklist in packages/core reads them. */
    private val ITEM = Regex("""^\s*(?:- |\[[ xX]?]\s*)(.*\S)\s*$""")

    fun itemsOf(notes: String?): List<String> =
        notes?.lineSequence()?.mapNotNull { ITEM.find(it)?.groupValues?.get(1) }?.toList() ?: emptyList()

    // Device-protected: the alarm screen can be up before the first unlock, when credential storage is closed.
    private fun prefs(context: Context) =
        context.createDeviceProtectedStorageContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun put(context: Context, eventId: String) {
        prefs(context).edit()
            .putString(KEY, eventId).putLong(KEY_AT, System.currentTimeMillis()).apply()
    }

    fun take(context: Context): String? {
        val prefs = prefs(context)
        val eventId = prefs.getString(KEY, null) ?: return null
        val at = prefs.getLong(KEY_AT, 0L)
        prefs.edit().remove(KEY).remove(KEY_AT).apply()
        return if (System.currentTimeMillis() - at <= FRESH_MS) eventId else null
    }
}
