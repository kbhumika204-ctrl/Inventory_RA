/**
 * Generates a realistic Excel (.xlsx) benchmark file for testing bulk imports.
 * Usage: node scripts/generate-test-xlsx.mjs --rows=100000 --dupes=25 --out=tests/tmp/items-100k.xlsx
 */
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  })
);

const totalRows = Math.max(10, Number(args.rows ?? 100000));
const dupes = Math.max(0, Number(args.dupes ?? 25));
const outPath = path.resolve(process.cwd(), args.out ?? `tests/tmp/items-${totalRows}.xlsx`);

fs.mkdirSync(path.dirname(outPath), { recursive: true });

const categories = ["Category A", "Category B", "Category C"];
const genders = ["Type 1", "Type 2", "Unisex"];
const colors = ["Color 01", "Color 02", "Color 03", "Color 04", "Color 05"];
const sizes = ["S", "M", "L", "XL"];
const gstRates = [0, 5, 12, 18];

async function run() {
  const started = Date.now();
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    filename: outPath,
    useSharedStrings: false,
    useStyles: false,
  });
  const sheet = workbook.addWorksheet("Items");
  sheet
    .addRow([
      "SKU",
      "Product Name",
      "Description",
      "Year",
      "Category",
      "Gender",
      "Colour",
      "Size",
      "HSN",
      "GST Rate",
      "Unit",
    ])
    .commit();

  for (let i = 1; i <= totalRows; i++) {
    const isDupe = i > dupes && i <= dupes * 2;
    const skuNum = isDupe ? i - dupes : i;
    const sku = `TST${String(skuNum).padStart(7, "0")}`;
    const cat = categories[i % categories.length];
    const gen = genders[i % genders.length];
    const col = colors[i % colors.length];
    const sz = sizes[i % sizes.length];
    const gst = gstRates[i % gstRates.length];

    sheet
      .addRow([
        sku,
        `Sample Test Product ${i} ${col} ${sz}`,
        `Synthetic load-test row ${i}`,
        "2026",
        cat,
        gen,
        col,
        sz,
        "9999",
        gst,
        "PCS",
      ])
      .commit();
  }

  sheet.commit();
  await workbook.commit();
  const elapsed = ((Date.now() - started) / 1000).toFixed(2);
  console.log(`Generated ${totalRows} rows (${dupes} intentional duplicate SKUs) -> ${outPath} in ${elapsed}s`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
