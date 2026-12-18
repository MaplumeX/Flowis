package com.flowis.focusservice

import android.app.NotificationManager
import android.content.Context
import android.util.Log

/**
 * Manages session-scoped Android Do Not Disturb (INTERRUPTION_FILTER_PRIORITY).
 * Persisting ownership and the prior filter in SharedPreferences prevents Flowis from
 * disabling a user's preexisting DND or leaving DND stuck enabled after a process kill.
 * See ADR 2026-12-18-immersive-focus-mode-and-dnd.
 */
object FocusDndManager {
    private const val TAG = "FocusDndManager"
    private const val PREFS_NAME = "flowis_focus_dnd"
    private const val KEY_MANAGED = "dnd_managed_by_flowis"
    private const val KEY_PREVIOUS_FILTER = "dnd_previous_filter"

    private val lock = Any()

    fun isPolicyAccessGranted(context: Context): Boolean {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return false
        return runCatching { nm.isNotificationPolicyAccessGranted }.getOrDefault(false)
    }

    fun isManagedByFlowis(context: Context): Boolean {
        val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        return prefs.getBoolean(KEY_MANAGED, false)
    }

    fun applyFocusDnd(context: Context, enabled: Boolean) {
        if (!enabled) {
            restoreIfManaged(context)
            return
        }

        synchronized(lock) {
            val appCtx = context.applicationContext
            val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return

            if (!isPolicyAccessGranted(appCtx)) {
                prefs.edit()
                    .putBoolean(KEY_MANAGED, false)
                    .remove(KEY_PREVIOUS_FILTER)
                    .apply()
                return
            }

            if (prefs.getBoolean(KEY_MANAGED, false)) {
                return
            }

            val currentFilter = runCatching { nm.currentInterruptionFilter }
                .getOrDefault(NotificationManager.INTERRUPTION_FILTER_UNKNOWN)

            // Only take ownership when notifications were previously unrestricted so finishing
            // a session never turns off a user's preexisting system DND.
            if (currentFilter != NotificationManager.INTERRUPTION_FILTER_ALL) {
                prefs.edit()
                    .putBoolean(KEY_MANAGED, false)
                    .remove(KEY_PREVIOUS_FILTER)
                    .apply()
                return
            }

            prefs.edit()
                .putBoolean(KEY_MANAGED, true)
                .putInt(KEY_PREVIOUS_FILTER, currentFilter)
                .apply()

            runCatching {
                nm.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
            }.onFailure { err ->
                Log.w(TAG, "Failed to enable priority DND", err)
                prefs.edit()
                    .putBoolean(KEY_MANAGED, false)
                    .remove(KEY_PREVIOUS_FILTER)
                    .apply()
            }
        }
    }

    fun restoreIfManaged(context: Context) {
        synchronized(lock) {
            val appCtx = context.applicationContext
            val prefs = appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            if (!prefs.getBoolean(KEY_MANAGED, false)) {
                return
            }

            val previousFilter = prefs.getInt(
                KEY_PREVIOUS_FILTER,
                NotificationManager.INTERRUPTION_FILTER_ALL
            )
            prefs.edit()
                .putBoolean(KEY_MANAGED, false)
                .remove(KEY_PREVIOUS_FILTER)
                .apply()

            if (!isPolicyAccessGranted(appCtx)) {
                return
            }

            val nm = appCtx.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return
            runCatching {
                nm.setInterruptionFilter(previousFilter)
            }.onFailure { err ->
                Log.w(TAG, "Failed to restore previous DND filter", err)
            }
        }
    }
}
