import type { Pool, PoolClient, QueryResultRow } from "pg";

type StatementData = { sql: string; values: unknown[] };

const AUTO_ID_TABLES = new Set([
  "users", "notifications", "audit_log", "option_lists", "navigation_items",
  "branches", "password_change_requests", "login_attempts",
  "custom_fields", "custom_field_values",
]);

function sqlForPostgres(sql: string) {
  let output = sql
    .replace(/datetime\('now',\s*\?\)/g, "CURRENT_TIMESTAMP + (?::text)::interval")
    .replace(/datetime\('now'\s*,\s*'([+-]\d+)\s+(minutes?|hours?|days?)'\)/g, "CURRENT_TIMESTAMP + INTERVAL '$1 $2'")
    .replace(/datetime\('now'\)/g, "CURRENT_TIMESTAMP")
    .replace(/INSERT OR IGNORE INTO\s+([\w_]+)\s*(\([^;]+?\))\s*VALUES\s*(\([^;]+?\))/gi, "INSERT INTO $1 $2 VALUES $3 ON CONFLICT DO NOTHING");

  let index = 0;
  output = output.replace(/\?/g, () => `$${++index}`);
  return output;
}

function insertTable(sql: string) {
  return sql.match(/^\s*INSERT\s+(?:OR\s+IGNORE\s+)?INTO\s+([\w_]+)/i)?.[1]?.toLowerCase();
}

async function execute<T extends QueryResultRow>(db: Pool | PoolClient, statement: StatementData, wantsId = false) {
  let text = sqlForPostgres(statement.sql);
  const table = insertTable(text);
  if (wantsId && table && AUTO_ID_TABLES.has(table) && !/\bRETURNING\b/i.test(text)) text += " RETURNING id";
  const result = await db.query<T>(text, statement.values);
  const id = (result.rows[0] as { id?: number } | undefined)?.id;
  return { result, id };
}

class PostgresStatement implements D1PreparedStatement {
  constructor(private readonly db: Pool | PoolClient, private readonly data: StatementData) {}

  bind(...values: unknown[]) { return new PostgresStatement(this.db, { ...this.data, values }); }

  async all<T = unknown>(): Promise<D1Result<T>> {
    const { result } = await execute(this.db, this.data);
    return { results: result.rows as T[], success: true, meta: { changes: result.rowCount || 0 } };
  }

  async first<T = unknown>(): Promise<T | null> {
    const { result } = await execute(this.db, this.data);
    return (result.rows[0] as T | undefined) || null;
  }

  async run(): Promise<D1Result> {
    const { result, id } = await execute(this.db, this.data, true);
    return { results: [], success: true, meta: { changes: result.rowCount || 0, ...(id ? { last_row_id: id } : {}) } };
  }

  raw() { return this.data; }
}

export class PostgresD1 implements D1Database {
  constructor(private readonly db: Pool) {}

  prepare(sql: string): D1PreparedStatement {
    return new PostgresStatement(this.db, { sql, values: [] });
  }

  async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
    const client = await this.db.connect();
    try {
      await client.query("BEGIN");
      const results: D1Result<T>[] = [];
      for (const statement of statements) {
        if (!(statement instanceof PostgresStatement)) throw new Error("عبارة قاعدة البيانات غير مدعومة");
        const { result, id } = await execute(client, statement.raw(), true);
        results.push({ results: result.rows as T[], success: true, meta: { changes: result.rowCount || 0, ...(id ? { last_row_id: id } : {}) } });
      }
      await client.query("COMMIT");
      return results;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
