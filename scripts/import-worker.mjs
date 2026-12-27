/**
 * Background Worker for 100,000+ Row Streaming Excel Imports
 * Run via: npm run worker:import
 *
 * Uses ExcelJS streaming WorkbookReader + batched PostgreSQL inserts
 * (500 rows/batch) with in-file & DB-level duplicate SKU prevention.
 */
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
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

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("ERROR: DATABASE_URL is not set.");
  process.exit(1);
}

const UPLOAD_DIR = path.resolve(
  process.cwd(),
  process.env.IMPORT_UPLOAD_DIR || "./storage/imports"
);
const BATCH_SIZE = 500;
const POLL_MS = 2000;

const pool = new Pool({ connectionString, max: 5 });

function formatSeriesValue(value, length, style) {
  if (style === "NUMERIC") {
    return String(value).padStart(length, "0");
  }
  const digitLen = Math.max(1, length - 1);
  const perLetterMax = Math.pow(10, digitLen) - 1;
  const zeroBased = value - 1;
  const letterIndex = Math.floor(zeroBased / perLetterMax);
  const numPart = (zeroBased % perLetterMax) + 1;
  if (letterIndex >= 26) {
    throw new Error(`SKU alphanumeric series exhausted for length ${length}`);
  }
  return `${String.fromCharCode(65 + letterIndex)}${String(numPart).padStart(digitLen, "0")}`;
}

function normCode(raw, len, padChar) {
  const s = String(raw ?? "").trim().toUpperCase();
  if (!s) return padChar.repeat(len);
  if (s.length > len) return s.slice(-len);
  return s.padStart(len, padChar);
}

function makeSlugCode(name, fallbackPrefix, len = 4) {
  const clean = name.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (clean.length >= len) return clean.slice(0, len);
  return (clean || fallbackPrefix).padEnd(len, "X").slice(0, len);
}

async function loadAttributeCaches(client) {
  const [cats, gens, cols, sizes] = await Promise.all([
    client.query("SELECT id, code, name FROM sku_categories"),
    client.query("SELECT id, code, name FROM sku_genders"),
    client.query("SELECT id, code, name FROM sku_colors"),
    client.query("SELECT id, code, name FROM sku_sizes"),
  ]);
  const makeMap = (rows) => {
    const m = new Map();
    for (const r of rows) {
      m.set(r.name.trim().toLowerCase(), r);
      m.set(r.code.trim().toLowerCase(), r);
    }
    return m;
  };
  return {
    categories: makeMap(cats.rows),
    genders: makeMap(gens.rows),
    colors: makeMap(cols.rows),
    sizes: makeMap(sizes.rows),
  };
}

async function resolveAttr(client, table, cache, rawVal, autoCreate, prefix) {
  const text = String(rawVal ?? "").trim();
  if (!text) return null;
  const key = text.toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  if (!autoCreate) return null;

  const baseCode = makeSlugCode(text, prefix, 4);
  for (let attempt = 0; attempt < 20; attempt++) {
    const code = attempt === 0 ? baseCode : `${baseCode.slice(0, 2)}${String(attempt).padStart(2, "0")}`;
    const res = await client.query(
      `INSERT INTO ${table} (code, name) VALUES ($1, $2)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, code, name`,
      [code, text]
    ).catch(() => null);

    if (res && res.rows[0]) {
      const rec = res.rows[0];
      cache.set(rec.name.trim().toLowerCase(), rec);
      cache.set(rec.code.trim().toLowerCase(), rec);
      return rec;
    }
  }
  return null;
}

async function flushBatch(client, batchId, pendingRows, errorsBuf) {
  let inserted = 0;
  let duplicates = 0;

  if (pendingRows.length > 0) {
    const skus = pendingRows.map((r) => r.sku);
    const values = [];
    const placeholders = pendingRows.map((r, idx) => {
      const b = idx * 12;
      values.push(
        r.sku, r.legacyCode, r.name, r.description, r.skuYear,
        r.categoryId, r.genderId, r.colorId, r.sizeId,
        r.hsnCode, r.gstRate, r.unitOfMeasure
      );
      return `($${b+1},$${b+2},$${b+3},$${b+4},$${b+5},$${b+6},$${b+7},$${b+8},$${b+9},$${b+10},$${b+11},$${b+12})`;
    });

    const res = await client.query(
      `INSERT INTO items (
         sku, legacy_code, name, description, sku_year,
         category_id, gender_id, color_id, size_id,
         hsn_code, gst_rate, unit_of_measure
       ) VALUES ${placeholders.join(",")}
       ON CONFLICT (sku) DO NOTHING
       RETURNING sku`,
      values
    );

    const insertedSet = new Set(res.rows.map((x) => x.sku));
    inserted = insertedSet.size;

    for (const r of pendingRows) {
      if (!insertedSet.has(r.sku)) {
        duplicates++;
        errorsBuf.push({
          rowNumber: r.rowNumber,
          skuValue: r.sku,
          fieldName: "sku",
          errorType: "DUPLICATE_IN_DB",
          errorMessage: `SKU '${r.sku}' already exists in database.`,
        });
      }
    }
    void skus;
  }

  if (errorsBuf.length > 0) {
    const errVals = [];
    const errPh = errorsBuf.map((e, idx) => {
      const b = idx * 6;
      errVals.push(batchId, e.rowNumber, e.skuValue ?? null, e.fieldName ?? null, e.errorType, e.errorMessage);
      return `($${b+1},$${b+2},$${b+3},$${b+4},$${b+5},$${b+6})`;
    });
    await client.query(
      `INSERT INTO import_row_errors (batch_id, row_number, sku_value, field_name, error_type, error_message)
       VALUES ${errPh.join(",")}`,
      errVals
    );
  }

  return { inserted, duplicates };
}

async function processBatch(batch) {
  const absPath = path.join(UPLOAD_DIR, path.basename(batch.stored_path));
  const mapping = batch.column_mapping || {};
  const autoCreate = Boolean(batch.auto_create_attributes);
  const currentYear = String(new Date().getFullYear());

  const client = await pool.connect();
  let totalRows = 0;
  let processedRows = 0;
  let insertedRows = 0;
  let duplicateRows = 0;
  let errorRows = 0;
  const seenSkusInFile = new Set();

  try {
    await client.query(
      `UPDATE import_batches SET status = 'PROCESSING', started_at = now() WHERE id = $1`,
      [batch.id]
    );

    const cfgRes = await client.query(`SELECT * FROM sku_configs WHERE is_active = TRUE LIMIT 1`);
    const skuConfig = cfgRes.rows[0] ?? null;
    const caches = await loadAttributeCaches(client);

    const reader = new ExcelJS.stream.xlsx.WorkbookReader(absPath, {
      entries: "emit",
      sharedStrings: "cache",
      worksheets: "emit",
    });

    let headerIndex = null;
    let pendingRows = [];
    let errorsBuf = [];

    const cellByHeader = (rowVals, headerName) => {
      if (!headerName || !headerIndex) return "";
      const colIdx = headerIndex.get(headerName);
      if (!colIdx) return "";
      const v = rowVals[colIdx];
      return v !== null && v !== undefined ? String(v).trim() : "";
    };

    for await (const worksheetReader of reader) {
      for await (const row of worksheetReader) {
        const vals = Array.isArray(row.values) ? row.values : [];
        if (!headerIndex) {
          headerIndex = new Map();
          for (let i = 1; i < vals.length; i++) {
            const label = vals[i] !== null && vals[i] !== undefined ? String(vals[i]).trim() : `Column_${i}`;
            headerIndex.set(label, i);
          }
          continue;
        }

        totalRows++;
        processedRows++;

        const name = cellByHeader(vals, mapping.name);
        const categoryRaw = cellByHeader(vals, mapping.category);
        if (!name || !categoryRaw) {
          errorRows++;
          errorsBuf.push({
            rowNumber: totalRows + 1,
            skuValue: cellByHeader(vals, mapping.sku) || null,
            fieldName: !name ? "name" : "category",
            errorType: "VALIDATION",
            errorMessage: !name ? "Product name is required." : "Category is required.",
          });
        } else {
          const cat = await resolveAttr(client, "sku_categories", caches.categories, categoryRaw, autoCreate, "CAT");
          if (!cat) {
            errorRows++;
            errorsBuf.push({
              rowNumber: totalRows + 1,
              skuValue: cellByHeader(vals, mapping.sku) || null,
              fieldName: "category",
              errorType: "MISSING_REFERENCE",
              errorMessage: `Unknown category '${categoryRaw}'.`,
            });
          } else {
            const gen = await resolveAttr(client, "sku_genders", caches.genders, cellByHeader(vals, mapping.gender), autoCreate, "GEN");
            const col = await resolveAttr(client, "sku_colors", caches.colors, cellByHeader(vals, mapping.color), autoCreate, "COL");
            const siz = await resolveAttr(client, "sku_sizes", caches.sizes, cellByHeader(vals, mapping.size), autoCreate, "SIZ");

            const skuYearRaw = cellByHeader(vals, mapping.skuYear);
            const skuYear = /^\d{4}$/.test(skuYearRaw) ? skuYearRaw : currentYear;

            let sku = cellByHeader(vals, mapping.sku).toUpperCase();
            if (!sku && skuConfig) {
              const scopeKey = skuConfig.series_scope === "BY_YEAR" ? `YEAR:${skuYear}` : "GLOBAL";
              const cRes = await client.query(
                `INSERT INTO sku_counters (scope_key, last_value, updated_at)
                 VALUES ($1, 1, now())
                 ON CONFLICT (scope_key) DO UPDATE SET last_value = sku_counters.last_value + 1, updated_at = now()
                 RETURNING last_value`,
                [scopeKey]
              );
              const seq = formatSeriesValue(Number(cRes.rows[0].last_value), skuConfig.series_length, skuConfig.series_style);
              sku = skuConfig.segments
                .map((seg) => {
                  if (seg.key === "series") return seq;
                  if (seg.key === "year") return normCode(skuYear, seg.length, seg.padChar || "0");
                  if (seg.key === "category") return normCode(cat.code, seg.length, seg.padChar || "0");
                  if (seg.key === "gender") return normCode(gen?.code, seg.length, seg.padChar || "0");
                  if (seg.key === "color") return normCode(col?.code, seg.length, seg.padChar || "0");
                  if (seg.key === "size") return normCode(siz?.code, seg.length, seg.padChar || "0");
                  return "";
                })
                .join(skuConfig.separator || "");
            }

            if (!sku) {
              errorRows++;
              errorsBuf.push({
                rowNumber: totalRows + 1,
                skuValue: null,
                fieldName: "sku",
                errorType: "VALIDATION",
                errorMessage: "SKU is blank and no active SKU configuration is available.",
              });
            } else if (seenSkusInFile.has(sku)) {
              duplicateRows++;
              errorsBuf.push({
                rowNumber: totalRows + 1,
                skuValue: sku,
                fieldName: "sku",
                errorType: "DUPLICATE_IN_FILE",
                errorMessage: `Duplicate SKU '${sku}' found inside the uploaded Excel file.`,
              });
            } else {
              seenSkusInFile.add(sku);
              const gstRaw = Number(cellByHeader(vals, mapping.gstRate) || 0);
              const gstRate = Number.isFinite(gstRaw) && gstRaw >= 0 && gstRaw <= 100 ? gstRaw : 0;

              pendingRows.push({
                rowNumber: totalRows + 1,
                sku,
                legacyCode: cellByHeader(vals, mapping.legacyCode) || null,
                name,
                description: cellByHeader(vals, mapping.description) || null,
                skuYear,
                categoryId: cat.id,
                genderId: gen?.id ?? null,
                colorId: col?.id ?? null,
                sizeId: siz?.id ?? null,
                hsnCode: cellByHeader(vals, mapping.hsnCode) || null,
                gstRate,
                unitOfMeasure: cellByHeader(vals, mapping.unitOfMeasure) || "PCS",
              });
            }
          }
        }

        if (pendingRows.length >= BATCH_SIZE || errorsBuf.length >= BATCH_SIZE) {
          const stats = await flushBatch(client, batch.id, pendingRows, errorsBuf);
          insertedRows += stats.inserted;
          duplicateRows += stats.duplicates;
          pendingRows = [];
          errorsBuf = [];

          await client.query(
            `UPDATE import_batches
             SET total_rows = $1, processed_rows = $2, inserted_rows = $3,
                 duplicate_rows = $4, error_rows = $5
             WHERE id = $6`,
            [totalRows, processedRows, insertedRows, duplicateRows, errorRows, batch.id]
          );
        }
      }
      break; // First worksheet only
    }

    if (pendingRows.length > 0 || errorsBuf.length > 0) {
      const stats = await flushBatch(client, batch.id, pendingRows, errorsBuf);
      insertedRows += stats.inserted;
      duplicateRows += stats.duplicates;
    }

    const finalStatus = duplicateRows > 0 || errorRows > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
    await client.query(
      `UPDATE import_batches
       SET status = $1, total_rows = $2, processed_rows = $3, inserted_rows = $4,
           duplicate_rows = $5, error_rows = $6, completed_at = now()
       WHERE id = $7`,
      [finalStatus, totalRows, processedRows, insertedRows, duplicateRows, errorRows, batch.id]
    );

    await client.query(
      `INSERT INTO audit_log (user_id, action, entity_type, entity_id, new_values)
       VALUES ($1, 'IMPORT_COMPLETE', 'IMPORT_BATCH', $2, $3::jsonb)`,
      [
        batch.uploaded_by,
        batch.id,
        JSON.stringify({ finalStatus, totalRows, insertedRows, duplicateRows, errorRows }),
      ]
    );

    console.log(
      `[done] Batch ${batch.id}: total=${totalRows} inserted=${insertedRows} dupes=${duplicateRows} errors=${errorRows}`
    );
  } catch (err) {
    console.error(`[fail] Batch ${batch.id}:`, err.message);
    await client.query(
      `UPDATE import_batches SET status = 'FAILED', error_summary = $1, completed_at = now() WHERE id = $2`,
      [err.message, batch.id]
    );
  } finally {
    client.release();
  }
}

async function pollLoop() {
  console.log("Import worker started. Waiting for QUEUED batches...");
  while (true) {
    const res = await pool.query(
      `SELECT * FROM import_batches WHERE status = 'QUEUED' ORDER BY created_at ASC LIMIT 1`
    );
    if (res.rows.length > 0) {
      await processBatch(res.rows[0]);
    } else {
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }
}

pollLoop().catch((err) => {
  console.error("Worker fatal error:", err);
  process.exit(1);
});
