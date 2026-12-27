/**
 * DEMO DATA SEED SCRIPT — FOR TESTING & UNDERSTANDING ONLY
 * Do NOT run on a production client database.
 * Usage: node scripts/seed-demo.mjs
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
  console.error("ERROR: DATABASE_URL is not set.");
  process.exit(1);
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function upsertAttr(client, table, code, name) {
  const existing = await client.query(
    `SELECT id, code FROM ${table} WHERE LOWER(name) = LOWER($1) OR LOWER(code) = LOWER($2) LIMIT 1`,
    [name, code]
  );
  if (existing.rows[0]) return existing.rows[0];
  const res = await client.query(
    `INSERT INTO ${table} (code, name) VALUES ($1, $2) RETURNING id, code`,
    [code, name]
  );
  return res.rows[0];
}

async function applyStock(client, { itemId, type, qtyDelta, unitCostInr, docType, docId, docNo, remarks, userId }) {
  await client.query(
    `INSERT INTO stock_balances (item_id, qty_on_hand, avg_cost_inr) VALUES ($1, 0, 0) ON CONFLICT (item_id) DO NOTHING`,
    [itemId]
  );
  const bRes = await client.query(
    `SELECT qty_on_hand, avg_cost_inr FROM stock_balances WHERE item_id = $1 FOR UPDATE`,
    [itemId]
  );
  const prevQty = Number(bRes.rows[0].qty_on_hand);
  const prevCost = Number(bRes.rows[0].avg_cost_inr);

  const lRes = await client.query(
    `INSERT INTO stock_ledger (item_id, movement_type, qty_delta, unit_cost_inr, source_doc_type, source_doc_id, source_doc_no, remarks, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [itemId, type, qtyDelta, unitCostInr, docType, docId, docNo, remarks, userId]
  );

  const newQty = Number((prevQty + qtyDelta).toFixed(4));
  let newCost = prevCost;
  if (qtyDelta > 0 && unitCostInr !== null && unitCostInr >= 0) {
    const base = Math.max(0, prevQty);
    newCost = Number(((base * prevCost + qtyDelta * unitCostInr) / (base + qtyDelta)).toFixed(4));
  }

  await client.query(
    `UPDATE stock_balances SET qty_on_hand = $1, avg_cost_inr = $2, last_movement_id = $3, updated_at = now() WHERE item_id = $4`,
    [newQty, newCost, lRes.rows[0].id, itemId]
  );
}

async function run() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const adminRes = await client.query(`SELECT id, email FROM users ORDER BY created_at ASC LIMIT 1`);
    if (adminRes.rowCount === 0) throw new Error("Run npm run db:seed first to create the admin user.");
    const admin = adminRes.rows[0];

    // Check if demo data already exists
    const already = await client.query(`SELECT 1 FROM vendors WHERE code = 'DEMO-V01'`);
    if ((already.rowCount ?? 0) > 0) {
      console.log("[skip] Demo data already seeded.");
      await client.query("ROLLBACK");
      return;
    }

    // 1. Sample attributes
    const catPatch = await upsertAttr(client, "sku_categories", "100", "Patches");
    const catStick = await upsertAttr(client, "sku_categories", "200", "Stickers");
    const genMens = await upsertAttr(client, "sku_genders", "11", "Mens");
    const genKids = await upsertAttr(client, "sku_genders", "22", "Kids");
    const colRed = await upsertAttr(client, "sku_colors", "01", "Red");
    const colBlue = await upsertAttr(client, "sku_colors", "02", "Blue");
    const colBlack = await upsertAttr(client, "sku_colors", "03", "Black");
    const szS = await upsertAttr(client, "sku_sizes", "01", "Small");
    const szM = await upsertAttr(client, "sku_sizes", "02", "Medium");
    const szL = await upsertAttr(client, "sku_sizes", "03", "Large");

    // 2. Sample Items (8 SKUs)
    const itemDefs = [
      { sku: "2026100110101A0001", name: "Star Emblem Patch Red Small", cat: catPatch, gen: genMens, col: colRed, sz: szS, hsn: "5810", gst: 12, openQty: 120, cost: 45 },
      { sku: "2026100110202A0002", name: "Star Emblem Patch Blue Medium", cat: catPatch, gen: genMens, col: colBlue, sz: szM, hsn: "5810", gst: 12, openQty: 85, cost: 48 },
      { sku: "2026100220101A0003", name: "Cartoon Hero Patch Red Small", cat: catPatch, gen: genKids, col: colRed, sz: szS, hsn: "5810", gst: 5, openQty: 200, cost: 28 },
      { sku: "2026100220202A0004", name: "Cartoon Hero Patch Blue Medium", cat: catPatch, gen: genKids, col: colBlue, sz: szM, hsn: "5810", gst: 5, openQty: 150, cost: 30 },
      { sku: "2026100110303A0005", name: "Racing Crest Patch Black Large", cat: catPatch, gen: genMens, col: colBlack, sz: szL, hsn: "5810", gst: 12, openQty: 60, cost: 65 },
      { sku: "2026200220101A0006", name: "Glossy Dino Sticker Red Small", cat: catStick, gen: genKids, col: colRed, sz: szS, hsn: "3919", gst: 18, openQty: 300, cost: 12 },
      { sku: "2026200220202A0007", name: "Glossy Dino Sticker Blue Medium", cat: catStick, gen: genKids, col: colBlue, sz: szM, hsn: "3919", gst: 18, openQty: 250, cost: 14 },
      { sku: "2026200110303A0008", name: "Matte Shield Sticker Black Large", cat: catStick, gen: genMens, col: colBlack, sz: szL, hsn: "3919", gst: 18, openQty: 90, cost: 22 },
    ];

    const items = [];
    for (const d of itemDefs) {
      const r = await client.query(
        `INSERT INTO items (sku, name, description, sku_year, category_id, gender_id, color_id, size_id, hsn_code, gst_rate, unit_of_measure, is_active, created_by, updated_by)
         VALUES ($1,$2,$3,'2026',$4,$5,$6,$7,$8,$9,'PCS',TRUE,$10,$10)
         RETURNING id, sku, name, hsn_code, gst_rate`,
        [d.sku, d.name, `Demo product: ${d.name}`, d.cat.id, d.gen.id, d.col.id, d.sz.id, d.hsn, d.gst, admin.id]
      );
      items.push({ ...r.rows[0], openQty: d.openQty, cost: d.cost });
    }
    await client.query(
      `INSERT INTO sku_counters (scope_key, last_value) VALUES ('GLOBAL', 8)
       ON CONFLICT (scope_key) DO UPDATE SET last_value = GREATEST(sku_counters.last_value, 8)`
    );

    // 3. Demo Vendors
    const v1 = (await client.query(
      `INSERT INTO vendors (code, name, contact_person, phone, email, gstin, city, state, country, bank_details, created_by)
       VALUES ('DEMO-V01', 'Apex Embroidery Works', 'Rajesh Mehta', '9820112233', 'sales@apexdemo.in', '27AABCA1234F1Z5', 'Mumbai', 'Maharashtra', 'India', 'DEMO - stays local only', $1)
       RETURNING id, name`,
      [admin.id]
    )).rows[0];
    const v2 = (await client.query(
      `INSERT INTO vendors (code, name, contact_person, phone, email, gstin, city, state, country, created_by)
       VALUES ('DEMO-V02', 'Surat Labels & Stickers', 'Kiran Shah', '9898114455', 'orders@suratdemo.in', '24AADCS5678K1Z2', 'Surat', 'Gujarat', 'India', $1)
       RETURNING id, name`,
      [admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO vendors (code, name, contact_person, phone, email, city, country, created_by)
       VALUES ('DEMO-V03', 'Global Patch Exports', 'Lin Wei', '+86-571-889900', 'export@globaldemo.example', 'Hangzhou', 'China', $1)`,
      [admin.id]
    );

    // 4. Demo Customers
    const c1 = (await client.query(
      `INSERT INTO customers (code, name, contact_person, phone, email, gstin, address_line1, city, state, pincode, created_by)
       VALUES ('DEMO-C01', 'Metro Garments Pvt Ltd', 'Amit Patel', '9811223344', 'buying@metrodemo.in', '27AABCM9876E1Z1', '14 MIDC Road', 'Mumbai', 'Maharashtra', '400093', $1)
       RETURNING id, name`,
      [admin.id]
    )).rows[0];
    const c2 = (await client.query(
      `INSERT INTO customers (code, name, contact_person, phone, email, gstin, address_line1, city, state, pincode, created_by)
       VALUES ('DEMO-C02', 'KidsZone Retail LLP', 'Neha Verma', '9845001122', 'accounts@kidszonedemo.in', '29AAEFK4321D1Z8', '88 MG Road', 'Bengaluru', 'Karnataka', '560001', $1)
       RETURNING id, name`,
      [admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO customers (code, name, contact_person, phone, city, state, created_by)
       VALUES ('DEMO-C03', 'Trendz Apparel House', 'Vikram Joshi', '9765443322', 'Pune', 'Maharashtra', $1)`,
      [admin.id]
    );

    // 5. Posted Opening Stock Adjustment
    const openAdj = (await client.query(
      `INSERT INTO stock_adjustments (adj_number, adj_date, adj_type, reason, status, requested_by, approved_by, posted_at)
       VALUES ('ADJ/2026-27/00001', CURRENT_DATE - 10, 'OPENING', 'Initial demo opening stock', 'POSTED', $1, $1, now())
       RETURNING id, adj_number`,
      [admin.id]
    )).rows[0];

    for (const it of items) {
      await client.query(
        `INSERT INTO stock_adjustment_lines (adjustment_id, item_id, qty_delta, unit_cost_inr) VALUES ($1,$2,$3,$4)`,
        [openAdj.id, it.id, it.openQty, it.cost]
      );
      await applyStock(client, {
        itemId: it.id,
        type: "OPENING",
        qtyDelta: it.openQty,
        unitCostInr: it.cost,
        docType: "STOCK_ADJUSTMENT",
        docId: openAdj.id,
        docNo: openAdj.adj_number,
        remarks: "Initial demo opening stock",
        userId: admin.id,
      });
    }

    // 6. Pending Stock Adjustment (ready for user to test Approve/Reject)
    const pendAdj = (await client.query(
      `INSERT INTO stock_adjustments (adj_number, adj_date, adj_type, reason, status, requested_by)
       VALUES ('ADJ/2026-27/00002', CURRENT_DATE, 'ADJUSTMENT', 'Demo shelf recount variance (+10)', 'PENDING_APPROVAL', $1)
       RETURNING id`,
      [admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO stock_adjustment_lines (adjustment_id, item_id, qty_delta, unit_cost_inr, remarks) VALUES ($1,$2,10,45,'Ready to approve')`,
      [pendAdj.id, items[0].id]
    );

    // 7. Purchase Order (PARTIAL) & Posted Purchase Invoice (linked to PO)
    const po1 = (await client.query(
      `INSERT INTO purchase_orders (po_number, po_date, vendor_id, currency_code, exchange_rate, subtotal, gst_total, grand_total, grand_total_inr, status, remarks, created_by)
       VALUES ('PO/2026-27/00001', CURRENT_DATE - 7, $1, 'INR', 1, 7000, 840, 7840, 7840, 'PARTIAL', 'Demo PO (partial delivery received)', $2)
       RETURNING id, po_number`,
      [v1.id, admin.id]
    )).rows[0];
    const pol1 = (await client.query(
      `INSERT INTO purchase_order_lines (purchase_order_id, line_no, item_id, sku_snapshot, name_snapshot, hsn_snapshot, gst_rate, qty, received_qty, unit_rate, taxable_value, gst_amount, line_total)
       VALUES ($1,1,$2,$3,$4,$5,12,100,60,45,4500,540,5040) RETURNING id`,
      [po1.id, items[0].id, items[0].sku, items[0].name, items[0].hsn_code]
    )).rows[0];
    await client.query(
      `INSERT INTO purchase_order_lines (purchase_order_id, line_no, item_id, sku_snapshot, name_snapshot, hsn_snapshot, gst_rate, qty, received_qty, unit_rate, taxable_value, gst_amount, line_total)
       VALUES ($1,2,$2,$3,$4,$5,12,50,0,50,2500,300,2800)`,
      [po1.id, items[1].id, items[1].sku, items[1].name, items[1].hsn_code]
    );

    const pi1 = (await client.query(
      `INSERT INTO purchase_invoices (invoice_number, vendor_invoice_no, invoice_date, purchase_order_id, vendor_id, currency_code, exchange_rate, subtotal, discount_amount, other_charges, gst_total, grand_total, grand_total_inr, status, created_by)
       VALUES ('PI/2026-27/00001', 'APEX-8841', CURRENT_DATE - 5, $1, $2, 'INR', 1, 2700, 0, 150, 324, 3174, 3174, 'DRAFT', $3)
       RETURNING id, invoice_number`,
      [po1.id, v1.id, admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO purchase_invoice_lines (purchase_invoice_id, purchase_order_line_id, line_no, item_id, sku_snapshot, name_snapshot, hsn_snapshot, gst_rate, qty, unit_rate, taxable_value, gst_amount, line_total, unit_cost_inr)
       VALUES ($1,$2,1,$3,$4,$5,$6,12,60,45,2700,324,3024,45)`,
      [pi1.id, pol1.id, items[0].id, items[0].sku, items[0].name, items[0].hsn_code]
    );
    await client.query(
      `UPDATE purchase_invoices SET status = 'POSTED', posted_by = $1, posted_at = now() WHERE id = $2`,
      [admin.id, pi1.id]
    );
    await applyStock(client, {
      itemId: items[0].id,
      type: "PURCHASE_IN",
      qtyDelta: 60,
      unitCostInr: 45,
      docType: "PURCHASE_INVOICE",
      docId: pi1.id,
      docNo: pi1.invoice_number,
      remarks: "Vendor Inv: APEX-8841",
      userId: admin.id,
    });

    // Draft Purchase Invoice (ready for user to click Post!)
    const pi2 = (await client.query(
      `INSERT INTO purchase_invoices (invoice_number, vendor_invoice_no, invoice_date, vendor_id, currency_code, exchange_rate, subtotal, gst_total, grand_total, grand_total_inr, status, created_by)
       VALUES ('PI/2026-27/00002', 'SURAT-1022', CURRENT_DATE - 1, $1, 'INR', 1, 1200, 216, 1416, 1416, 'DRAFT', $2)
       RETURNING id`,
      [v2.id, admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO purchase_invoice_lines (purchase_invoice_id, line_no, item_id, sku_snapshot, name_snapshot, hsn_snapshot, gst_rate, qty, unit_rate, taxable_value, gst_amount, line_total, unit_cost_inr)
       VALUES ($1,1,$2,$3,$4,$5,18,100,12,1200,216,1416,12)`,
      [pi2.id, items[5].id, items[5].sku, items[5].name, items[5].hsn_code]
    );

    // 8. Sales Order (OPEN) & 2 Posted Sales Invoices (1 Intra-state CGST+SGST, 1 Inter-state IGST)
    const so1 = (await client.query(
      `INSERT INTO sales_orders (so_number, so_date, customer_id, place_of_supply, is_interstate, subtotal, taxable_total, cgst_total, sgst_total, grand_total, status, created_by)
       VALUES ('SO/2026-27/00001', CURRENT_DATE - 4, $1, 'Maharashtra', FALSE, 3600, 3600, 216, 216, 4032, 'OPEN', $2)
       RETURNING id`,
      [c1.id, admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO sales_order_lines (sales_order_id, line_no, item_id, sku_snapshot, name_snapshot, hsn_snapshot, gst_rate, qty, unit_rate, taxable_value, cgst_amount, sgst_amount, line_total)
       VALUES ($1,1,$2,$3,$4,$5,12,40,90,3600,216,216,4032)`,
      [so1.id, items[0].id, items[0].sku, items[0].name, items[0].hsn_code]
    );

    const si1 = (await client.query(
      `INSERT INTO sales_invoices (invoice_number, invoice_date, customer_id, place_of_supply, is_interstate, subtotal, discount_amount, taxable_total, cgst_total, sgst_total, igst_total, gst_total, round_off, grand_total, status, created_by)
       VALUES ('SI/2026-27/00001', CURRENT_DATE - 3, $1, 'Maharashtra', FALSE, 4500, 200, 4300, 258, 258, 0, 516, 0, 4816, 'DRAFT', $2)
       RETURNING id, invoice_number`,
      [c1.id, admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO sales_invoice_lines (sales_invoice_id, line_no, item_id, sku_snapshot, name_snapshot, hsn_snapshot, gst_rate, qty, unit_rate, discount_amount, taxable_value, cgst_rate, sgst_rate, cgst_amount, sgst_amount, line_total)
       VALUES ($1,1,$2,$3,$4,$5,12,50,90,200,4300,6,6,258,258,4816)`,
      [si1.id, items[0].id, items[0].sku, items[0].name, items[0].hsn_code]
    );
    await client.query(
      `UPDATE sales_invoices SET status = 'POSTED', posted_by = $1, posted_at = now() WHERE id = $2`,
      [admin.id, si1.id]
    );
    await applyStock(client, {
      itemId: items[0].id,
      type: "SALE_OUT",
      qtyDelta: -50,
      unitCostInr: null,
      docType: "SALES_INVOICE",
      docId: si1.id,
      docNo: si1.invoice_number,
      remarks: "Demo intra-state sale (CGST+SGST)",
      userId: admin.id,
    });

    const si2 = (await client.query(
      `INSERT INTO sales_invoices (invoice_number, invoice_date, customer_id, place_of_supply, is_interstate, subtotal, discount_amount, taxable_total, cgst_total, sgst_total, igst_total, gst_total, round_off, grand_total, status, created_by)
       VALUES ('SI/2026-27/00002', CURRENT_DATE - 1, $1, 'Karnataka', TRUE, 2400, 0, 2400, 0, 0, 432, 432, 0, 2832, 'DRAFT', $2)
       RETURNING id, invoice_number`,
      [c2.id, admin.id]
    )).rows[0];
    await client.query(
      `INSERT INTO sales_invoice_lines (sales_invoice_id, line_no, item_id, sku_snapshot, name_snapshot, hsn_snapshot, gst_rate, qty, unit_rate, discount_amount, taxable_value, igst_rate, igst_amount, line_total)
       VALUES ($1,1,$2,$3,$4,$5,18,80,30,0,2400,18,432,2832)`,
      [si2.id, items[5].id, items[5].sku, items[5].name, items[5].hsn_code]
    );
    await client.query(
      `UPDATE sales_invoices SET status = 'POSTED', posted_by = $1, posted_at = now() WHERE id = $2`,
      [admin.id, si2.id]
    );
    await applyStock(client, {
      itemId: items[5].id,
      type: "SALE_OUT",
      qtyDelta: -80,
      unitCostInr: null,
      docType: "SALES_INVOICE",
      docId: si2.id,
      docNo: si2.invoice_number,
      remarks: "Demo inter-state sale (IGST)",
      userId: admin.id,
    });

    // Update document_sequences so next created docs continue cleanly
    await client.query(`
      INSERT INTO document_sequences (doc_type, financial_year, prefix, last_number) VALUES
        ('PO',  '2026-27', 'PO/2026-27/',  1),
        ('PI',  '2026-27', 'PI/2026-27/',  2),
        ('SO',  '2026-27', 'SO/2026-27/',  1),
        ('SI',  '2026-27', 'SI/2026-27/',  2),
        ('ADJ', '2026-27', 'ADJ/2026-27/', 2)
      ON CONFLICT (doc_type, financial_year)
      DO UPDATE SET last_number = GREATEST(document_sequences.last_number, EXCLUDED.last_number)
    `);

    await client.query(
      `INSERT INTO audit_log (user_id, user_email, action, entity_type, entity_id, new_values)
       VALUES ($1, $2, 'DEMO_SEED', 'SYSTEM', 'demo', '{"items":8,"vendors":3,"customers":3,"pi":2,"si":2}'::jsonb)`,
      [admin.id, admin.email]
    );

    await client.query("COMMIT");
    console.log("[ok] Demo data seeded successfully: 8 items, 3 vendors, 3 customers, opening stock, 1 pending adjustment, 1 PO, 2 PIs (1 posted / 1 draft), 1 SO, 2 posted SIs (CGST+SGST & IGST).");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error("Demo seed failed:", err.message);
  process.exit(1);
});
