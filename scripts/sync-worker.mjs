/**
 * Daily One-Way Outbound Sync Worker (Office Server -> Cloud Reporting DB)
 * Run manually or on Windows Task Scheduler / cron:
 *   node scripts/sync-worker.mjs --once
 *
 * Security:
 * - Outbound HTTPS only (office PostgreSQL is never exposed to the internet)
 * - HMAC-SHA256 signed requests + timestamp replay protection
 * - Excludes vendor bank_details, password hashes, and session tokens
 * - Safe retries via unique batch_id checked in cloud sync_receipts
 * - Updates last_sync ONLY when reconciliation matches
 */
import crypto from "node:crypto";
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

const DATABASE_URL = process.env.DATABASE_URL;
const CLOUD_SYNC_URL = (process.env.CLOUD_SYNC_URL || "").replace(/\/+$/, "");
const CLOUD_SYNC_SECRET = process.env.CLOUD_SYNC_SECRET || "";
const BATCH_SIZE = 500;

if (!DATABASE_URL || !CLOUD_SYNC_URL || !CLOUD_SYNC_SECRET) {
  console.error("ERROR: DATABASE_URL, CLOUD_SYNC_URL, and CLOUD_SYNC_SECRET are required.");
  process.exit(1);
}

const pool = new Pool({ connectionString: DATABASE_URL, max: 4 });

function sign(rawBody, timestamp) {
  return crypto
    .createHmac("sha256", CLOUD_SYNC_SECRET)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

async function postSigned(endpoint, bodyObj) {
  const rawBody = JSON.stringify(bodyObj);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = sign(rawBody, timestamp);

  const res = await fetch(`${CLOUD_SYNC_URL}${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-sync-timestamp": timestamp,
      "x-sync-signature": signature,
    },
    body: rawBody,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Sync HTTP ${res.status} at ${endpoint}: ${json?.error?.message || "Unknown error"}`);
  }
  return json.data;
}

async function sendTableBatches(client, entityType, sql) {
  const res = await client.query(sql);
  let batches = 0;
  let records = 0;
  for (let i = 0; i < res.rows.length; i += BATCH_SIZE) {
    const chunk = res.rows.slice(i, i + BATCH_SIZE);
    await postSigned("/api/sync/batches", {
      batchId: crypto.randomUUID(),
      entityType,
      rows: chunk,
    });
    batches++;
    records += chunk.length;
  }
  return { batches, records };
}

async function runSync() {
  const client = await pool.connect();
  const runRes = await client.query(
    `INSERT INTO sync_runs (trigger_type, status) VALUES ('SCHEDULED', 'RUNNING') RETURNING id`
  );
  const runId = runRes.rows[0].id;

  let totalBatches = 0;
  let totalRecords = 0;

  try {
    const tasks = [
      ["items", `
        SELECT i.id, i.sku, i.name, c.name AS category_name, cl.name AS color_name,
               sz.name AS size_name, i.hsn_code, i.gst_rate, i.is_active,
               COALESCE(sb.qty_on_hand, 0) AS qty_on_hand,
               COALESCE(sb.avg_cost_inr, 0) AS avg_cost_inr,
               ROUND(COALESCE(sb.qty_on_hand, 0) * COALESCE(sb.avg_cost_inr, 0), 2) AS stock_value_inr
        FROM items i
        JOIN sku_categories c ON c.id = i.category_id
        LEFT JOIN sku_colors cl ON cl.id = i.color_id
        LEFT JOIN sku_sizes sz ON sz.id = i.size_id
        LEFT JOIN stock_balances sb ON sb.item_id = i.id
      `],
      ["vendors", `
        SELECT id, code, name, gstin, city, state, is_active
        FROM vendors
      `], // EXCLUDES bank_details
      ["customers", `
        SELECT id, code, name, gstin, city, state, is_active
        FROM customers
      `],
      ["purchase_invoices", `
        SELECT pi.id, pi.invoice_number, pi.vendor_invoice_no, pi.invoice_date,
               pi.vendor_id, v.name AS vendor_name, pi.currency_code,
               pi.subtotal, pi.discount_amount, pi.other_charges,
               pi.gst_total, pi.grand_total_inr, pi.status
        FROM purchase_invoices pi
        JOIN vendors v ON v.id = pi.vendor_id
      `],
      ["sales_invoices", `
        SELECT si.id, si.invoice_number, si.invoice_date,
               si.customer_id, c.name AS customer_name, si.is_interstate,
               si.taxable_total, si.cgst_total, si.sgst_total, si.igst_total,
               si.gst_total, si.grand_total, si.status
        FROM sales_invoices si
        JOIN customers c ON c.id = si.customer_id
      `],
    ];

    for (const [entity, sql] of tasks) {
      const stats = await sendTableBatches(client, entity, sql);
      totalBatches += stats.batches;
      totalRecords += stats.records;
      console.log(`[sync] ${entity}: ${stats.records} rows in ${stats.batches} batches`);
    }

    const [iAgg, pAgg, sAgg] = await Promise.all([
      client.query(`SELECT COUNT(*)::int AS sku_count, COALESCE(SUM(qty_on_hand), 0) AS total_qty FROM items LEFT JOIN stock_balances ON item_id = items.id`),
      client.query(`SELECT COALESCE(SUM(grand_total_inr), 0) AS total_inr FROM purchase_invoices WHERE status = 'POSTED'`),
      client.query(`SELECT COALESCE(SUM(grand_total), 0) AS total_inr FROM sales_invoices WHERE status = 'POSTED'`),
    ]);

    const officeTotals = {
      skuCount: Number(iAgg.rows[0].sku_count),
      totalQtyOnHand: Number(Number(iAgg.rows[0].total_qty).toFixed(4)),
      purchaseTotalInr: Number(Number(pAgg.rows[0].total_inr).toFixed(2)),
      salesTotalInr: Number(Number(sAgg.rows[0].total_inr).toFixed(2)),
    };

    const recon = await postSigned("/api/sync/reconcile", officeTotals);
    const status = recon.matched ? "SUCCEEDED" : "RECON_FAILED";

    await client.query(
      `UPDATE sync_runs
       SET status = $1, batches_sent = $2, records_sent = $3,
           office_totals = $4::jsonb, cloud_totals = $5::jsonb, finished_at = now()
       WHERE id = $6`,
      [status, totalBatches, totalRecords, JSON.stringify(officeTotals), JSON.stringify(recon.cloudTotals), runId]
    );

    if (recon.matched) {
      await client.query(
        `UPDATE sync_state SET value = $1::jsonb, updated_at = now() WHERE key = 'last_sync'`,
        [JSON.stringify({ syncedAt: new Date().toISOString(), status: "SUCCEEDED", totals: officeTotals })]
      );
      console.log("[sync] COMPLETE & RECONCILED:", officeTotals);
    } else {
      console.error("[sync] RECONCILIATION MISMATCH:", { officeTotals, cloudTotals: recon.cloudTotals });
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("[sync] FAILED:", err.message);
    await client.query(
      `UPDATE sync_runs SET status = 'FAILED', batches_sent = $1, records_sent = $2, error_summary = $3, finished_at = now() WHERE id = $4`,
      [totalBatches, totalRecords, err.message, runId]
    );
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

runSync();
