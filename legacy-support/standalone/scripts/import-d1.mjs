import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";

const source = process.argv[2];
if (!source || !fs.existsSync(source)) {
  console.error("استخدم: node scripts/import-d1.mjs /data/d1-export.sql");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL غير محدد");
  process.exit(1);
}

const temporaryFile = path.join(os.tmpdir(), `techno-fiber-d1-${Date.now()}.sqlite`);
const sqlite = new DatabaseSync(temporaryFile);
const pgPool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const tables = [
  "branches", "users", "user_branch_access", "sessions", "tickets", "daily_installations",
  "app_settings", "option_lists", "navigation_items", "notifications", "audit_log",
  "password_change_requests", "login_attempts", "ticket_edit_locks",
];

try {
  // D1 export يرتّب بعض الجداول الفرعية قبل جدول users؛ نوقف التحقق مؤقتاً
  // داخل SQLite المؤقت فقط، ثم يطبّق PostgreSQL علاقاته الصحيحة عند النقل.
  sqlite.exec("PRAGMA foreign_keys=OFF;");
  sqlite.exec(fs.readFileSync(source, "utf8"));
  const client = await pgPool.connect();
  try {
    await client.query("BEGIN");
    for (const table of tables) {
      const exists = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
      if (!exists) continue;
      const rows = sqlite.prepare(`SELECT * FROM ${table}`).all();
      await client.query(`TRUNCATE TABLE ${table} CASCADE`);
      if (!rows.length) continue;
      const columns = Object.keys(rows[0]);
      const placeholders = columns.map((_, index) => `$${index + 1}`).join(",");
      const insert = `INSERT INTO ${table} (${columns.join(",")}) VALUES (${placeholders})`;
      for (const row of rows) await client.query(insert, columns.map((column) => row[column]));
      if (columns.includes("id") && ["users", "branches", "notifications", "audit_log", "option_lists", "navigation_items", "password_change_requests", "login_attempts"].includes(table)) {
        await client.query(`SELECT setval(pg_get_serial_sequence('${table}', 'id'), COALESCE((SELECT MAX(id) FROM ${table}), 1), true)`);
      }
      console.log(`✓ تم نقل ${rows.length} سجل من ${table}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  console.log("تم نقل بيانات D1 إلى PostgreSQL بنجاح.");
} finally {
  sqlite.close();
  await pgPool.end();
  fs.rmSync(temporaryFile, { force: true });
}
