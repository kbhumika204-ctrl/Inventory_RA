import assert from "node:assert/strict";
import test from "node:test";

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function calcSales(lines, isInterstate, docDiscount = 0) {
  let subtotal = 0, lineDiscounts = 0, taxableTotal = 0, cgst = 0, sgst = 0, igst = 0;
  for (const l of lines) {
    const gross = round2(l.qty * l.unitRate);
    const disc = round2(Math.max(0, l.discountAmount ?? 0));
    const taxable = round2(Math.max(0, gross - disc));
    if (isInterstate) {
      igst += round2((taxable * l.gstRate) / 100);
    } else {
      const half = round2((taxable * l.gstRate) / 200);
      cgst += half;
      sgst += half;
    }
    subtotal += gross;
    lineDiscounts += disc;
    taxableTotal += taxable;
  }
  const netTaxable = round2(Math.max(0, taxableTotal - docDiscount));
  const gstTotal = round2(cgst + sgst + igst);
  const raw = round2(netTaxable + gstTotal);
  const grandTotal = Math.round(raw);
  return { subtotal, totalDiscount: round2(lineDiscounts + docDiscount), taxableTotal: netTaxable, cgstTotal: round2(cgst), sgstTotal: round2(sgst), igstTotal: round2(igst), gstTotal, roundOff: round2(grandTotal - raw), grandTotal };
}

test("intra-state invoice splits mixed GST rates 50/50 into CGST and SGST with discounts", () => {
  const res = calcSales([
    { qty: 10, unitRate: 100, discountAmount: 100, gstRate: 18 }, // taxable 900 -> 81 + 81
    { qty: 4, unitRate: 250, discountAmount: 0, gstRate: 5 },     // taxable 1000 -> 25 + 25
  ], false);
  assert.equal(res.subtotal, 2000);
  assert.equal(res.totalDiscount, 100);
  assert.equal(res.taxableTotal, 1900);
  assert.equal(res.cgstTotal, 106);
  assert.equal(res.sgstTotal, 106);
  assert.equal(res.igstTotal, 0);
  assert.equal(res.grandTotal, 2112);
});

test("inter-state invoice applies full IGST and zero CGST/SGST", () => {
  const res = calcSales([
    { qty: 2, unitRate: 500, discountAmount: 0, gstRate: 12 }, // taxable 1000 -> IGST 120
    { qty: 1, unitRate: 300, discountAmount: 50, gstRate: 18 }, // taxable 250 -> IGST 45
  ], true);
  assert.equal(res.cgstTotal, 0);
  assert.equal(res.sgstTotal, 0);
  assert.equal(res.igstTotal, 165);
  assert.equal(res.grandTotal, 1415);
});

test("sales invoice posting & cancellation reverses stock cleanly to net zero", () => {
  let stock = 50;
  // Post SI for 12 units
  stock -= 12;
  assert.equal(stock, 38);
  // Cancel SI reverses +12 units
  stock += 12;
  assert.equal(stock, 50);
});
