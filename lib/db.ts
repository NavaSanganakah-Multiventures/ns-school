import { Pool, neonConfig } from '@neondatabase/serverless';

/**
 * Minimal connection surface we rely on. `PoolClient` from
 * @neondatabase/serverless satisfies it; tests inject an embedded
 * Postgres (PGlite) with the same shape.
 */
export interface SqlConn {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[] }>;
  release?(): void;
}

export interface SqlPool {
  connect(): Promise<SqlConn>;
}

let pool: SqlPool | null = null;
let injected: SqlPool | null = null;

/** Tests only. Pass null to fall back to the real Neon pool. */
export function setPoolForTesting(p: SqlPool | null): void {
  injected = p;
  pool = null;
}

function getPool(): SqlPool {
  if (injected) return injected;
  if (pool) return pool;

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  if (!url.includes('-pooler')) {
    console.warn('[db] DATABASE_URL is not a Neon POOLED string (host should contain "-pooler").');
  }
  const WS = (globalThis as { WebSocket?: unknown }).WebSocket;
  if (!WS) {
    throw new Error('No WebSocket implementation found. In Node set globalThis.WebSocket from "ws" first.');
  }
  neonConfig.webSocketConstructor = WS as never;
  pool = new Pool({ connectionString: url, max: 4 }) as unknown as SqlPool;
  return pool;
}

/**
 * Every tenant-scoped query MUST go through this.
 * Sets app.tenant_id inside a transaction so RLS scopes the connection.
 * If tenantId is empty the transaction is refused — RLS is fail-closed anyway,
 * but we never want an accidental "unset means everything" path.
 */
export async function withTenant<T>(tenantId: string, fn: (c: SqlConn) => Promise<T>): Promise<T> {
  if (!tenantId) throw new Error('withTenant: tenantId is required');
  const c = await getPool().connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenantId]);
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release?.();
  }
}

/** Non-tenant-scoped query (the tenants registry only). */
export async function queryGlobal<T = Record<string, unknown>>(
  sql: string,
  params?: unknown[],
): Promise<T[]> {
  const c = await getPool().connect();
  try {
    const { rows } = await c.query<T>(sql, params);
    return rows;
  } finally {
    c.release?.();
  }
}
