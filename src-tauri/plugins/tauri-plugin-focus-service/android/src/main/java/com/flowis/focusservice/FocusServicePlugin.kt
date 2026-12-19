package com.flowis.focusservice

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.view.HapticFeedbackConstants
import android.view.WindowManager
import android.webkit.WebView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin

import java.util.concurrent.Executors

@InvokeArg
class ForegroundTimerArgs {
    var startedAtMs: Long = 0L
    var plannedSec: Long = 1500L
    var graceSec: Long = 30L
    var pausedTotalMs: Long = 0L
    var pausedAtMs: Long? = null
    var tagName: String? = null
    var cueMode: String = "sound_vibrate"
    var cueFired: Boolean = false
}

@InvokeArg
class CueArgs {
    var cueMode: String = "sound_vibrate"
}

@InvokeArg
class ScreenOnArgs {
    var enabled: Boolean = false
}

@InvokeArg
class HapticArgs {
    var kind: String = "tap"
}

@InvokeArg
class SystemBarsArgs {
    var isDark: Boolean = false
}

@InvokeArg
class BackInterceptArgs {
    var enabled: Boolean = false
}

@InvokeArg
class ImmersiveModeArgs {
    var enabled: Boolean = false
}

@InvokeArg
class FocusDndArgs {
    var enabled: Boolean = false
}

@InvokeArg
class CheckUpdateArgs {
    var manifestUrl: String = ""
}

@InvokeArg
class DownloadUpdateArgs {
    var apkUrl: String = ""
    var sha256: String = ""
    var size: Long? = null
}

@InvokeArg
class ExternalUrlArgs {
    var url: String = ""
}

@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications")
    ]
)
class FocusServicePlugin(private val activity: Activity) : Plugin(activity) {

    // Dynamically toggled so Android retains native predictive back-to-home at the root view
    // while delegating overlay/secondary-route dismissal to the WebView stack.
    // See ADR 2026-12-18-android-native-interaction-and-motion.
    private var attachedWebView: WebView? = null
    private var lastIsDarkBars: Boolean = false
    private val updater by lazy { FocusUpdater(activity) }
    private val ioExecutor = Executors.newCachedThreadPool()
    private val backCallback = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() {
            attachedWebView?.post {
                attachedWebView?.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('flowis:android-back'));",
                    null
                )
            }
        }
    }

    override fun load(webView: WebView) {
        super.load(webView)
        attachedWebView = webView
        ioExecutor.execute { updater.cleanupStaleApks() }
        activity.runOnUiThread {
            (activity as? ComponentActivity)?.let { componentActivity ->
                componentActivity.onBackPressedDispatcher.addCallback(
                    componentActivity,
                    backCallback
                )
            }
        }
    }

    @Command
    fun startForegroundTimer(invoke: Invoke) {
        val args = invoke.parseArgs(ForegroundTimerArgs::class.java)
        val intent = buildServiceIntent(FocusForegroundService.ACTION_START, args)
        runCatching {
            ContextCompat.startForegroundService(activity, intent)
        }
        invoke.resolve()
    }

    @Command
    fun updateForegroundTimer(invoke: Invoke) {
        val args = invoke.parseArgs(ForegroundTimerArgs::class.java)
        val intent = buildServiceIntent(FocusForegroundService.ACTION_UPDATE, args)
        runCatching {
            ContextCompat.startForegroundService(activity, intent)
        }
        invoke.resolve()
    }

    @Command
    fun stopForegroundTimer(invoke: Invoke) {
        // Cancel alarm and cue notification directly because stopService bypasses onStartCommand(ACTION_STOP)
        // and calling startService(ACTION_STOP) is disallowed from background on Android 8+.
        FocusForegroundService.cancelExactAlarm(activity)
        FocusForegroundService.cancelCueNotification(activity)
        FocusForegroundService.activeStartedAtMs = -1L
        FocusForegroundService.activeTagName = null
        val intent = Intent(activity, FocusForegroundService::class.java).apply {
            action = FocusForegroundService.ACTION_STOP
        }
        runCatching {
            activity.stopService(intent)
        }
        invoke.resolve()
    }

    @Command
    fun setKeepScreenOn(invoke: Invoke) {
        val args = invoke.parseArgs(ScreenOnArgs::class.java)
        activity.runOnUiThread {
            if (args.enabled) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
        invoke.resolve()
    }

    @Command
    fun triggerCue(invoke: Invoke) {
        val args = invoke.parseArgs(CueArgs::class.java)
        FocusForegroundService.fireCueOnce(
            activity,
            args.cueMode,
            FocusForegroundService.activeStartedAtMs,
            FocusForegroundService.activeTagName
        )
        invoke.resolve()
    }

    @Command
    fun ensureNotificationPermission(invoke: Invoke) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            val res = JSObject().apply { put("granted", true) }
            invoke.resolve(res)
            return
        }
        val granted = ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED
        if (!granted) {
            requestPermissionForAlias("notifications", invoke, "notificationPermissionCallback")
            return
        }
        val res = JSObject().apply { put("granted", true) }
        invoke.resolve(res)
    }

    @PermissionCallback
    fun notificationPermissionCallback(invoke: Invoke) {
        val granted = isNotificationEnabled()
        val res = JSObject().apply { put("granted", granted) }
        invoke.resolve(res)
    }

    @Command
    fun getBackgroundReminderStatus(invoke: Invoke) {
        val pm = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val batteryIgnored = pm?.isIgnoringBatteryOptimizations(activity.packageName) ?: false
        val res = JSObject().apply {
            put("supported", true)
            put("notificationGranted", isNotificationEnabled())
            put("batteryOptimizationIgnored", batteryIgnored)
            put("dndGranted", FocusDndManager.isPolicyAccessGranted(activity))
        }
        invoke.resolve(res)
    }

    @SuppressLint("BatteryLife")
    @Command
    fun requestIgnoreBatteryOptimization(invoke: Invoke) {
        val pm = activity.getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (pm?.isIgnoringBatteryOptimizations(activity.packageName) == true) {
            invoke.resolve()
            return
        }
        activity.runOnUiThread {
            val direct = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:${activity.packageName}")
            )
            val fallbackList = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            val fallbackDetails = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${activity.packageName}")
            )
            runCatching {
                activity.startActivity(direct)
            }.onFailure {
                runCatching {
                    activity.startActivity(fallbackList)
                }.onFailure {
                    runCatching { activity.startActivity(fallbackDetails) }
                }
            }
        }
        invoke.resolve()
    }

    @Command
    fun openNotificationSettings(invoke: Invoke) {
        activity.runOnUiThread {
            val notifIntent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
            }
            val fallbackDetails = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${activity.packageName}")
            )
            runCatching {
                activity.startActivity(notifIntent)
            }.onFailure {
                runCatching { activity.startActivity(fallbackDetails) }
            }
        }
        invoke.resolve()
    }

    @Command
    fun performHaptic(invoke: Invoke) {
        val args = invoke.parseArgs(HapticArgs::class.java)
        val constant = when (args.kind) {
            "tick" -> HapticFeedbackConstants.CLOCK_TICK
            "confirm" -> if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                HapticFeedbackConstants.CONFIRM
            } else {
                HapticFeedbackConstants.CONTEXT_CLICK
            }
            "heavy" -> HapticFeedbackConstants.LONG_PRESS
            else -> HapticFeedbackConstants.CONTEXT_CLICK
        }
        activity.runOnUiThread {
            val target = attachedWebView ?: activity.window.decorView
            target.performHapticFeedback(constant)
        }
        invoke.resolve()
    }

    @Command
    fun setSystemBarsTheme(invoke: Invoke) {
        val args = invoke.parseArgs(SystemBarsArgs::class.java)
        lastIsDarkBars = args.isDark
        activity.runOnUiThread {
            val controller = WindowCompat.getInsetsController(
                activity.window,
                activity.window.decorView
            )
            controller.isAppearanceLightStatusBars = !args.isDark
            controller.isAppearanceLightNavigationBars = !args.isDark
        }
        invoke.resolve()
    }

    @Command
    fun setBackIntercept(invoke: Invoke) {
        val args = invoke.parseArgs(BackInterceptArgs::class.java)
        activity.runOnUiThread {
            backCallback.isEnabled = args.enabled
        }
        invoke.resolve()
    }

    // Transient-swipe immersive bars keep the focus stage distraction-free while re-applying
    // light/dark bar icon appearance when exiting so theme contrast never drifts.
    // See ADR 2026-12-18-immersive-focus-mode-and-dnd.
    @Command
    fun setImmersiveMode(invoke: Invoke) {
        val args = invoke.parseArgs(ImmersiveModeArgs::class.java)
        activity.runOnUiThread {
            val controller = WindowCompat.getInsetsController(
                activity.window,
                activity.window.decorView
            )
            if (args.enabled) {
                controller.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                controller.show(WindowInsetsCompat.Type.systemBars())
                controller.isAppearanceLightStatusBars = !lastIsDarkBars
                controller.isAppearanceLightNavigationBars = !lastIsDarkBars
            }
        }
        invoke.resolve()
    }

    @Command
    fun setFocusDnd(invoke: Invoke) {
        val args = invoke.parseArgs(FocusDndArgs::class.java)
        FocusDndManager.applyFocusDnd(activity.applicationContext, args.enabled)
        invoke.resolve()
    }

    @Command
    fun openDndSettings(invoke: Invoke) {
        activity.runOnUiThread {
            val dndIntent = Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
            val fallbackDetails = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${activity.packageName}")
            )
            runCatching {
                activity.startActivity(dndIntent)
            }.onFailure {
                runCatching { activity.startActivity(fallbackDetails) }
            }
        }
        invoke.resolve()
    }

    @Command
    fun checkAppUpdate(invoke: Invoke) {
        val args = invoke.parseArgs(CheckUpdateArgs::class.java)
        ioExecutor.execute {
            runCatching { updater.checkUpdate(args.manifestUrl) }
                .onSuccess { res -> invoke.resolve(res) }
                .onFailure { err -> invoke.reject(err.message ?: "检查更新失败") }
        }
    }

    @Command
    fun canInstallPackages(invoke: Invoke) {
        val res = JSObject().apply {
            put("granted", updater.canInstallPackages())
        }
        invoke.resolve(res)
    }

    @Command
    fun downloadAndInstallUpdate(invoke: Invoke) {
        val args = invoke.parseArgs(DownloadUpdateArgs::class.java)
        ioExecutor.execute {
            runCatching {
                updater.downloadAndInstall(
                    apkUrl = args.apkUrl,
                    expectedSha256 = args.sha256,
                    expectedSize = args.size,
                ) { progress ->
                    val payload = progress.toString()
                    attachedWebView?.post {
                        attachedWebView?.evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('flowis:update-progress', { detail: $payload }));",
                            null,
                        )
                    }
                }
            }
                .onSuccess { res -> invoke.resolve(res) }
                .onFailure { err -> invoke.reject(err.message ?: "下载更新失败") }
        }
    }

    @Command
    fun reopenCachedInstaller(invoke: Invoke) {
        runCatching { updater.reopenCachedInstaller() }
            .onSuccess { res -> invoke.resolve(res) }
            .onFailure { err -> invoke.reject(err.message ?: "无法拉起安装器") }
    }

    @Command
    fun cancelUpdateDownload(invoke: Invoke) {
        updater.cancelDownload()
        invoke.resolve()
    }

    @Command
    fun openUnknownSourcesSettings(invoke: Invoke) {
        updater.openUnknownSourcesSettings()
        invoke.resolve()
    }

    @Command
    fun openExternalUrl(invoke: Invoke) {
        val args = invoke.parseArgs(ExternalUrlArgs::class.java)
        runCatching { updater.openExternalUrl(args.url) }
            .onSuccess { invoke.resolve() }
            .onFailure { err -> invoke.reject(err.message ?: "无法打开外部链接") }
    }

    private fun isNotificationEnabled(): Boolean {
        val runtimeGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        return runtimeGranted && NotificationManagerCompat.from(activity).areNotificationsEnabled()
    }

    private fun buildServiceIntent(action: String, args: ForegroundTimerArgs): Intent {
        return Intent(activity, FocusForegroundService::class.java).apply {
            this.action = action
            putExtra(FocusForegroundService.EXTRA_STARTED_AT_MS, args.startedAtMs)
            putExtra(FocusForegroundService.EXTRA_PLANNED_SEC, args.plannedSec)
            putExtra(FocusForegroundService.EXTRA_GRACE_SEC, args.graceSec)
            putExtra(FocusForegroundService.EXTRA_PAUSED_TOTAL_MS, args.pausedTotalMs)
            putExtra(FocusForegroundService.EXTRA_IS_PAUSED, args.pausedAtMs != null)
            putExtra(FocusForegroundService.EXTRA_PAUSED_AT_MS, args.pausedAtMs ?: 0L)
            putExtra(FocusForegroundService.EXTRA_TAG_NAME, args.tagName)
            putExtra(FocusForegroundService.EXTRA_CUE_MODE, args.cueMode)
            putExtra(FocusForegroundService.EXTRA_CUE_FIRED, args.cueFired)
        }
    }
}
