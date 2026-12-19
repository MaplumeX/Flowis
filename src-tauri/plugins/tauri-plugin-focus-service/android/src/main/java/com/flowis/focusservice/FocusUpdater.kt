package com.flowis.focusservice

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import androidx.core.content.FileProvider
import app.tauri.plugin.JSObject
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

// Enforces HTTPS-only GitHub hosts and inline SHA-256 verification before handing APKs
// to Android's FileProvider package installer so tampered or truncated packages never run.
// See ADR 2026-12-19-android-in-app-updater-and-about-view.
internal class FocusUpdater(private val activity: Activity) {

    companion object {
        private val ALLOWED_HOSTS = setOf(
            "github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com",
        )
        private val SEMVER_RE = Regex("^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)$")
        private val SHA256_RE = Regex("^[a-fA-F0-9]{64}$")

        private const val MAX_REDIRECTS = 5
        private const val CONNECT_TIMEOUT_MS = 10_000
        private const val READ_TIMEOUT_MS = 15_000
        private const val PROGRESS_THROTTLE_MS = 150L
        private const val BUFFER_BYTES = 16 * 1024
        private const val UPDATES_DIR = "updates"
        private const val APK_FILE_NAME = "flowis-update.apk"
        private const val PART_FILE_NAME = "flowis-update.apk.part"
        private const val USER_AGENT = "Flowis-Android-Updater"
    }

    @Volatile
    private var activeCancel: AtomicBoolean? = null

    private fun updatesDir(): File = File(activity.cacheDir, UPDATES_DIR)

    fun cleanupStaleApks() {
        runCatching {
            val dir = updatesDir()
            if (dir.exists()) {
                dir.listFiles()?.forEach { file ->
                    if (file.isFile) file.delete()
                }
            }
        }
    }

    fun canInstallPackages(): Boolean {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            activity.packageManager.canRequestPackageInstalls()
    }

    fun openUnknownSourcesSettings() {
        activity.runOnUiThread {
            val fallbackDetails = Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:${activity.packageName}"),
            )
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val unknownIntent = Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:${activity.packageName}"),
                )
                runCatching {
                    activity.startActivity(unknownIntent)
                }.onFailure {
                    runCatching { activity.startActivity(fallbackDetails) }
                }
            } else {
                runCatching { activity.startActivity(fallbackDetails) }
            }
        }
    }

    fun openExternalUrl(rawUrl: String) {
        val url = validateHttpsUrl(rawUrl, allowAnyHttpsHost = true)
        activity.runOnUiThread {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url.toString())).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            activity.startActivity(intent)
        }
    }

    fun cancelDownload() {
        activeCancel?.set(true)
    }

    fun checkUpdate(manifestUrl: String): JSObject {
        val conn = openHttpsConnection(manifestUrl)
        return try {
            val code = conn.responseCode
            if (code == HttpURLConnection.HTTP_NOT_FOUND) {
                throw IOException("MANIFEST_NOT_FOUND")
            }
            if (code !in 200..299) {
                throw IOException("HTTP $code")
            }
            val body = conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            if (body.length > 128 * 1024) {
                throw IOException("更新清单体积异常")
            }
            parseManifest(body)
        } finally {
            conn.disconnect()
        }
    }

    fun downloadAndInstall(
        apkUrl: String,
        expectedSha256: String,
        expectedSize: Long?,
        onProgress: (JSObject) -> Unit,
    ): JSObject {
        val normalizedSha = expectedSha256.trim().lowercase(Locale.ROOT)
        if (!SHA256_RE.matches(normalizedSha)) {
            throw IllegalArgumentException("无效的 SHA-256 校验值")
        }
        validateHttpsUrl(apkUrl)

        if (!canInstallPackages()) {
            return JSObject().apply {
                put("status", "needs_permission")
            }
        }

        // Cancel any previous in-flight transfer and establish a fresh cancellation token.
        activeCancel?.set(true)
        val cancelToken = AtomicBoolean(false)
        activeCancel = cancelToken

        val dir = updatesDir()
        if (!dir.exists() && !dir.mkdirs()) {
            throw IOException("无法创建缓存目录")
        }
        val partFile = File(dir, PART_FILE_NAME)
        val apkFile = File(dir, APK_FILE_NAME)
        if (partFile.exists()) partFile.delete()
        if (apkFile.exists()) apkFile.delete()

        val conn = openHttpsConnection(apkUrl)
        try {
            val code = conn.responseCode
            if (code !in 200..299) {
                throw IOException("下载失败（HTTP $code）")
            }

            val contentLength = conn.contentLengthLong
            val totalBytes = when {
                contentLength > 0L -> contentLength
                expectedSize != null && expectedSize > 0L -> expectedSize
                else -> -1L
            }

            val digest = MessageDigest.getInstance("SHA-256")
            var downloaded = 0L
            var lastEmitMs = 0L

            onProgress(
                JSObject().apply {
                    put("phase", "downloading")
                    put("downloadedBytes", 0L)
                    put("totalBytes", totalBytes)
                },
            )

            conn.inputStream.use { input ->
                FileOutputStream(partFile).use { output ->
                    val buffer = ByteArray(BUFFER_BYTES)
                    while (true) {
                        if (cancelToken.get()) {
                            partFile.delete()
                            return JSObject().apply {
                                put("status", "cancelled")
                            }
                        }
                        val read = input.read(buffer)
                        if (read == -1) break
                        output.write(buffer, 0, read)
                        digest.update(buffer, 0, read)
                        downloaded += read

                        val now = SystemClock.elapsedRealtime()
                        if (now - lastEmitMs >= PROGRESS_THROTTLE_MS) {
                            lastEmitMs = now
                            onProgress(
                                JSObject().apply {
                                    put("phase", "downloading")
                                    put("downloadedBytes", downloaded)
                                    put("totalBytes", totalBytes)
                                },
                            )
                        }
                    }
                    output.fd.sync()
                }
            }

            if (cancelToken.get()) {
                partFile.delete()
                return JSObject().apply {
                    put("status", "cancelled")
                }
            }

            onProgress(
                JSObject().apply {
                    put("phase", "verifying")
                    put("downloadedBytes", downloaded)
                    put("totalBytes", if (totalBytes > 0L) totalBytes else downloaded)
                },
            )

            if (expectedSize != null && expectedSize > 0L && downloaded != expectedSize) {
                partFile.delete()
                throw IOException("安装包大小不匹配，已自动清理")
            }

            val actualSha = digest.digest().joinToString("") { b ->
                "%02x".format(b)
            }
            if (actualSha != normalizedSha) {
                partFile.delete()
                throw IOException("SHA256_MISMATCH")
            }

            if (!partFile.renameTo(apkFile)) {
                partFile.copyTo(apkFile, overwrite = true)
                partFile.delete()
            }

            onProgress(
                JSObject().apply {
                    put("phase", "ready")
                    put("downloadedBytes", downloaded)
                    put("totalBytes", downloaded)
                },
            )

            launchInstaller(apkFile)
            return JSObject().apply {
                put("status", "installer_launched")
            }
        } catch (t: Throwable) {
            if (partFile.exists()) partFile.delete()
            throw t
        } finally {
            conn.disconnect()
            if (activeCancel === cancelToken) {
                activeCancel = null
            }
        }
    }

    fun reopenCachedInstaller(): JSObject {
        if (!canInstallPackages()) {
            return JSObject().apply { put("status", "needs_permission") }
        }
        val apkFile = File(updatesDir(), APK_FILE_NAME)
        if (!apkFile.exists()) {
            throw IOException("未找到已下载的安装包，请重新下载")
        }
        launchInstaller(apkFile)
        return JSObject().apply { put("status", "installer_launched") }
    }

    private fun launchInstaller(apkFile: File) {
        val uri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            apkFile,
        )
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        activity.runOnUiThread {
            activity.startActivity(intent)
        }
    }

    private fun parseManifest(raw: String): JSObject {
        val json = JSONObject(raw)
        val version = json.optString("version", "").trim()
        if (!SEMVER_RE.matches(version)) {
            throw IOException("更新清单版本号格式无效")
        }
        val apkUrl = json.optString("apkUrl", "").trim()
        validateHttpsUrl(apkUrl)

        val sha256 = json.optString("sha256", "").trim().lowercase(Locale.ROOT)
        if (!SHA256_RE.matches(sha256)) {
            throw IOException("更新清单校验值格式无效")
        }

        val sizeVal = if (json.has("size") && !json.isNull("size")) json.optLong("size", 0L) else 0L
        val pubDate = json.optString("pubDate", "").trim()
        val notes = json.optString("notes", "").trim()
        val releasePageUrl = json.optString("releasePageUrl", "").trim()
        if (releasePageUrl.isNotEmpty()) {
            validateHttpsUrl(releasePageUrl)
        }

        return JSObject().apply {
            put("supported", true)
            put("latestVersion", version)
            put("pubDate", pubDate)
            put("notes", notes)
            put("apkUrl", apkUrl)
            put("sha256", sha256)
            put("size", if (sizeVal > 0L) sizeVal else JSONObject.NULL)
            put("releasePageUrl", releasePageUrl)
        }
    }

    private fun openHttpsConnection(initialUrl: String): HttpURLConnection {
        var currentUrl = initialUrl
        for (attempt in 0..MAX_REDIRECTS) {
            val url = validateHttpsUrl(currentUrl)
            val conn = (url.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                setRequestProperty("User-Agent", USER_AGENT)
                setRequestProperty("Accept", "application/json, application/vnd.android.package-archive, */*")
            }
            val code = conn.responseCode
            if (code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308
            ) {
                val location = conn.getHeaderField("Location")
                    ?: run {
                        conn.disconnect()
                        throw IOException("重定向缺少目标地址")
                    }
                val resolved = URL(url, location).toString()
                conn.disconnect()
                if (attempt == MAX_REDIRECTS) {
                    throw IOException("重定向次数过多")
                }
                currentUrl = resolved
                continue
            }
            return conn
        }
        throw IOException("重定向次数过多")
    }

    private fun validateHttpsUrl(rawUrl: String, allowAnyHttpsHost: Boolean = false): URL {
        val url = runCatching { URL(rawUrl.trim()) }
            .getOrElse { throw IllegalArgumentException("无效的 URL") }
        if (!url.protocol.equals("https", ignoreCase = true)) {
            throw SecurityException("仅允许 HTTPS 链接")
        }
        val host = url.host.lowercase(Locale.ROOT)
        if (!allowAnyHttpsHost && host !in ALLOWED_HOSTS) {
            throw SecurityException("不允许的更新域名：$host")
        }
        return url
    }
}
