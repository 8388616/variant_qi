plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}

// 工程目录含中文（吃子围棋），APK 构建本身没问题，但 Gradle 单元测试的 worker JVM
// 无法按非 ASCII 路径加载测试类（ClassNotFoundException）。
// 因此把构建产物统一放到纯 ASCII 目录，源码仍留在工程目录内。
val asciiBuildRoot = File(System.getProperty("user.home") ?: ".", ".capturego-build")

subprojects {
    layout.buildDirectory.set(File(asciiBuildRoot, name))
    tasks.withType<Test>().configureEach {
        jvmArgs(
            "-Dfile.encoding=UTF-8",
            "-Dsun.stdout.encoding=UTF-8",
            "-Dsun.stderr.encoding=UTF-8",
        )
    }
}
