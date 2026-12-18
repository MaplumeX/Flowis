# Flowis

极简专注计时与心流延续工具（Tauri v2 + React 19 + TypeScript + Tailwind CSS v4 + Rust SQLite）。

## 核心特性

- **手动选时与精简主屏**：单指滑动水平标尺（`1–120m`）或点选 `15 / 25 / 45 / 60m` 快捷锚点即可开始，无需强制绑定任务。
- **不打断心流的 Overtime 延续**：倒计时归零时发出单次轻提醒（可配置声音+震动 / 仅震动 / 静音），绝不弹阻断弹窗；若在缓冲期（默认 `30s`）内未结束，无缝切入暖琥珀 `+MM:SS` 正向心流计时，连续计入有效专注时长。
- **零漂移本地引擎与 Android 后台保活**：Rust 权威时间戳状态机 + 嵌入式 SQLite（`rusqlite`）支持强杀后冷启动恢复；Android 侧内置本地 Tauri v2 前台服务插件（`tauri-plugin-focus-service`），保证熄屏状态栏实时显示与准时提醒。
- **轻量标签与记录**：支持开始前、专注中、结束后自由选择/更换/留空标签；记录页提供今日与本周汇总（含超时心流贡献）及按日分组时间轴。

## 环境要求

- Node.js 22+ & `pnpm`
- Rust stable（含 Android 编译目标 `aarch64-linux-android`、`armv7-linux-androideabi`、`i686-linux-android`、`x86_64-linux-android`）
- JDK 17+（`JAVA_HOME`）
- Android SDK & NDK 27+（`ANDROID_HOME`、`NDK_HOME`）

## 常用命令

```bash
# 安装前端依赖
pnpm install

# 纯浏览器 UI 预览（内置与 Rust 状态机同构的内存模拟层）
pnpm dev

# 前端类型检查、单元测试与构建
pnpm tsc --noEmit
pnpm test
pnpm build

# Rust 单元测试（状态机、边界条件与 SQLite 持久化）
cargo test --manifest-path src-tauri/Cargo.toml

# 构建单架构（arm64-v8a）精简 Release APK（推荐真机安装，约 10 MB）
JAVA_HOME="$HOME/.local/jdk" \
ANDROID_HOME="$HOME/Android/Sdk" \
NDK_HOME="$HOME/Android/Sdk/ndk/27.3.13750724" \
pnpm tauri android build --apk --target aarch64
```

生成的单架构安装包位于 `src-tauri/gen/android/app/build/outputs/apk/universal/release/`（构建时仅包含 `arm64-v8a`）。如需多架构发布包，去掉 `--target aarch64` 或加上 `--split-per-abi`。
