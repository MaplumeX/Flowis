# Flowis 自建账号与同步服务部署指南

Flowis 支持**本地优先 + 可选账号同步**。你可以用单个 Docker 容器在 NAS、树莓派、家庭服务器或轻量 VPS 上部署 `flowis-server`（Rust Axum + 嵌入式 SQLite，无需外置数据库）。

## 1. 快速启动（Docker Compose）

在仓库根目录（或下载 [docker-compose.yml](../docker-compose.yml) 到任意目录）运行：

```bash
docker compose up -d
docker compose ps
```

默认监听 `8080` 端口，所有用户账号、同步数据与自动生成的 JWT 签名密钥均存储在挂载卷 `/data` 内：

- `/data/flowis-server.db` — SQLite 主数据库（WAL 模式）
- `/data/.jwt_secret` — 首次启动自动生成的随机签名密钥（权限 `0600`）

验证服务健康状态：

```bash
curl http://127.0.0.1:8080/api/v1/health
curl http://127.0.0.1:8080/api/v1/server-info
```

如需从源码本地构建镜像，将 `docker-compose.yml` 中的 `build:` 注释取消后执行：

```bash
docker compose up -d --build
```

## 2. 环境变量说明

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `FLOWIS_BIND` | `0.0.0.0:8080` | 监听地址与端口 |
| `FLOWIS_DATA_DIR` | `/data` | 数据库与密钥存储目录 |
| `FLOWIS_ALLOW_REGISTRATION` | `true` | 是否允许新用户注册（设为 `false` / `0` 关闭） |
| `FLOWIS_INVITE_CODE` | 空 | 可选邀请码；设置后注册时必须提供匹配值 |
| `FLOWIS_JWT_SECRET` | 自动生成 | 可选；留空时自动写入 `/data/.jwt_secret` 并跨重启复用 |
| `FLOWIS_MAX_BODY_BYTES` | `2097152` | 单次请求体大小上限（字节，默认 2MB） |

### 收紧注册权限（推荐）

个人或家庭自用时，建议完成注册后关闭开放注册：

```yaml
environment:
  FLOWIS_ALLOW_REGISTRATION: "false"
```

或开启邀请码模式：

```yaml
environment:
  FLOWIS_ALLOW_REGISTRATION: "true"
  FLOWIS_INVITE_CODE: "your-private-invite-code"
```

修改后执行 `docker compose up -d` 生效。

## 3. HTTPS 反向代理（公网部署强烈推荐）

公网访问请务必通过反向代理启用 HTTPS，避免账号密码与专注记录以明文传输。

### Caddy 示例

```caddyfile
flowis.example.com {
    reverse_proxy 127.0.0.1:8080
}
```

### Nginx 示例

```nginx
server {
    listen 443 ssl http2;
    server_name flowis.example.com;

    ssl_certificate     /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    client_max_body_size 4m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## 4. 局域网 / Tailscale 使用

在家庭局域网（如 `http://192.168.1.20:8080`）、`localhost`、`*.local` 或 Tailscale 内网地址（`100.64.x.x` / `*.ts.net`）上部署时，可直接填写 `http://` 地址并在客户端勾选「允许明文 HTTP 连接」。

Flowis 客户端通过 Rust 核心层发起同步请求，**绕过 WebView CORS 与系统全局代理对内网地址的干扰**，在 Android Release 包和桌面端上均可稳定直连内网容器。

## 5. 备份与恢复

所有服务端数据集中在 `/data` 卷中，备份时建议先短暂停服或使用 SQLite 在线备份命令确保 WAL 刷盘：

```bash
# 方式一：停服复制整个数据卷目录
docker compose stop flowis-server
docker run --rm -v flowis_data:/data -v "$(pwd):/backup" alpine \
  tar czf /backup/flowis-server-backup.tar.gz -C /data .
docker compose start flowis-server
```

恢复时将归档解压回 `flowis_data` 卷并确保属主为 `10001:10001` 即可。

## 6. 忘记密码（容器 CLI 重置）

为保持 Docker 部署零 SMTP 依赖，忘记密码时由服务器管理员通过命令行直接重置（同时自动吊销该账号的所有已登录设备会话）：

```bash
docker exec -it flowis-server flowis-server reset-password <username>
# 按提示输入新密码并按 Ctrl+D（或使用 --password <new-password>）
```

## 7. 客户端连接

1. 打开 Flowis → **设置** → **账号与同步**
2. 输入自建服务器地址（如 `https://flowis.example.com` 或局域网 `http://192.168.1.20:8080`）并点击「检测」
3. 注册或登录后，本机已有事项、专注记录与跨设备偏好将自动与云端合并，且仅在专注空闲态静默增量同步（进行中计时与设备显示设置保持本机独立）。
