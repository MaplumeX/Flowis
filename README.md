# Flowis

极简专注计时与心流延续工具（Tauri v2 + React 19 + TypeScript + Tailwind CSS v4 + Rust SQLite）。

## 核心特性

- **手动选时与精简主屏**：单指滑动水平标尺（`1–120m`）或点选快捷锚点（默认 `15 / 25 / 45 / 60m`，可在设置中自定义 `1–6` 个）即可开始，无需强制绑定任务。
- **不打断心流的 Overtime 延续**：倒计时归零时发出单次轻提醒（可配置声音+震动 / 仅震动 / 静音），绝不弹阻断弹窗；若在缓冲期（默认 `30s`）内未结束，无缝切入暖琥珀 `+MM:SS` 正向心流计时，连续计入有效专注时长。
- **零漂移本地引擎与多端保活**：Rust 权威时间戳状态机 + 嵌入式 SQLite（`rusqlite`）支持强杀后冷启动恢复；Android 侧内置本地 Tauri v2 前台服务插件（`tauri-plugin-focus-service`），保证熄屏状态栏实时显示与准时提醒；桌面端（Windows / macOS / Linux）内置单实例保护、系统托盘实时倒计时、原生通知与签名自动更新。
- **响应式桌面端与键盘可达性**：宽屏（`>= 768px`）自动切换为左侧 `212px` 沉降侧边栏（直达 `专注 / 记录 / 统计 / 事项` 与分栏设置，含实时计时徽标、内联筛选与 `8px/6px` 桌面控件圆角；统计页 `>= 960px` 双列），窄窗（`< 768px`）无缝回退底部标签栏；支持窗口置顶、关闭最小化到托盘、快捷键（`Space`、`Ctrl/Cmd+1–5`、`Ctrl/Cmd+,`、`Esc`）与纯键盘 `:focus-visible` 焦点环。
- **轻量标签与记录**：支持开始前、专注中、结束后自由选择/更换/留空标签；记录页提供今日与本周汇总（含超时心流贡献）及按日分组时间轴。
- **可选 Docker 自建账号与双向同步**：保持离线优先与专注零打扰；Android 与桌面端共用 Rust 同步内核，支持单容器自建 `flowis-server`（Axum + SQLite）增量同步事项、专注记录与跨设备偏好。部署指南见 [docs/self-hosting.md](docs/self-hosting.md)。

## 环境要求

- Node.js 22+ & `pnpm`
- Rust stable（桌面端 Linux 构建另需 `libwebkit2gtk-4.1-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev`、`libgtk-3-dev`、`libssl-dev`、`patchelf`、`pkg-config`；Android 编译目标含 `aarch64-linux-android`、`armv7-linux-androideabi`、`i686-linux-android`、`x86_64-linux-android`）
- JDK 17+（`JAVA_HOME`，仅 Android 构建需要）
- Android SDK & NDK 27+（`ANDROID_HOME`、`NDK_HOME`，仅 Android 构建需要）

## 常用命令

```bash
# 安装前端依赖
pnpm install

# 纯浏览器 UI 预览（内置与 Rust 状态机同构的内存模拟层）
pnpm dev

# 完整本地门禁（版本一致性 + 类型检查 + 前端/脚本单测 + 构建 + Rust fmt/clippy/test）
pnpm check

# 分项检查
pnpm version:check
pnpm typecheck
pnpm test
pnpm build
pnpm check:rust

# 同步升级版本号（package.json / Cargo.toml / Cargo.lock / tauri.conf.json）
pnpm version:bump patch

# 桌面端本地开发与打包（Windows / macOS / Linux）
pnpm desktop:dev
pnpm desktop:build

# 构建单架构（arm64-v8a）精简 Release APK（推荐真机安装）
# 注：未配置正式 keystore 时本地会自动回退 debug 签名并打印警告；正式签名与云端发版见 docs/release.md
JAVA_HOME="$HOME/.local/jdk" \
ANDROID_HOME="$HOME/Android/Sdk" \
NDK_HOME="$HOME/Android/Sdk/ndk/27.3.13750724" \
pnpm android:build:release
```

生成的单架构安装包位于 `src-tauri/gen/android/app/build/outputs/apk/universal/release/`（构建时仅包含 `arm64-v8a`）。如需多架构发布包，去掉 `--target aarch64` 或加上 `--split-per-abi`。

## 测试与发版流程

完整的 CI 门禁说明、Android 正式 Keystore 配置、GitHub Releases 自动发版步骤与真机验收清单见 [docs/release.md](docs/release.md)。
