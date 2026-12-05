plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val runNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
// Versionsnummern setzen die bisherigen Builds (bis 1.0.2) fort, damit sich neue Versionen als Update installieren

android {
    namespace = "de.reisenavi.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "de.reisenavi.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 100 + runNumber
        versionName = "1.1.$runNumber"
    }

    // Signierschlüssel liegt NICHT im Repository: der Build holt ihn aus den GitHub-Secrets
    // KEYSTORE_BASE64 und KEYSTORE_PASSWORD. Wer das Projekt kopiert (Fork), braucht einen eigenen Schlüssel.
    signingConfigs {
        create("release") {
            storeFile = file("keystore/reisenavi.jks")
            storePassword = System.getenv("KEYSTORE_PASSWORD") ?: ""
            keyAlias = "reisenavi"
            keyPassword = System.getenv("KEYSTORE_PASSWORD") ?: ""
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
        debug {
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    lint { abortOnError = false; checkReleaseBuilds = false }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.11.0")
}
