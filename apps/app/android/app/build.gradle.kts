import java.util.Properties
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

plugins {
    id("com.android.application")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
    jacoco // the unit tests' coverage (enableUnitTestCoverage below)
}

// The release key, kept out of the repo in key.properties.
// The server's /.well-known/assetlinks.json names this key's SHA-256, and Android lets the app use passkeys
// for the public name only when they match, so a debug-signed build cannot sign in.
val keystoreProperties = Properties().apply {
    val f = rootProject.file("key.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

val demo = System.getenv("KSIEGOWOSC_DEMO") == "1"

android {
    namespace = "com.kuhy.ksiegowosc_app"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    defaultConfig {
        applicationId = "com.kuhy.ksiegowosc_app"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        // Android 14 (API 34) and newer serve passkeys through the platform's Credential Manager, so the app
        // needs no Google Play services bridge (credentials-play-services-auth) and links no GMS sign-in code.
        minSdk = 34
        targetSdk = flutter.targetSdkVersion
        // Uses the version code from pubspec.yaml. When using split APKs, 1000 * ABI_VERSION
        // is added automatically by Flutter. (https://developer.android.com/studio/build/configure-apk-splits#configure-APK-versions)
        // You can force using the value of versionCode by specifying the `-P force-version-code-ignoring-abi=true`
        // flag during build.
        versionCode = flutter.versionCode
        versionName = flutter.versionName
        // KSIEGOWOSC_DEMO=1 (demo.sh): the made-up demo app, for checks on an emulator. Its own package, so
        // it sits beside the real one and shares nothing with it; its name and icon (src/demo/res) say DEBUG ONLY;
        // it talks plain HTTP to the demo server on this PC (adb reverse, localhost:8788).
        if (demo) applicationId = "com.kuhy.ksiegowosc_app.demo"
        manifestPlaceholders["appLabel"] = "Books"
        if (demo) manifestPlaceholders["appLabel"] = "DebugOnly"
        manifestPlaceholders["appIcon"] = if (demo) "@mipmap/ic_launcher_debug" else "@mipmap/ic_launcher"
        manifestPlaceholders["cleartext"] = demo.toString()
        // res/xml: https only, and eskladka.pl's missing middle certificate; the demo: plain HTTP.
        manifestPlaceholders["netConfig"] =
            if (demo) "@xml/network_security_config_demo" else "@xml/network_security_config"
    }
    if (demo) sourceSets["main"].res.srcDir("src/demo/res")

    signingConfigs {
        if (keystoreProperties.getProperty("storeFile") != null) {
            create("release") {
                storeFile = file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
        debug {
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
            // JaCoCo for the Kotlin unit tests: the coverage gate (scripts/coverage-gate.ts) reads the XML of
            // createDebugUnitTestCoverageReport and holds every file in src/main/kotlin at 100% of lines.
            enableUnitTestCoverage = true
        }
    }

    testOptions {
        unitTests {
            isIncludeAndroidResources = true // Robolectric reads the manifest and res/
        }
    }
}

// A FOSS-built SDK's android.jar breaks AGP's "mockable jar" step for unit tests (an ASM error in the transform).
// Robolectric runs every test on its own Android (android-all from Maven), so that step gets a jar with only the
// SDK's android.R classes, which the resource steps read from the same configuration. JUnit also reads
// @Config's default application and the test classes' Android types on the plain test classpath: a second jar
// with the SDK's android.* classes, which skips the transform. It leaves out android.os.Build, so Conscrypt
// (Robolectric's TLS) sees a plain JVM there instead of tripping on the SDK's Build.
fun sdkSubsetJar(name: String, keep: (String) -> Boolean): File {
    val out = layout.buildDirectory.file(name).get().asFile
    val sdkJar = android.sdkDirectory.resolve("platforms/${android.compileSdkVersion}/android.jar")
    if (!out.exists() || out.lastModified() < sdkJar.lastModified()) {
        out.parentFile.mkdirs()
        ZipFile(sdkJar).use { src ->
            ZipOutputStream(out.outputStream()).use { zip ->
                for (e in src.entries().asSequence().filter { keep(it.name) }) {
                    zip.putNextEntry(ZipEntry(e.name))
                    src.getInputStream(e).use { it.copyTo(zip) }
                }
            }
        }
    }
    return out
}
configurations.matching { it.name == "androidApis" }.configureEach {
    withDependencies {
        val jar = sdkSubsetJar("android-r-only.jar") { it.startsWith("android/R$") || it == "android/R.class" }
        clear()
        add(project.dependencies.create(files(jar)))
    }
}
val androidClassesJar = files({
    sdkSubsetJar("android-classes.jar") { it.startsWith("android/") && !it.startsWith("android/os/Build") }
})

// JaCoCo 0.8.16 reads the class files of the newest JDKs (the tests' JVM may be newer than AGP's default agent).
jacoco { toolVersion = "0.8.16" }

// Robolectric loads the app's classes in its own class loader; JaCoCo must count those too.
tasks.withType<Test>().configureEach {
    extensions.configure<JacocoTaskExtension> {
        isIncludeNoLocationClasses = true
        excludes = listOf("jdk.internal.*", "jdk.proxy*")
    }
}

kotlin {
    compilerOptions {
        jvmTarget = org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17
    }
}

flutter {
    source = "../.."
}

// The Dart compile starts first and runs beside Kotlin, dex and packaging, not in :app's one task slot.
apply(from = rootProject.file("flutter_worker.gradle"))

// A debug APK only goes to the phone (arm64-v8a) or an x86_64 emulator. Flutter packs three ABIs into each one, and
// the merging, stripping and zipping of libraries that no debug install loads cost the build seconds: the 32-bit ABIs
// and the engine's Vulkan validation layer, which loads only when the manifest asks for it.
androidComponents {
    onVariants(selector().withBuildType("debug")) { variant ->
        variant.packaging.jniLibs.excludes.addAll(
            listOf("lib/armeabi-v7a/**", "lib/x86/**", "**/libVkLayer_khronos_validation.so"),
        )
    }
}

dependencies {
    // Passkeys through Android's own Credential Manager (API 34+): the phone's passkey provider holds
    // them. No credentials-play-services-auth: it pulls in five non-free GMS libraries.
    implementation("androidx.credentials:credentials:1.5.0")
    // Phone notes (Notes.kt, docs/push.md): Android's own job scheduler runs the app's check every few hours; no push
    // service and no other app. WorkManager is Apache-2.0 and needs nothing from Google Play services.
    implementation("androidx.work:work-runtime:2.11.2")

    // The Kotlin unit tests (src/test): Robolectric for Android, MockK for Credential Manager and the engine.
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.17")
    testImplementation("androidx.test:core:1.7.0")
    testImplementation("io.mockk:mockk:1.14.11")
    testImplementation("androidx.work:work-testing:2.11.2")
    testRuntimeOnly(androidClassesJar)
}
