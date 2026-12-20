# Flowis 发版与测试手册（Android）

Flowis 通过 GitHub Actions 自动构建并分发单架构（`arm64-v8a`）正式签名 Android APK（`Flowis-vX.Y.Z-arm64-v8a.apk`）及 `SHA256SUMS.txt` 至 GitHub Releases。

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

### 1.2 配置 GitHub Actions Secrets

使用 `gh` CLI 将密钥写入仓库 Secrets（或前往 GitHub 仓库 `Settings -> Secrets and variables -> Actions` 手动添加）：

```bash
base64 -w 0 "$HOME/.secrets/flowis/flowis-release.keystore" | gh secret set ANDROID_KEYSTORE_BASE64
gh secret set ANDROID_KEYSTORE_PASSWORD
gh secret set ANDROID_KEY_ALIAS           # 例如 flowis
gh secret set ANDROID_KEY_PASSWORD        # PKCS12 密钥库请与 STORE_PASSWORD 保持一致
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

### 3.3 发版前演练与真机验收（推荐）

在正式打 tag 前，可在 GitHub Actions 页面手动触发 **Release Android APK**（[.github/workflows/release.yml](../.github/workflows/release.yml)），保持默认 `dry_run = true`：
1. 云端会完整跑通质量门禁、正式 keystore 签名、`apksigner` 反 debug 证书校验及 `aapt2` 版本号校验。
2. 从该次运行的 Actions Artifacts 下载 `Flowis-vX.Y.Z-arm64-v8a-dry-run`，传输到 Android 真机跑完下方 **第 4 节验收清单**。

### 3.4 推送正式 Tag 自动发布

确认真机验收无误后推送正式版本 tag：

```bash
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
```

GitHub Actions 将自动：
1. 校验 tag 与 4 处版本号一致并复跑 `pnpm check`。
2. 以 `REQUIRE_RELEASE_SIGNING=true` 构建正式签名 `arm64-v8a` APK。
3. 验证签名非 debug 证书且 `versionName` 与 tag 匹配。
4. 创建正式 GitHub Release，上传 `Flowis-vX.Y.Z-arm64-v8a.apk`、`SHA256SUMS.txt`、`latest.json`（供 Android 客户端检查更新与校验哈希）并生成 Release Notes。

---

## 4. Android 真机发版验收清单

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

---

## 5. 发版回退

若误推 `vX.Y.Z` tag 或发现阻断级缺陷需要撤回 GitHub Release：

```bash
gh release delete vX.Y.Z --yes
git push origin :refs/tags/vX.Y.Z
git tag -d vX.Y.Z
```

> 注意：已被用户下载安装的 APK 无法远程撤回；修复问题后建议推进一个新 patch 版本号（如 `vX.Y.(Z+1)`）重新发布，避免复用曾对外暴露过的版本号。
