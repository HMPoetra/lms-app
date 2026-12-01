/**
 * Database connection pool abstraction ready for built-in SQLite (`node:sqlite`),
 * PostgreSQL (`pg`), or MySQL (`mysql2/promise`).
 * Defaults to persistent SQLite (`DB_MODE=sqlite`) so operational state is always
 * persisted server-side out-of-the-box without requiring an external DB daemon.
 */

export type DbEngineMode = "sqlite" | "postgres" | "mysql" | "dummy";

export interface DbPoolConfig {
  mode: DbEngineMode;
  maxConnections: number;
  connectionTimeoutMs: number;
  idleTimeoutMs: number;
  sslEnabled: boolean;
  sqlitePath: string;
}

export function resolveDbPoolConfig(): DbPoolConfig {
  const rawMode = (process.env.DB_MODE || process.env.DB_ENGINE || "sqlite").toLowerCase();
  const mode: DbEngineMode =
    rawMode === "postgres" || rawMode === "pg"
      ? "postgres"
      : rawMode === "mysql"
      ? "mysql"
      : rawMode === "dummy"
      ? "dummy"
      : "sqlite";

  return {
    mode,
    maxConnections: Math.min(100, Math.max(5, Number(process.env.DB_POOL_MAX || 25))),
    connectionTimeoutMs: Math.max(1000, Number(process.env.DB_CONNECT_TIMEOUT_MS || 5000)),
    idleTimeoutMs: Math.max(5000, Number(process.env.DB_IDLE_TIMEOUT_MS || 30000)),
    sslEnabled: process.env.DB_SSL === "true",
    sqlitePath: process.env.LMS_SQLITE_PATH || "data/lms.sqlite",
  };
}

let pgPoolPromise: Promise<unknown> | null = null;
let mysqlPoolPromise: Promise<unknown> | null = null;

export async function getConfiguredDbPool(): Promise<{
  mode: DbEngineMode;
  pool: unknown | null;
  config: DbPoolConfig;
}> {
  const config = resolveDbPoolConfig();
  if (config.mode === "dummy" || config.mode === "sqlite") {
    return { mode: config.mode, pool: null, config };
  }

  if (config.mode === "postgres") {
    if (!pgPoolPromise) {
      pgPoolPromise = import("pg").then(({ Pool }) => {
        return new Pool({
          connectionString: process.env.DATABASE_URL,
          max: config.maxConnections,
          connectionTimeoutMillis: config.connectionTimeoutMs,
          idleTimeoutMillis: config.idleTimeoutMs,
          ssl: config.sslEnabled
            ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false" }
            : undefined,
        });
      });
    }
    return { mode: "postgres", pool: await pgPoolPromise, config };
  }

  if (!mysqlPoolPromise) {
    mysqlPoolPromise = import("mysql2/promise").then((mysql) => {
      return mysql.createPool({
        uri: process.env.DATABASE_URL,
        connectionLimit: config.maxConnections,
        connectTimeout: config.connectionTimeoutMs,
        waitForConnections: true,
        queueLimit: 200,
      });
    });
  }
  return { mode: "mysql", pool: await mysqlPoolPromise, config };
}
