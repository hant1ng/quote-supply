import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

function loadEnvFile() {
  if (!existsSync(".env")) return;
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const index = trimmed.indexOf("=");
    if (index <= 0) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (process.env[key] == null || process.env[key] === "") process.env[key] = value;
  }
}

function discreteConfig() {
  const host = process.env.PGHOST?.trim() ?? "";
  if (!host) return null;
  return {
    host,
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE,
  };
}

function urlConfig(relaxedSsl = false) {
  const unpooled = process.env.DATABASE_URL_UNPOOLED?.trim() ?? "";
  const url = process.env.DATABASE_URL?.trim() ?? "";
  const raw = unpooled || url;
  if (!raw) return null;
  if (!relaxedSsl) return { connectionString: raw };
  // pg 8 treats sslmode=require as verify-full. Hosted databases may present a
  // certificate Node does not already trust, so retry without URL sslmode.
  try {
    const parsed = new URL(raw);
    parsed.searchParams.delete("sslmode");
    return { connectionString: parsed.toString(), ssl: { rejectUnauthorized: false } };
  } catch {
    return { connectionString: raw, ssl: { rejectUnauthorized: false } };
  }
}

function shouldRetryWithRelaxedSsl(error) {
  const code = error && typeof error === "object" && "code" in error ? String(error.code ?? "") : "";
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    /SELF_SIGNED|UNABLE_TO_VERIFY|CERT_|DEPTH_ZERO/i.test(code) ||
    /self-signed certificate|unable to verify|certificate/i.test(message)
  );
}

function clientConfigs() {
  // Docker sets PG* so passwords with special characters stay intact.
  // The published host sets DATABASE_URL. If both exist, try PG* first and
  // fall back to the URL so a stray PGHOST cannot fail the build.
  return [discreteConfig(), urlConfig()].filter(Boolean);
}

loadEnvFile();

const files = (await readdir("migrations").catch(() => []))
  .filter((f) => f.endsWith(".sql"))
  .sort();
const configs = clientConfigs();
if (configs.length === 0) {
  console.log("migrate: 未设置 DATABASE_URL 或 PGHOST，跳过 PostgreSQL 迁移。当前环境将使用内置 PGlite。");
  process.exit(0);
}
if (files.length === 0) {
  console.log("migrate: 没有可执行的 migrations/*.sql");
  process.exit(0);
}

async function connect(config) {
  const client = new pg.Client(config);
  await client.connect();
  return client;
}

let client;
let lastError;
for (const config of configs) {
  try {
    client = await connect(config);
    break;
  } catch (error) {
    lastError = error;
    const mode = config.connectionString ? "DATABASE_URL" : "PGHOST";
    console.error(`migrate: ${mode} 连接失败`);
  }
}
if (!client && lastError && shouldRetryWithRelaxedSsl(lastError)) {
  const relaxed = urlConfig(true);
  if (relaxed) {
    try {
      client = await connect(relaxed);
    } catch (error) {
      lastError = error;
      console.error("migrate: DATABASE_URL 连接失败");
    }
  }
}
if (!client) {
  console.error("migrate: 无法连接 PostgreSQL");
  process.exit(1);
}
try {
  await client.query("set lock_timeout = '60s'");
  await client.query("select pg_advisory_lock(7272741)");
  await client.query(
    "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
  );
  const done = new Set((await client.query("select name from schema_migrations")).rows.map((r) => r.name));
  for (const file of files.filter((f) => !done.has(f))) {
    await client.query("begin");
    try {
      await client.query(await readFile(`migrations/${file}`, "utf8"));
      await client.query("insert into schema_migrations (name) values ($1)", [file]);
      await client.query("commit");
      console.log(`migrate: applied ${file}`);
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "migrate: 迁移失败");
  process.exitCode = 1;
} finally {
  await client.end();
}
