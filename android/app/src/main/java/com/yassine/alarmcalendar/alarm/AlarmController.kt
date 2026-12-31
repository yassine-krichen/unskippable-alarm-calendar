package com.yassine.alarmcalendar.alarm

import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat
import com.yassine.alarmcalendar.engine.EngineCore

/**
 * What happens after anything that can change the engine: schedule the next wake-up, make the foreground service
 * match the alarms that are ringing, and keep the horizon notice current. Every path that rings goes through an
 * AlarmManager alarm (even "ring now" after a reboot is an alarm in the past), because an alarm-clock alarm is what
 * lets the app start its foreground service from the background.
 */
object AlarmController {
    private const val SERVICE_RETRY_MS = 10_000L

    /** The alarm for the soonest due instant went off. */
    fun onAlarmFired(context: Context) {
        AlarmHost.runtime(context).evaluate()
        afterChange(context)
    }

    /** Boot, app update, clock or zone change: nothing rings here, the next alarm is only (re)scheduled. */
    fun reschedule(context: Context) {
        val runtime = AlarmHost.runtime(context)
        AlarmScheduler.scheduleNext(context, runtime.nextTriggerAt())
        updateHorizon(context)
    }

    fun afterChange(context: Context) {
        val runtime = AlarmHost.runtime(context)
        AlarmScheduler.scheduleNext(context, runtime.nextTriggerAt())
        updateHorizon(context)
        syncService(context)
        try {
            Notifications.syncWaiting(context, runtime.waiting(), runtime.takeUnannounced(), runtime.settings()?.hideDetails == true)
        } catch (e: Exception) {
            // Quiet notices only: they must never take the process down while an alarm rings.
            AlarmHost.log("notifications.waiting_failed", mapOf("error" to e.javaClass.simpleName))
        }
    }

    fun done(context: Context, occurrenceId: String) {
        AlarmHost.runtime(context).done(occurrenceId)
        afterChange(context)
    }

    fun snooze(context: Context, occurrenceId: String) {
        AlarmHost.runtime(context).snooze(occurrenceId)
        afterChange(context)
    }

    /** "I can't do it", with the reason. */
    fun skip(context: Context, occurrenceId: String, reason: String, note: String?) {
        AlarmHost.runtime(context).skip(occurrenceId, reason, note)
        afterChange(context)
    }

    /** Later on a prayer with a window: ring again after `minutes` (not a snooze). */
    fun later(context: Context, occurrenceId: String, minutes: Int) {
        AlarmHost.runtime(context).later(occurrenceId, minutes)
        afterChange(context)
    }

    /** Can't now on a prayer with a window: quiet until the last call, or give the prayer up once it is that late. */
    fun cantNow(context: Context, occurrenceId: String, shown: String) {
        AlarmHost.runtime(context).cantNow(occurrenceId, shown)
        afterChange(context)
    }

    /** The alarm's minimum version was done: counts as partly done. */
    fun doneMinimum(context: Context, occurrenceId: String) {
        AlarmHost.runtime(context).doneMinimum(occurrenceId)
        afterChange(context)
    }

    /** A choice opened on the alarm screen (silence for up to a minute) or was left again (sound from the quiet start). */
    fun deciding(context: Context, occurrenceId: String, open: Boolean) {
        AlarmHost.runtime(context).deciding(occurrenceId, open)
        afterChange(context)
    }

    fun startFocus(context: Context, minutes: Int?): Boolean = AlarmHost.runtime(context).startFocus(minutes).also { afterChange(context) }

    fun stopFocus(context: Context) {
        AlarmHost.runtime(context).stopFocus()
        afterChange(context)
    }

    /** Answers a waiting item (`kind`: done, skip or move). False when it is no longer waiting. */
    fun answerWaiting(context: Context, occurrenceId: String, kind: String, minutes: Int): Boolean {
        val runtime = AlarmHost.runtime(context)
        val answered = when (kind) {
            "done" -> runtime.answerWaitingDone(occurrenceId)
            "skip" -> runtime.answerWaitingSkip(occurrenceId)
            "move" -> runtime.answerWaitingMove(occurrenceId, minutes)
            else -> false
        }
        afterChange(context)
        return answered
    }

    /** The alarm screen went away without Done or Snooze: ring again after the refire delay. */
    fun windowClosed(context: Context, occurrenceId: String) {
        AlarmHost.runtime(context).windowClosed(occurrenceId)
        afterChange(context)
    }

    fun updateHorizon(context: Context) {
        val runtime = AlarmHost.runtime(context)
        if (runtime.takeHorizonNotice()) {
            Notifications.horizonNotice(context, runtime.horizonEndMs(), runtime.settings()?.timezone ?: "UTC")
        } else {
            // The app pushed a longer list (opening it from this very notice does): the notice is stale, take it down.
            val horizonEnd = runtime.horizonEndMs()
            if (horizonEnd != null && horizonEnd - System.currentTimeMillis() >= EngineCore.HORIZON_WARNING_MS) {
                Notifications.clearHorizonNotice(context)
            }
        }
        AlarmScheduler.scheduleHorizonCheck(context, runtime.nextHorizonCheckAt())
    }

    /** The alarm screen, if anything rings. Called when the app is opened (MainActivity.onResume): the way back to a ringing alarm. */
    @JvmStatic
    fun showIfRinging(context: Context) {
        if (AlarmHost.runtime(context).activeRinging().isEmpty()) return
        try {
            context.startActivity(AlarmActivity.intent(context))
        } catch (e: Exception) {
            AlarmHost.log("activity.show_failed", mapOf("error" to e.javaClass.simpleName))
        }
    }

    /** Try again shortly, without pushing back anything the engine wants sooner. */
    fun scheduleRetry(context: Context) {
        val soon = System.currentTimeMillis() + SERVICE_RETRY_MS
        AlarmScheduler.scheduleNext(context, minOf(soon, AlarmHost.runtime(context).nextTriggerAt() ?: soon))
    }

    private fun syncService(context: Context) {
        val running = AlarmService.instance
        if (running != null) {
            // The service decides what to show and whether to stop; this is true for a new alarm and for a Done.
            running.requestSync()
            return
        }
        if (AlarmHost.runtime(context).activeRinging().isEmpty()) return
        try {
            ContextCompat.startForegroundService(context, Intent(context, AlarmService::class.java).setAction(AlarmService.ACTION_SYNC))
        } catch (e: Exception) {
            // Not allowed to start it right now. The alarm must not be lost: try again shortly.
            AlarmHost.log("service.start_failed", mapOf("error" to e.javaClass.simpleName))
            scheduleRetry(context)
        }
    }
}
