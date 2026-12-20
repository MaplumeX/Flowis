# Flowis 发版与测试手册（Android & 桌面端）

Flowis 通过 GitHub Actions 原子构建并分发：
- **Android**：单架构（`arm64-v8a`）正式签名 APK（`Flowis-vX.Y.Z-arm64-v8a.apk`）及 `latest.json`
- **桌面端**：Windows（`x86_64` NSIS `.exe`）、macOS（`aarch64` / `x86_64` `.dmg` 与 `.app.tar.gz`）、Linux（`x86_64` `.AppImage` 与 `.deb`）及 `desktop-latest.json`（minisign 签名）
- **汇总校验**：统一 `SHA256SUMS.txt` 至同一 GitHub Release。

---

## 1. 一次性初始化（正式 Release Keystore 与 GitHub Secrets）

Flowis 无云同步，全部专注记录存储在本地 SQLite 中。**必须从首个正式版本起锁定唯一的 Release Keystore**，以保证后续版本无损覆盖升级；若丢失该密钥文件，现有 `com.flowis.app` 用户将无法覆盖安装。

### 1.1 生成正式 Keystore（PKCS12）

> 注意：JDK 17 默认创建 PKCS12 格式密钥库，要求 `storepass` 与 `keypass` **完全一致**。请在仓库目录之外生成，切勿提交到 Git。

```bash
mkdir -p "$HOME/.secrets/flowis"
keytool -genkeypair -v \
  -storetype PKCS12 \
  -keystore "$HOME/.secrets/flowis/flowis-release.keystore" \
  -alias flowis \
  -keyalg RSA -keysize 2048 -validity 10000
```

生成后请立即完成**离线多重备份**（如密码管理器附件 + 加密云盘/离线存储），记录好密钥文件、密码与 alias。

### 1.2 配置 GitHub Actions Secrets（Android + 桌面端 minisign）

使用 `gh` CLI 将 Android 签名密钥写入仓库 Secrets（或前往 GitHub 仓库 `Settings -> Secrets and variables -> Actions` 手动添加）：

```bash
base64 -w 0 "$HOME/.secrets/flowis/flowis-release.keystore" | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD
gh secret set ANDROID_KEY_ALIAS           # 例如 flowis
gh secret set ANDROID_KEY_PASSWORD        # PKCS12 密钥库请与 STORE_PASSWORD 保持一致
```

为桌面端签名热更新（`tauri-plugin-updater`）生成免费 **minisign** 密钥对（切勿提交私钥至仓库，请离线备份）：

```bash
mkdir -p "$HOME/.secrets/flowis"
pnpm tauri signer generate -w "$HOME/.secrets/flowis/flowis-updater.key"
```

将公钥与私钥配置到 GitHub Secrets（正式推送 `vX.Y.Z` tag 时必须齐全；本地 `pnpm desktop:build` 不强依赖）：

```bash
gh secret set TAURI_SIGNING_PRIVATE_KEY < "$HOME/.secrets/flowis/flowis-updater.key"
gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD   # 生成时未设密码可为空字符串
gh secret set TAURI_UPDATER_PUBKEY                 # 填入生成的 .pub 单行公钥内容
```

### 1.3 可选：配置本机正式签名构建

如需在本机构建正式签名 APK，复制模板并填入真实路径与密码（`keystore.properties` 已在 [src-tauri/gen/android/.gitignore](../src-tauri/gen/android/.gitignore) 中忽略）：

```bash
cp src-tauri/gen/android/keystore.properties.example src-tauri/gen/android/keystore.properties
```

或通过环境变量注入：

```bash
FLOWIS_KEYSTORE_PATH="$HOME/.secrets/flowis/flowis-release.keystore" \
FLOWIS_KEYSTORE_PASSWORD="..." \
FLOWIS_KEY_ALIAS="flowis" \
FLOWIS_KEY_PASSWORD="..." \
REQUIRE_RELEASE_SIGNING=true \
pnpm android:build:release
```

未配置密钥且未设置 `REQUIRE_RELEASE_SIGNING=true` 时，本地 `pnpm android:build:release` 会打印警告并回退使用 `debug` 签名，仅供本地调试体积/R8 混淆，**切勿对外分发**。

---

## 2. 日常测试门禁

- **本地一键总检**（推荐在提交 PR 和打 tag 前执行）：
  ```bash
  pnpm check
  ```
  依次执行：`pnpm version:check`、`pnpm typecheck`、`pnpm test`、`pnpm build`、`pnpm check:rust`（含主 crate 与 `tauri-plugin-focus-service` 的 `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings`、`cargo test`）。
- **云端 PR / 主干 CI**（[.github/workflows/ci.yml](../.github/workflows/ci.yml)）：
  - 每次 PR / push 至 `main` 必跑 `quality`（`pnpm check`）。
  - 改动触及 `src-tauri/**`、`package.json`、`pnpm-lock.yaml` 或 `.github/workflows/ci.yml` 时，自动额外运行 `android-build-check`，在云端验证 `aarch64` Android Debug APK 编译。
  - 改动触及 `src-tauri/**`、`src/**`、`index.html`、`vite.config.ts`、`tsconfig.json`、`package.json`、`pnpm-lock.yaml` 或 `.github/workflows/ci.yml` 时，自动额外运行 `desktop-build-check` 矩阵（`windows-latest`、`macos-latest`、`ubuntu-22.04`）验证三端桌面编译。

---

## 3. 标准发版流程

Flowis 仅采用稳定语义化版本 `vX.Y.Z`（不使用 `-rc.N` 预发布分支），Tauri v2 自动由 `X.Y.Z` 推导单调递增的 Android `versionCode`。

### 3.1 同步升级版本号

```bash
# 支持 patch / minor / major 或显式 X.Y.Z（如 0.2.0）
pnpm version:bump patch
```

脚本会原子同步更新以下 4 个文件并校验一致性：
- `package.json`
- `src-tauri/tauri.conf.json`
- `src-tauri/Cargo.toml`
- `src-tauri/Cargo.lock`（`flowis` 条目）

### 3.2 本地校验并合入 `main`

```bash
pnpm check
git add package.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore(release): vX.Y.Z"
git push origin main
```

### 3.3 发版前演练与多端验收（推荐）

在正式打 tag 前，可在 GitHub Actions 页面手动触发 **Release (Android, Desktop & Sync Server)**（[.github/workflows/release.yml](../.github/workflows/release.yml)），保持默认 `dry_run = true`：
1. 云端会并行跑通质量门禁、Android 正式签名 APK（含 `apksigner` 反 debug 校验与 `latest.json`）及 4 个桌面目标（`windows-x86_64`、`darwin-aarch64`、`darwin-x86_64`、`linux-x86_64`，基于 Ubuntu 22.04）。若尚未配置 minisign Secrets，`dry_run` 会以无签名模式打包并打印警告，不会阻塞编译演练。
2. 从该次运行的 Actions Artifacts 下载 `Flowis-vX.Y.Z-all-dry-run`，分别在 Android 与桌面真机跑完下方 **第 4 节验收清单**。

### 3.4 推送正式 Tag 自动发布

确认验收无误后推送正式版本 tag：

```bash
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

GitHub Actions 将自动：
1. 校验 tag 与 4 处版本号一致并复跑 `pnpm check`。
2. 并行构建 Android 签名 APK（生成 `latest.json`）与 4 个签名桌面端安装包/更新包（注入 `plugins.updater.pubkey` 与 `createUpdaterArtifacts: true`）。
3. 由 `publish-release` 统一汇总 `desktop-latest.json`、保留 Android `latest.json`、合并 `SHA256SUMS.txt`，并原子创建单一 GitHub Release（含未付费公证 macOS 首次打开的 Gatekeeper 指引）。

---

## 4. 真机发版验收清单

### 4.1 Android 真机验收

每次发版前在 Android 真机按以下清单逐项确认：

- [ ] **安装与覆盖升级**：
  - 全新安装可正常启动；
  - 若手机已安装上一正式版，直接覆盖安装成功，且已有历史专注记录、事项与设置完整保留。
- [ ] **选时与开始**：滑动标尺（`1–120m`）与快捷锚点（`15 / 25 / 45 / 60m`）响应跟手，不绑事项可直接开始专注。
- [ ] **锁屏与后台保活**：开始 1–2 分钟倒计时后熄屏或切到后台，通知栏前台服务常驻显示；到点时能准时触发声音/震动轻提醒，无阻断弹窗。
- [ ] **缓冲期与心流超时**：到点后不立即结束，确认缓冲期结束后平滑切入暖琥珀 `+MM:SS` 正向心流计时，且结束后记录中的总时长与超时贡献准确。
- [ ] **暂停与提前结束**：暂停后不累加专注时长；暂停态点击结束可正常收尾；不足 60 秒提前结束按预期丢弃且不污染历史记录。
- [ ] **事项与后绑定**：开始前、专注中及结束后快捷条均可选择/更换/清空事项，事项归档/恢复不影响历史记录展示。
- [ ] **强杀冷启动恢复**：专注进行中从多任务卡片划掉应用（或强停）后重新打开，计时状态与已流逝时长准确恢复。
- [ ] **Android 系统返回手势**：弹窗打开时右滑/返回先关闭弹窗；子标签页返回回到计时页；计时主屏按预期响应退出/后台行为。
- [ ] **应用内自动更新与关于页**：
  - 设置页底部进入「关于 Flowis」，版本信息、外链跳转正常，返回手势回到设置页；
  - 自动检查在专注/缓冲/心流超时态零打扰，仅在空闲态显示设置圆点与可关闭轻提示；
  - 首次更新引导授予「允许安装未知应用」；下载进度实时更新、可取消；覆盖安装后本地 SQLite 记录完整保留；
  - 断网或校验不匹配时给出错误提示、自动清理损坏包，并可通过浏览器下载兜底。

### 4.2 桌面端（Windows / macOS / Linux）验收

- [ ] **单实例与窗口行为**：双击二次启动聚焦已有主窗口；默认 `960×680` 居中原生标题栏，浅/深主题同步标题栏外观；窗口置顶按钮与设置开关同步生效。
- [ ] **系统托盘与关闭保护**：托盘 tooltip（及 macOS 菜单栏）实时显示倒计时/`+MM:SS`/暂停状态；托盘「开始/暂停/继续/结束」正确联动主界面（提前结束/`< 60s` 拉起窗口弹确认）；Windows/Linux 默认点 `×` 隐藏到托盘，关闭该开关后进行中点 `×` 弹确认框；macOS 点红叉隐藏、`Cmd+Q` 退出。
- [ ] **到点提醒与沉浸全屏**：最小化到托盘后倒计时归零，准时收到原生系统通知 + 轻音（`仅通知` 无声、`静音` 静默，无重复响铃）；进入沉浸全屏隐藏 Rail 与系统栏，按 `Esc` 退出。
- [ ] **键盘可达性与快捷键**：鼠标点击无焦点外框，键盘 `Tab` 显示清晰 `2px` 焦点环；`Space` 在空闲/专注/暂停/超时生效（缓冲期与输入框/弹窗内不误触）；`Ctrl/Cmd+1–4` 切换 4 个根标签。
- [ ] **响应式布局**：`>= 960px` 统计页下半双列；`768–959px` 保留左 Rail 单列；拉窄 `< 768px` 无缝切回底部导航栏。
- [ ] **桌面签名自动更新与跨端同步**：核查 `desktop-latest.json` 含 4 个平台签名条目，旧版升级提示与重启应用流程正常；连接自建 `flowis-server` 后确认 `cue_mode` 映射及 `close_to_tray`/`always_on_top` 本机隔离不污染 Android。

---

## 5. 发版回退

若误推 `vX.Y.Z` tag 或发现阻断级缺陷需要撤回 GitHub Release：

```bash
gh release delete vX.Y.Z --yes
git push origin :refs/tags/vX.Y.Z
git tag -d vX.Y.Z
```

> 注意：已被用户下载安装的 APK 无法远程撤回；修复问题后建议推进一个新 patch 版本号（如 `vX.Y.(Z+1)`）重新发布，避免复用曾对外暴露过的版本号。
