# 销采台部署说明

销采台是订单、采购、送货和对账工作台。自托管时使用独立登录，不依赖外部账号。

部署前请准备好自己的管理员密码和会话密钥。`.env.example` 里的 `change_me_please`、`change_me_to_a_long_random_string` 只是占位示例，上线前必须改掉。

## 方式一：Docker Compose 一键部署

需要已安装 Docker 和 Docker Compose。

```bash
cp .env.example .env
```

编辑 `.env`，至少修改：

- `AUTH_PASSWORD`：不要使用 `change_me_please`（也可继续写 `ADMIN_PASSWORD`）
- `SESSION_SECRET`：至少 32 个字符，不要使用示例占位值
- `POSTGRES_PASSWORD`

然后启动：

```bash
docker compose up -d --build
```

浏览器打开 `http://服务器地址:3000`，使用 `.env` 中的账号密码登录。应用启动时会自动执行数据库迁移。

查看状态和日志：

```bash
docker compose ps
docker compose logs -f app
```

停止服务：

```bash
docker compose down
```

数据保存在 Docker 卷 `pgdata` 中。`docker compose down` 不会删除该卷；不要加 `-v`，除非确定要清空数据库。

## 方式二：Linux 直接部署

需要 Node.js 20 或更高版本。数据库可用 PostgreSQL，也可以先用内置 PGlite 做单机试用。

### 使用 PostgreSQL

1. 安装并创建数据库，例如库名 `xiaocai`、用户 `xiaocai`。
2. 复制环境变量并修改密码和密钥：

```bash
cp .env.example .env
```

把数据库连接改成实际地址。密码里如果有 `@`、`:`、`/` 等字符，优先使用分开的 `PG*` 变量：

```bash
PGHOST=127.0.0.1
PGPORT=5432
PGUSER=xiaocai
PGPASSWORD=你的数据库密码
PGDATABASE=xiaocai
AUTH_MODE=standalone
AUTH_USERNAME=admin
AUTH_PASSWORD=你的管理员密码
SESSION_SECRET=至少三十二位的随机字符串
```

也可以继续使用 `DATABASE_URL`，但密码中的特殊字符需要先做 URL 编码。

3. 安装依赖、构建并启动：

```bash
npm ci
npm run build
set -a
. ./.env
set +a
node scripts/migrate.mjs
npm start
```

### 使用内置 PGlite

不设置 `DATABASE_URL` 时，数据写在项目目录的 `.pglite/`。适合试用，正式使用建议改用 PostgreSQL。仍需设置 `AUTH_MODE=standalone`、`AUTH_PASSWORD` 和 `SESSION_SECRET`。

### 使用 PM2 常驻

```bash
npm install -g pm2
pm2 start npm --name xiaocaitai -- start
pm2 save
pm2 startup
```

### 使用 Nginx 反向代理 HTTPS

示例配置：

```nginx
server {
  listen 443 ssl;
  server_name erp.example.com;

  ssl_certificate     /etc/nginx/certs/fullchain.pem;
  ssl_certificate_key /etc/nginx/certs/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
  }
}
```

启用 HTTPS 后，在 `.env` 中设置 `COOKIE_SECURE=1`，然后重启应用。

## 数据备份

PostgreSQL 备份：

```bash
pg_dump -Fc -h 127.0.0.1 -U xiaocai xiaocai > xiaocai-$(date +%F).dump
```

Docker Compose 环境可改为：

```bash
docker compose exec -T db pg_dump -Fc -U xiaocai xiaocai > xiaocai-$(date +%F).dump
```

恢复：

```bash
pg_restore -h 127.0.0.1 -U xiaocai -d xiaocai --clean --if-exists xiaocai-日期.dump
```

如果使用 PGlite，停止应用后备份整个 `.pglite/` 目录。

建议每天备份一次，并定期在另一台机器上试恢复。

## 日常升级

1. 先按上一节备份数据库。
2. 替换程序文件，保留 `.env`、数据库卷或 `.pglite/`。
3. Docker Compose：

```bash
docker compose up -d --build
```

4. 直接部署：

```bash
npm ci
npm run build
node scripts/migrate.mjs
pm2 restart xiaocaitai
```

迁移脚本只会追加执行尚未应用的 `migrations/*.sql`，不会清空已有业务数据。
