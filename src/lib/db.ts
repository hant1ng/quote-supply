import { AsyncLocalStorage } from "node:async_hooks";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";

type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
};

const txStore = new AsyncLocalStorage<Queryable>();
const cache = globalThis as unknown as {
  dbPool?: pg.Pool;
  dbLocal?: Promise<PGlite>;
  dbReady?: Promise<void>;
};

function publishedRuntime(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

function discreteConfig(): pg.PoolConfig | null {
  const host = process.env.PGHOST?.trim() ?? "";
  if (!host) return null;
  return {
    host,
    port: Number(process.env.PGPORT || 5432),
    user: process.env.PGUSER,
    password: process.env.PGPASSWORD,
    database: process.env.PGDATABASE,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
    keepAlive: true,
  };
}

function databaseUrl(): string {
  return process.env.DATABASE_URL?.trim() ?? "";
}

function urlConfig(relaxedSsl = false): pg.PoolConfig | null {
  const raw = databaseUrl();
  if (!raw) return null;
  if (!relaxedSsl) return { connectionString: raw, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000, keepAlive: true };
  // pg 8 treats sslmode=require as verify-full, and a URL sslmode overrides Pool.ssl.
  // Hosted databases often present a certificate Node does not already trust.
  try {
    const parsed = new URL(raw);
    parsed.searchParams.delete("sslmode");
    return { connectionString: parsed.toString(), ssl: { rejectUnauthorized: false }, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000, keepAlive: true };
  } catch {
    return { connectionString: raw, ssl: { rejectUnauthorized: false }, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 8_000, keepAlive: true };
  }
}

function usingPostgres(): boolean {
  return discreteConfig() !== null || databaseUrl() !== "";
}

function errorCode(error: unknown): string {
  if (!error || typeof error !== "object" || !("code" in error)) return "";
  return String((error as { code?: unknown }).code ?? "");
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shouldRetryWithRelaxedSsl(error: unknown): boolean {
  const code = errorCode(error);
  const message = errorMessage(error);
  return (
    /SELF_SIGNED|UNABLE_TO_VERIFY|CERT_|DEPTH_ZERO/i.test(code) ||
    /self-signed certificate|unable to verify|certificate/i.test(message)
  );
}

async function probe(config: pg.PoolConfig): Promise<pg.Pool> {
  const pool = new pg.Pool(config);
  try {
    const client = await pool.connect();
    client.release();
    return pool;
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw error;
  }
}

async function openPool(): Promise<pg.Pool> {
  if (cache.dbPool) return cache.dbPool;
  const attempts: pg.PoolConfig[] = [];
  const discrete = discreteConfig();
  const url = urlConfig();
  if (discrete) attempts.push(discrete);
  if (url) attempts.push(url);
  let lastError: unknown;
  for (const config of attempts) {
    try {
      cache.dbPool = await probe(config);
      return cache.dbPool;
    } catch (error) {
      lastError = error;
    }
  }
  const relaxed = urlConfig(true);
  if (relaxed && lastError && shouldRetryWithRelaxedSsl(lastError)) {
    cache.dbPool = await probe(relaxed);
    return cache.dbPool;
  }
  throw lastError ?? new Error("未配置数据库连接");
}

async function pool(): Promise<pg.Pool> {
  return openPool();
}

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  await ready();
  const tx = txStore.getStore();
  if (tx) return (await tx.query(text, params)).rows as T[];
  if (usingPostgres()) {
    return (await (await pool()).query(text, params)).rows as T[];
  }
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return (await (await cache.dbLocal).query<T>(text, params)).rows;
}

export async function sqlOne<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await sql<T>(text, params);
  return rows[0] ?? null;
}

export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  await ready();
  if (txStore.getStore()) return fn();
  if (usingPostgres()) {
    const client = await (await pool()).connect();
    try {
      await client.query("begin");
      const result = await txStore.run(client, fn);
      await client.query("commit");
      return result;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  const db = await localDb();
  return db.transaction(async (tx) =>
    txStore.run(
      {
        query: (text, params) => tx.query(text, params ?? []),
      },
      fn,
    ),
  );
}

async function localDb(): Promise<PGlite> {
  cache.dbLocal ??= startLocal().catch((error: unknown) => {
    cache.dbLocal = undefined;
    throw error;
  });
  return cache.dbLocal;
}

async function ready(): Promise<void> {
  cache.dbReady ??= init().catch((error: unknown) => {
    cache.dbReady = undefined;
    throw error;
  });
  await cache.dbReady;
}

async function init(): Promise<void> {
  if (usingPostgres()) {
    await migratePostgres(await pool());
    return;
  }
  const building =
    process.env.npm_lifecycle_event === "build" || process.env.NEXT_PHASE === "phase-production-build";
  if (publishedRuntime() && !building) {
    throw new Error("DATABASE_URL is not set: declare the database in cursor-app.json and publish again");
  }
  await localDb();
}

async function startLocal(): Promise<PGlite> {
  // Production builds run several workers, and two processes writing one
  // PGlite folder corrupt it. Published hosts use Postgres; local `next dev`
  // keeps the on-disk database.
  const db = new PGlite(process.env.NODE_ENV === "production" ? undefined : ".pglite");
  try {
    await db.exec("create table if not exists schema_migrations (name text primary key)");
    const done = new Set(
      (await db.query<{ name: string }>("select name from schema_migrations")).rows.map((r) => r.name),
    );
    const files = (await readdir("migrations").catch(() => [])).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files.filter((f) => !done.has(f))) {
      const migration = await readFile(`migrations/${file}`, "utf8");
      await db.transaction(async (tx) => {
        await tx.exec(migration);
        await tx.query("insert into schema_migrations (name) values ($1)", [file]);
      });
    }
    return db;
  } catch (error) {
    await db.close().catch(() => undefined);
    throw error;
  }
}

async function migratePostgres(db: pg.Pool): Promise<void> {
  const client = await db.connect();
  try {
    await client.query(
      "create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())",
    );
    const files = (await readdir("migrations").catch(() => [])).filter((file) => file.endsWith(".sql")).sort();
    const done = new Set((await client.query<{ name: string }>("select name from schema_migrations")).rows.map((row) => row.name));
    if (files.every((file) => done.has(file))) return;
    // Transaction-scoped locks work through a transaction pooler. Session locks do not.
    for (const file of files) {
      await client.query("begin");
      try {
        await client.query("select pg_advisory_xact_lock(7272741)");
        const applied = await client.query<{ name: string }>("select name from schema_migrations where name = $1", [file]);
        if (applied.rows.length === 0) {
          const migration = await readFile(`migrations/${file}`, "utf8");
          await client.query(migration);
          await client.query("insert into schema_migrations (name) values ($1)", [file]);
        }
        await client.query("commit");
      } catch (error) {
        await client.query("rollback").catch(() => undefined);
        throw error;
      }
    }
  } finally {
    client.release();
  }
}

export function num(value: unknown): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}
