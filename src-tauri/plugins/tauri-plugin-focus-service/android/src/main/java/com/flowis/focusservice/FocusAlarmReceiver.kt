package com.flowis.focusservice

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.util.Log

/**
 * Wakes the device out of screen-off CPU sleep / Doze when the planned focus countdown
 * reaches zero so the single gentle cue and completion notification fire on time.
 */
class FocusAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != FocusForegroundService.ACTION_CUE_ALARM) return

        val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val wakeLock = pm?.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "Flowis:FocusCueWakeLock"
        )?.apply {
            setReferenceCounted(false)
            runCatching { acquire(6_000L) }
        }

        try {
            val startedAtMs = intent.getLongExtra(FocusForegroundService.EXTRA_STARTED_AT_MS, -1L)
            val cueMode = intent.getStringExtra(FocusForegroundService.EXTRA_CUE_MODE) ?: "sound_vibrate"
            val tagName = intent.getStringExtra(FocusForegroundService.EXTRA_TAG_NAME)
            Log.i(TAG, "Exact alarm fired for session=$startedAtMs cueMode=$cueMode")
            FocusForegroundService.fireCueOnce(context, cueMode, startedAtMs, tagName)
        } finally {
            // WakeLock auto-releases after timeout so MediaPlayer/Vibrator finish before sleep.
            if (wakeLock == null) {
                Log.w(TAG, "PowerManager unavailable when handling focus alarm")
            }
        }
    }

    companion object {
        private const val TAG = "FocusAlarmReceiver"
    }
}
