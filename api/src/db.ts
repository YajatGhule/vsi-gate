import type { Pool } from "pg";
import type { PGlite } from "@electric-sql/pglite";

export type Query = (sql: string, params?: unknown[]) => Promise<any[]>;
export interface Db {
  q: Query;
  tx<T>(fn: (q: Query) => Promise<T>): Promise<T>;
}

export function pgDb(pool: Pool): Db {
  return {
    q: async (sql, params) => (await pool.query(sql, params)).rows,
    async tx(fn) {
      const client = await pool.connect();
      let broken: Error | undefined;
      try {
        await client.query("BEGIN");
        const result = await fn(async (sql, params) => (await client.query(sql, params)).rows);
        await client.query("COMMIT");
        return result;
      } catch (e) {
        await client.query("ROLLBACK").catch((r) => (broken = r));
        throw e;
      } finally {
        client.release(broken);
      }
    },
  };
}

export function pgliteDb(pg: PGlite): Db {
  return {
    q: async (sql, params) => (await pg.query(sql, params)).rows as any[],
    tx: (fn) => pg.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows as any[])),
  };
}
