/**
 * Database Performance & Stock Consistency Benchmark Script
 * Run against a real PostgreSQL DB loaded with 100,000 or 500,000 products:
 *   node scripts/benchmark-db.mjs
 */
import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const { Pool } = pg;

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile(path.resolve(process.cwd(), ".env.local"));
loadEnvFile(path.resolve(process.cwd(), ".env"));

if (!process.env.DATABASE_URL) {
  console.error("ERROR: DATABASE_URL is not configured.");
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });

async function time(label, fn) {
  const s = performance.now();
  const result = await fn();
  const ms = (performance.now() - s).toFixed(2);
  console.log(`[bench] ${label}: ${ms} ms`, result ?? "");
  return Number(ms);
}

async function run() {
  const countRes = await pool.query("SELECT COUNT(*)::int AS cnt FROM items");
  const count = countRes.rows[0].cnt;
  console.log(`=== PostgreSQL Benchmark (items=${count}) ===`);

  const sampleRes = await pool.query("SELECT sku, name FROM items LIMIT 1");
  if (sampleRes.rows.length === 0) {
    console.log("No items in database. Import 100k/500k rows first via /imports.");
    await pool.end();
    return;
  }
  const sampleSku = sampleRes.rows[0].sku;

  await time("Exact SKU lookup (target < 10 ms)", async () => {
    const r = await pool.query("SELECT id, sku, name FROM items WHERE sku = $1", [sampleSku]);
    return `(rows=${r.rowCount})`;
  });

  await time("Partial name ILIKE search (target < 200 ms)", async () => {
    const r = await pool.query(
      "SELECT id, sku, name FROM items WHERE name ILIKE $1 ORDER BY sku ASC LIMIT 50",
      ["%Sample%"]
    );
    return `(rows=${r.rowCount})`;
  });

  await time("Stock ledger vs balance reconciliation", async () => {
    const r = await pool.query(`
      SELECT COUNT(*)::int AS drift_count
      FROM stock_balances sb
      LEFT JOIN (
        SELECT item_id, SUM(qty_delta) AS ledger_sum
        FROM stock_ledger
        GROUP BY item_id
      ) sl ON sl.item_id = sb.item_id
      WHERE ABS(sb.qty_on_hand - COALESCE(sl.ledger_sum, 0)) > 0.0001
    `);
    return `(drift_items=${r.rows[0].drift_count})`;
  });

  await pool.end();
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
