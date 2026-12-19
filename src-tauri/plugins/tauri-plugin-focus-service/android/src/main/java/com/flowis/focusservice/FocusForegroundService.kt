package com.flowis.focusservice

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import androidx.core.app.NotificationCompat
import kotlin.math.max

/**
 * Keeps the status bar timer updated while Android suspends the WebView and schedules
 * an exact wakeup alarm so the single gentle cue fires reliably even while screen-off.
 * See ADR 2026-12-18-flowis-core-and-overtime-engine.
 */
class FocusForegroundService : Service() {

    private val handler = Handler(Looper.getMainLooper())
    private var startedAtMs: Long = 0L
    private var plannedSec: Long = 1500L
    private var graceSec: Long = 30L
    private var pausedTotalMs: Long = 0L
    private var isPaused: Boolean = false
    private var pausedAtMs: Long = 0L
    private var tagName: String? = null
    private var cueMode: String = "sound_vibrate"
    private var cueFired: Boolean = false
    private var running: Boolean = false

    private val ticker = object : Runnable {
        override fun run() {
            if (!running) return
            refreshNotification()
            handler.postDelayed(this, 1000L)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        runningInstance = this
        ensureChannels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                running = false
                handler.removeCallbacks(ticker)
                cancelExactAlarm(this)
                cancelCueNotification(this)
                FocusDndManager.restoreIfManaged(this)
                activeStartedAtMs = -1L
                activeTagName = null
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_CUE_ALARM -> {
                val alarmStartedAtMs = intent.getLongExtra(EXTRA_STARTED_AT_MS, -1L)
                val alarmCueMode = intent.getStringExtra(EXTRA_CUE_MODE) ?: cueMode
                val alarmTagName = intent.getStringExtra(EXTRA_TAG_NAME) ?: tagName

                if (!running && alarmStartedAtMs > 0L) {
                    startedAtMs = alarmStartedAtMs
                    plannedSec = intent.getLongExtra(EXTRA_PLANNED_SEC, plannedSec)
                    graceSec = intent.getLongExtra(EXTRA_GRACE_SEC, graceSec)
                    pausedTotalMs = intent.getLongExtra(EXTRA_PAUSED_TOTAL_MS, 0L)
                    isPaused = false
                    pausedAtMs = 0L
                    tagName = alarmTagName
                    cueMode = alarmCueMode
                    activeStartedAtMs = startedAtMs
                    activeTagName = tagName
                }

                if (alarmStartedAtMs <= 0L && !running) {
                    startForegroundCompat(buildNotification())
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                    return START_NOT_STICKY
                }

                if (plannedSec <= 0L) {
                    Log.w(TAG, "Ignoring cue alarm for count-up session=$alarmStartedAtMs")
                    if (!running) {
                        startForegroundCompat(buildNotification())
                        stopForeground(STOP_FOREGROUND_REMOVE)
                        stopSelf()
                        return START_NOT_STICKY
                    }
                    return START_STICKY
                }

                cueFired = true
                startForegroundCompat(buildNotification())
                Log.i(TAG, "AlarmClock woke foreground service for session=$alarmStartedAtMs cueMode=$alarmCueMode")
                fireCueOnce(this, alarmCueMode, alarmStartedAtMs, alarmTagName)

                running = true
                handler.removeCallbacks(ticker)
                handler.postDelayed(ticker, 1000L)
            }
            ACTION_START, ACTION_UPDATE -> {
                startedAtMs = intent.getLongExtra(EXTRA_STARTED_AT_MS, System.currentTimeMillis())
                plannedSec = intent.getLongExtra(EXTRA_PLANNED_SEC, 1500L)
                graceSec = intent.getLongExtra(EXTRA_GRACE_SEC, 30L)
                pausedTotalMs = intent.getLongExtra(EXTRA_PAUSED_TOTAL_MS, 0L)
                isPaused = intent.getBooleanExtra(EXTRA_IS_PAUSED, false)
                pausedAtMs = intent.getLongExtra(EXTRA_PAUSED_AT_MS, 0L)
                tagName = intent.getStringExtra(EXTRA_TAG_NAME)
                cueMode = intent.getStringExtra(EXTRA_CUE_MODE) ?: "sound_vibrate"

                activeStartedAtMs = startedAtMs
                activeTagName = tagName

                if (intent.action == ACTION_START) {
                    cueFired = intent.getBooleanExtra(EXTRA_CUE_FIRED, false)
                    if (!cueFired) {
                        cancelCueNotification(this)
                    }
                } else {
                    cueFired = cueFired ||
                        intent.getBooleanExtra(EXTRA_CUE_FIRED, false) ||
                        lastFiredSessionStartedAtMs == startedAtMs
                }

                syncExactAlarm()

                startForegroundCompat(buildNotification())

                running = true
                handler.removeCallbacks(ticker)
                handler.postDelayed(ticker, 1000L)
            }
        }
        return START_STICKY
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    override fun onDestroy() {
        running = false
        handler.removeCallbacks(ticker)
        FocusDndManager.restoreIfManaged(this)
        if (runningInstance === this) {
            runningInstance = null
        }
        super.onDestroy()
    }

    private fun syncExactAlarm() {
        // Count-up sessions (plannedSec <= 0L) are open-ended and must never schedule end cues.
        // See ADR 2026-12-19-count-up-timer-mode.
        if (plannedSec <= 0L || isPaused || cueFired || lastFiredSessionStartedAtMs == startedAtMs) {
            cancelExactAlarm(this)
            return
        }
        val targetEndMs = startedAtMs + pausedTotalMs + plannedSec * 1000L
        val now = System.currentTimeMillis()
        if (targetEndMs <= now) {
            cancelExactAlarm(this)
            return
        }
        scheduleExactAlarm(
            context = this,
            triggerAtMs = targetEndMs,
            startedAtMs = startedAtMs,
            plannedSec = plannedSec,
            graceSec = graceSec,
            pausedTotalMs = pausedTotalMs,
            cueMode = cueMode,
            tagName = tagName
        )
    }

    private fun refreshNotification() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification())
    }

    private fun buildNotification(): Notification {
        val now = System.currentTimeMillis()
        val refMs = if (isPaused && pausedAtMs > 0L) pausedAtMs else now
        val rawSpan = max(0L, refMs - startedAtMs)
        val effectiveMs = max(0L, rawSpan - pausedTotalMs)
        val elapsedSec = effectiveMs / 1000L

        val isCountUp = plannedSec <= 0L
        if (!isCountUp && !isPaused && elapsedSec >= plannedSec && !cueFired) {
            cueFired = true
            cancelExactAlarm(this)
            fireCueOnce(this, cueMode, startedAtMs, tagName)
        }

        val tagSuffix = tagName?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""
        val inGraceWindow =
            !isCountUp && graceSec > 0L && elapsedSec >= plannedSec && elapsedSec < plannedSec + graceSec
        val graceRemainingSec = max(0L, plannedSec + graceSec - elapsedSec)
        val (title, body) = when {
            isCountUp && isPaused -> {
                "Flowis$tagSuffix" to "已暂停 · 已专注 ${formatClock(elapsedSec)}"
            }
            isCountUp -> {
                "正计时$tagSuffix" to "已专注 ${formatClock(elapsedSec)}"
            }
            isPaused -> {
                val label = when {
                    elapsedSec < plannedSec -> "已暂停 · 剩余 ${formatClock(plannedSec - elapsedSec)}"
                    inGraceWindow -> "已暂停 · 缓冲剩余 ${formatGraceClock(graceRemainingSec)}"
                    else -> "已暂停 · 心流 +${formatClock(elapsedSec - plannedSec)}"
                }
                "Flowis$tagSuffix" to label
            }
            elapsedSec < plannedSec -> {
                "专注中$tagSuffix" to "剩余 ${formatClock(plannedSec - elapsedSec)}"
            }
            inGraceWindow -> {
                "已达目标$tagSuffix" to "缓冲剩余 ${formatGraceClock(graceRemainingSec)} · 打开可按时结束"
            }
            else -> {
                "心流延续$tagSuffix" to "心流 +${formatClock(elapsedSec - plannedSec)}"
            }
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_flowis)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(buildLaunchPendingIntent(this))
            .build()
    }

    private fun formatClock(totalSeconds: Long): String {
        val safe = max(0L, totalSeconds)
        val hours = safe / 3600L
        val minutes = (safe % 3600L) / 60L
        val seconds = safe % 60L
        return if (hours > 0L) {
            String.format("%d:%02d:%02d", hours, minutes, seconds)
        } else {
            String.format("%02d:%02d", minutes, seconds)
        }
    }

    private fun formatGraceClock(totalSeconds: Long): String {
        val safe = max(0L, totalSeconds)
        return if (safe < 60L) {
            "${safe}s"
        } else {
            formatClock(safe)
        }
    }

    companion object {
        private const val TAG = "FocusForegroundService"

        const val ACTION_START = "com.flowis.focusservice.ACTION_START"
        const val ACTION_UPDATE = "com.flowis.focusservice.ACTION_UPDATE"
        const val ACTION_STOP = "com.flowis.focusservice.ACTION_STOP"
        const val ACTION_CUE_ALARM = "com.flowis.focusservice.ACTION_CUE_ALARM"

        const val EXTRA_STARTED_AT_MS = "startedAtMs"
        const val EXTRA_PLANNED_SEC = "plannedSec"
        const val EXTRA_GRACE_SEC = "graceSec"
        const val EXTRA_PAUSED_TOTAL_MS = "pausedTotalMs"
        const val EXTRA_IS_PAUSED = "isPaused"
        const val EXTRA_PAUSED_AT_MS = "pausedAtMs"
        const val EXTRA_TAG_NAME = "tagName"
        const val EXTRA_CUE_MODE = "cueMode"
        const val EXTRA_CUE_FIRED = "cueFired"

        private const val CHANNEL_ID = "flowis_timer_ongoing"
        private const val CUE_CHANNEL_ID = "flowis_timer_cue_v2"
        private const val NOTIFICATION_ID = 4101
        private const val CUE_NOTIFICATION_ID = 4102
        private const val ALARM_REQUEST_CODE = 4109

        @Volatile
        var activeStartedAtMs: Long = -1L

        @Volatile
        var activeTagName: String? = null

        @Volatile
        private var runningInstance: FocusForegroundService? = null

        @Volatile
        private var lastFiredSessionStartedAtMs: Long = -1L

        private val mainHandler = Handler(Looper.getMainLooper())
        private var activeMediaPlayer: MediaPlayer? = null
        private val cueLock = Any()

        fun ensureChannels(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

            val ongoing = NotificationChannel(
                CHANNEL_ID,
                "专注计时状态",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "在状态栏安静显示当前专注倒计时与心流正向时长"
                setShowBadge(false)
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(ongoing)

            // High-importance channel for lockscreen / heads-up visibility when countdown reaches zero.
            // Sound and vibration are triggered directly according to the user's cueMode preference.
            val cue = NotificationChannel(
                CUE_CHANNEL_ID,
                "专注到点提醒",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "专注倒计时结束时的单次轻提醒与锁屏通知"
                setShowBadge(false)
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(cue)
        }

        private fun buildLaunchPendingIntent(context: Context): PendingIntent {
            val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
                flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
            return PendingIntent.getActivity(
                context,
                0,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        private fun buildAlarmPendingIntent(
            context: Context,
            startedAtMs: Long,
            plannedSec: Long,
            graceSec: Long,
            pausedTotalMs: Long,
            cueMode: String,
            tagName: String?
        ): PendingIntent {
            val intent = Intent(context, FocusForegroundService::class.java).apply {
                action = ACTION_CUE_ALARM
                putExtra(EXTRA_STARTED_AT_MS, startedAtMs)
                putExtra(EXTRA_PLANNED_SEC, plannedSec)
                putExtra(EXTRA_GRACE_SEC, graceSec)
                putExtra(EXTRA_PAUSED_TOTAL_MS, pausedTotalMs)
                putExtra(EXTRA_CUE_MODE, cueMode)
                putExtra(EXTRA_TAG_NAME, tagName)
            }
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                PendingIntent.getForegroundService(
                    context,
                    ALARM_REQUEST_CODE,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            } else {
                PendingIntent.getService(
                    context,
                    ALARM_REQUEST_CODE,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
            }
        }

        fun scheduleExactAlarm(
            context: Context,
            triggerAtMs: Long,
            startedAtMs: Long,
            plannedSec: Long,
            graceSec: Long,
            pausedTotalMs: Long,
            cueMode: String,
            tagName: String?
        ) {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            // Cancel any previous PendingIntent cleanly before creating a fresh one.
            cancelExactAlarm(context)
            val pi = buildAlarmPendingIntent(
                context = context,
                startedAtMs = startedAtMs,
                plannedSec = plannedSec,
                graceSec = graceSec,
                pausedTotalMs = pausedTotalMs,
                cueMode = cueMode,
                tagName = tagName
            )
            val showIntent = buildLaunchPendingIntent(context)
            runCatching {
                // setAlarmClock + getForegroundService wakes FocusForegroundService directly on the exact second.
                val clockInfo = AlarmManager.AlarmClockInfo(triggerAtMs, showIntent)
                alarmManager.setAlarmClock(clockInfo, pi)
                Log.i(TAG, "Scheduled AlarmClock foreground-service cue in ${(triggerAtMs - System.currentTimeMillis()) / 1000L}s (mode=$cueMode)")
            }.onFailure {
                Log.w(TAG, "setAlarmClock failed, falling back to setExactAndAllowWhileIdle", it)
                runCatching {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarmManager.canScheduleExactAlarms()) {
                        alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                    } else {
                        alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi)
                    }
                }.onFailure { err ->
                    Log.w(TAG, "Fallback exact focus alarm also failed", err)
                }
            }
        }

        fun cancelExactAlarm(context: Context) {
            val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
            val serviceIntent = Intent(context, FocusForegroundService::class.java).apply {
                action = ACTION_CUE_ALARM
            }
            val existingService = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                PendingIntent.getForegroundService(
                    context,
                    ALARM_REQUEST_CODE,
                    serviceIntent,
                    PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
                )
            } else {
                PendingIntent.getService(
                    context,
                    ALARM_REQUEST_CODE,
                    serviceIntent,
                    PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
                )
            }
            if (existingService != null) {
                runCatching {
                    alarmManager.cancel(existingService)
                    existingService.cancel()
                }
            }

            // Also cancel any legacy broadcast PendingIntent left over from earlier builds.
            val legacyIntent = Intent(context, FocusAlarmReceiver::class.java).apply {
                action = ACTION_CUE_ALARM
            }
            val existingBroadcast = PendingIntent.getBroadcast(
                context,
                ALARM_REQUEST_CODE,
                legacyIntent,
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (existingBroadcast != null) {
                runCatching {
                    alarmManager.cancel(existingBroadcast)
                    existingBroadcast.cancel()
                }
            }
        }

        fun cancelCueNotification(context: Context) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            runCatching { manager.cancel(CUE_NOTIFICATION_ID) }
        }

        /**
         * Fires the single end-of-countdown cue at most once per focus session (keyed by startedAtMs),
         * preventing duplicate triggers between FocusAlarmReceiver, FocusForegroundService, and Rust snapshot ticks.
         */
        fun fireCueOnce(
            context: Context,
            cueMode: String,
            sessionStartedAtMs: Long,
            tagName: String?
        ) {
            synchronized(cueLock) {
                if (sessionStartedAtMs > 0L && lastFiredSessionStartedAtMs == sessionStartedAtMs) {
                    return
                }
                if (sessionStartedAtMs > 0L) {
                    lastFiredSessionStartedAtMs = sessionStartedAtMs
                }
            }

            ensureChannels(context)
            // Keep the CPU awake briefly so the silent lockscreen notification finishes posting after alarm wakeup.
            if (cueMode == "silent") {
                runCatching {
                    val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                    val wl = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Flowis:SilentCueNotifyLock")
                    wl?.setReferenceCounted(false)
                    wl?.acquire(2_000L)
                }
            }
            postCueNotification(context, tagName)
            playGentleCue(context, cueMode)
            mainHandler.post { runningInstance?.refreshNotification() }
        }

        private fun postCueNotification(context: Context, tagName: String?) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
            val tagSuffix = tagName?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""
            val notification = NotificationCompat.Builder(context, CUE_CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_flowis)
                .setContentTitle("专注目标已达成$tagSuffix")
                .setContentText("暂停可结束，或继续保持心流")
                .setAutoCancel(true)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(buildLaunchPendingIntent(context))
                .build()
            runCatching { manager.notify(CUE_NOTIFICATION_ID, notification) }
        }

        fun playGentleCue(context: Context, cueMode: String) {
            if (cueMode == "silent") return

            // Brief wake lock keeps CPU awake while vibration and chime complete on screen-off.
            runCatching {
                val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                val wl = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Flowis:PlayCueLock")
                wl?.setReferenceCounted(false)
                wl?.acquire(4_500L)
            }

            // Distinct yet gentle double-pulse vibration with USAGE_ALARM so Android 13+ never suppresses it while screen-off.
            runCatching {
                val vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    val manager =
                        context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager
                    manager.defaultVibrator
                } else {
                    @Suppress("DEPRECATION")
                    context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
                }
                val timings = longArrayOf(0L, 220L, 140L, 280L)
                val amplitudes = intArrayOf(0, 220, 0, 255)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    val effect = VibrationEffect.createWaveform(timings, amplitudes, -1)
                    val attrs = VibrationAttributes.Builder()
                        .setUsage(VibrationAttributes.USAGE_ALARM)
                        .build()
                    vibrator.vibrate(effect, attrs)
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    val effect = VibrationEffect.createWaveform(timings, amplitudes, -1)
                    val attrs = AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(effect, attrs)
                } else {
                    @Suppress("DEPRECATION")
                    vibrator.vibrate(timings, -1)
                }
            }.onFailure {
                Log.w(TAG, "Vibration failed", it)
            }

            if (cueMode == "sound_vibrate") {
                playSingleNotificationTone(context)
            }
        }

        private fun playSingleNotificationTone(context: Context) {
            runCatching {
                val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                    ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                    ?: return
                // Use USAGE_ALARM only while Flowis itself owns DND so the end-of-countdown chime
                // is not muted by Flowis's own priority filter, without bypassing manual silent mode.
                // See ADR 2026-12-18-immersive-focus-mode-and-dnd.
                val audioUsage = if (FocusDndManager.isManagedByFlowis(context)) {
                    AudioAttributes.USAGE_ALARM
                } else {
                    AudioAttributes.USAGE_NOTIFICATION
                }
                synchronized(cueLock) {
                    runCatching { activeMediaPlayer?.release() }
                    val player = MediaPlayer().apply {
                        setAudioAttributes(
                            AudioAttributes.Builder()
                                .setUsage(audioUsage)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build()
                        )
                        setDataSource(context.applicationContext, uri)
                        isLooping = false
                        setOnCompletionListener { mp ->
                            synchronized(cueLock) {
                                if (activeMediaPlayer === mp) activeMediaPlayer = null
                            }
                            runCatching { mp.release() }
                        }
                        setOnErrorListener { mp, _, _ ->
                            synchronized(cueLock) {
                                if (activeMediaPlayer === mp) activeMediaPlayer = null
                            }
                            runCatching { mp.release() }
                            true
                        }
                        prepare()
                        start()
                    }
                    activeMediaPlayer = player
                    // Safety stop in case a custom notification tone is unusually long.
                    mainHandler.postDelayed({
                        synchronized(cueLock) {
                            if (activeMediaPlayer === player) {
                                runCatching {
                                    if (player.isPlaying) player.stop()
                                    player.release()
                                }
                                activeMediaPlayer = null
                            }
                        }
                    }, 4_000L)
                }
            }.onFailure {
                Log.w(TAG, "Notification tone playback failed", it)
            }
        }
    }
}
