package com.yassine.alarmcalendar.lock

import android.os.Build
import android.view.WindowManager
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.yassine.alarmcalendar.alarm.AlarmHost

/**
 * The phone's side of the app lock: the system fingerprint or face prompt, and keeping the app out of the recent apps
 * preview. The lock itself (the PIN, when it locks) is the web layer's. It is a privacy screen (docs/lock.md), so any
 * biometric the phone trusts enough for its own lock screen will do, not only the strong ones.
 *
 * Nothing here touches the alarms: they ring in AlarmActivity, which has no lock.
 */
@CapacitorPlugin(name = "AppLock")
class AppLockPlugin : Plugin() {
    private var privateOn = false

    /** `{ ready }`: whether a fingerprint or face is set up and usable now. */
    @PluginMethod
    fun isBiometricReady(call: PluginCall) {
        val state = BiometricManager.from(context).canAuthenticate(BIOMETRIC_WEAK)
        call.resolve(JSObject().put("ready", state == BiometricManager.BIOMETRIC_SUCCESS))
    }

    /** Shows the prompt. `{ ok }` once it is over: true only when the person was recognised. */
    @PluginMethod
    fun authenticate(call: PluginCall) {
        activity.runOnUiThread {
            if (activity.isFinishing || activity.isDestroyed) {
                call.resolve(JSObject().put("ok", false))
                return@runOnUiThread
            }
            try {
                val prompt = BiometricPrompt(
                    activity,
                    ContextCompat.getMainExecutor(activity),
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) =
                            call.resolve(JSObject().put("ok", true))

                        // Cancelled, "Use PIN", locked out or no sensor. A finger that is not recognised is not an end:
                        // the prompt stays up for another try.
                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) =
                            call.resolve(JSObject().put("ok", false))
                    }
                )
                prompt.authenticate(
                    BiometricPrompt.PromptInfo.Builder()
                        .setTitle("Unlock Alarm Calendar")
                        .setNegativeButtonText("Use PIN")
                        .setAllowedAuthenticators(BIOMETRIC_WEAK)
                        .setConfirmationRequired(false)
                        .build()
                )
            } catch (e: Exception) {
                AlarmHost.log("lock.prompt_failed", mapOf("error" to e.javaClass.simpleName))
                call.resolve(JSObject().put("ok", false))
            }
        }
    }

    /** `{ on }`. From Android 13 only the recents preview is blanked; before that the window is secure while it is away. */
    @PluginMethod
    fun setPrivate(call: PluginCall) {
        val on = call.getBoolean("on", false) ?: false
        activity.runOnUiThread {
            privateOn = on
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) activity.setRecentsScreenshotEnabled(!on)
            call.resolve()
        }
    }

    // The preview is taken as the app goes to the back. Only then, so screenshots inside the app still work.
    override fun handleOnPause() {
        if (privateOn && Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
        super.handleOnPause()
    }

    override fun handleOnResume() {
        super.handleOnResume()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }
}
