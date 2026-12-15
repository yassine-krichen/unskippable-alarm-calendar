package com.yassine.alarmcalendar.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.widget.RemoteViews
import com.yassine.alarmcalendar.MainActivity
import com.yassine.alarmcalendar.R
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONArray

/**
 * Home screen: today's weather as what to do about it. It does no network of its own: the app hands it one line
 * set per forecast day (WeatherWidget.store) and it shows the one for today, so it stays right for as long as
 * the forecast reaches and says to open the app after that.
 */
class WeatherWidget : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, views(context))
    }

    companion object {
        private const val PREFS = "weather-widget"
        private const val KEY = "days"

        /** `days` is a JSON array of `{ day: "yyyy-MM-dd", top, headline, tip }`. */
        fun store(context: Context, days: JSONArray) {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, days.toString()).apply()
            val manager = AppWidgetManager.getInstance(context)
            val views = views(context)
            for (id in manager.getAppWidgetIds(ComponentName(context, WeatherWidget::class.java))) {
                manager.updateAppWidget(id, views)
            }
        }

        private fun views(context: Context): RemoteViews {
            val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
            val stored = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)
            val days = stored?.let { runCatching { JSONArray(it) }.getOrNull() }
            val entry = days?.let { array ->
                (0 until array.length()).mapNotNull(array::optJSONObject).firstOrNull { it.optString("day") == today }
            }
            return RemoteViews(context.packageName, R.layout.widget_weather).apply {
                setTextViewText(R.id.widget_top, entry?.optString("top") ?: "Weather")
                setTextViewText(R.id.widget_headline, entry?.optString("headline") ?: "Open Alarm Calendar to refresh")
                setTextViewText(R.id.widget_tip, entry?.optString("tip") ?: "")
                setOnClickPendingIntent(
                    R.id.widget_root,
                    PendingIntent.getActivity(
                        context,
                        0,
                        Intent(context, MainActivity::class.java),
                        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                    ),
                )
            }
        }
    }
}
