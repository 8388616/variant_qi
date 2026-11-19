# 吃子围棋（安卓版）

单机双人对弈的「吃子围棋」：规则同围棋，**提掉对方任意一子立即获胜**；双方都没提过子则走正常点目（中国数子法）。

规则口径、计分算法、棋谱格式全部对齐网页版 `猫鲨/棋` 的 `games/capture-weiqi.js`。

## 规则

- 提到对方任意一子（含多子）→ 落子方**立即获胜**
- 落下的子连同己方别的子一起被提（自杀多颗）→ **对方立即获胜**
- 只提掉刚落下那一子（盘面不变）→ 按**禁全同**挡住，不许落子，不算输
- **禁全同**：禁止全局同形再现
- 双方都没提过子时，两次虚着后申请数点，双方同意即终局，按中国数子法计算
- 棋盘 **7~21 路**，贴目按路数分档（7路 2.5 / 8–11路 2.75 / 12路 3.0 / ≥13路 3.5 子）

## 功能

新局（路数／贴目／让子／先手／计时）· 形势判断 · 申请数子 · 申请和棋 · 认输 · 悔棋 · 虚着 ·
复盘打谱 · 编辑棋盘（自由摆子）· 导出/导入棋谱（SGF 与网页版 muzei JSON）· 导出棋盘图片 ·
计时器与读秒 · 音效与震动 · 深色模式 · 多套棋盘外观 · 内置可爱圆体字

## 构建

```bash
export JAVA_HOME="C:/Android/Android Studio/jbr"   # 必须用 JBR 21；PATH 上的 Java 24 与 Gradle 8.12 不兼容
./gradlew :app:assembleRelease
```

产物：`~/.capturego-build/app/outputs/apk/release/app-release.apk`

> **构建目录不在工程内**：工程路径含中文（`吃子围棋`），Gradle 单元测试的 worker JVM 无法按非 ASCII
> 路径加载测试类，因此 `build.gradle.kts` 里把构建产物统一指到了 `~/.capturego-build`。改目录见该文件顶部。

工具链：Gradle 8.12 · AGP 8.7.3 · Kotlin 2.0.21 · compileSdk 35 · minSdk 24 · JDK 21（JBR）

## 测试

```bash
./gradlew :app:testDebugUnitTest
```

26 个引擎单测：提子即胜／自杀多颗判负／自杀单颗被禁全同挡住／重复局面拒绝／悔棋回退／
虚着与自动数点／最近归属距离上限／数子与贴目／让子摆放／SGF 与 muzei 往返。

## 目录

```
app/src/main/java/com/variantqi/capturego/
├── game/        引擎：盘面几何、气与提子、对局状态机、数子、计时、SGF/muzei 棋谱、JSON
├── view/        自绘棋盘 BoardView 与多套配色 BoardTheme
├── ui/          弹层与对话框
├── sound/       SoundPool 音效与震动
├── Persist.kt   对局自动存档
├── Sharing.kt   棋谱/图片导出与分享
└── MainActivity.kt
tools/make_sounds.py   合成音效（不引第三方素材）
```

## 说明

- 签名口令在 `keystore.properties`（不入版本控制）；缺失时会自动回退 debug 签名，构建不会中断
- 静态资源无缓存问题（原生应用，非浏览器环境）
