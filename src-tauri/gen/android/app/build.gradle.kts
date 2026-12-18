import java.io.File
import java.util.Properties
import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("rust")
}

val tauriProperties = Properties().apply {
    val propFile = file("tauri.properties")
    if (propFile.exists()) {
        propFile.inputStream().use { load(it) }
    }
}

// Enforce formal release signing when REQUIRE_RELEASE_SIGNING=true so CI never publishes a debug-signed APK
// that would break overwrite upgrades and wipe local SQLite focus history.
// See ADR 2026-12-18-android-release-and-ci-testing-pipeline.
val keystorePropertiesFile = rootProject.file("keystore.properties")
val keystoreProperties = Properties().apply {
    if (keystorePropertiesFile.exists()) {
        keystorePropertiesFile.inputStream().use { load(it) }
    }
}

fun resolveSigningValue(envName: String, propName: String): String? =
    providers.environmentVariable(envName).orNull?.takeIf { it.isNotBlank() }
        ?: keystoreProperties.getProperty(propName)?.takeIf { it.isNotBlank() }

val requireReleaseSigning =
    providers.environmentVariable("REQUIRE_RELEASE_SIGNING").orNull.equals("true", ignoreCase = true) ||
        providers.gradleProperty("requireReleaseSigning").orNull.equals("true", ignoreCase = true)

val releaseStorePath = resolveSigningValue("FLOWIS_KEYSTORE_PATH", "storeFile")
val releaseStorePassword = resolveSigningValue("FLOWIS_KEYSTORE_PASSWORD", "storePassword")
val releaseKeyAlias = resolveSigningValue("FLOWIS_KEY_ALIAS", "keyAlias")
val releaseKeyPassword = resolveSigningValue("FLOWIS_KEY_PASSWORD", "keyPassword")

val releaseStoreFile = releaseStorePath?.let { path ->
    val rawFile = File(path)
    if (rawFile.isAbsolute) rawFile else rootProject.file(path)
}

val hasReleaseSigning =
    releaseStoreFile != null &&
        releaseStoreFile.exists() &&
        !releaseStorePassword.isNullOrBlank() &&
        !releaseKeyAlias.isNullOrBlank() &&
        !releaseKeyPassword.isNullOrBlank()

android {
    compileSdk = 37
    namespace = "com.flowis.app"
    defaultConfig {
        manifestPlaceholders["usesCleartextTraffic"] = "false"
        applicationId = "com.flowis.app"
        minSdk = 26
        targetSdk = 37
        versionCode = tauriProperties.getProperty("tauri.android.versionCode", "1").toInt()
        versionName = tauriProperties.getProperty("tauri.android.versionName", "1.0")
    }
    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = releaseStoreFile
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
            }
        }
    }
    buildTypes {
        getByName("debug") {
            manifestPlaceholders["usesCleartextTraffic"] = "true"
            isDebuggable = true
            isJniDebuggable = true
            isMinifyEnabled = false
        }
        getByName("release") {
            signingConfig = if (hasReleaseSigning) {
                signingConfigs.getByName("release")
            } else if (requireReleaseSigning) {
                val missing = buildList {
                    if (releaseStorePath.isNullOrBlank()) add("FLOWIS_KEYSTORE_PATH / storeFile")
                    else if (releaseStoreFile == null || !releaseStoreFile.exists()) add("keystore file not found at $releaseStoreFile")
                    if (releaseStorePassword.isNullOrBlank()) add("FLOWIS_KEYSTORE_PASSWORD / storePassword")
                    if (releaseKeyAlias.isNullOrBlank()) add("FLOWIS_KEY_ALIAS / keyAlias")
                    if (releaseKeyPassword.isNullOrBlank()) add("FLOWIS_KEY_PASSWORD / keyPassword")
                }
                throw GradleException(
                    "Release signing is required (REQUIRE_RELEASE_SIGNING=true), but configuration is incomplete: " +
                        missing.joinToString(", ")
                )
            } else {
                logger.warn(
                    "[Flowis] Release keystore not configured; falling back to DEBUG signing for local build. " +
                        "Do NOT distribute this APK. Set FLOWIS_KEYSTORE_* env vars or src-tauri/gen/android/keystore.properties."
                )
                signingConfigs.getByName("debug")
            }
            optimization {
               enable = true
            }
            proguardFiles(
                *fileTree(".") {
                  include("**/*.pro")
                  exclude("build/**")
                }.files.toTypedArray()
            )
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_1_8
        targetCompatibility = JavaVersion.VERSION_1_8
    }
    buildFeatures {
        buildConfig = true
    }
}

kotlin {
    compilerOptions {
        jvmTarget = JvmTarget.JVM_1_8
    }
}

rust {
    rootDirRel = "../../../"
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-process:2.10.0")
    testImplementation("junit:junit:4.13.2")
    androidTestImplementation("androidx.test.ext:junit:1.1.4")
    androidTestImplementation("androidx.test.espresso:espresso-core:3.5.0")
}

apply(from = file("tauri.build.gradle.kts"))
