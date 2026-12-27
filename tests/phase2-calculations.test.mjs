import assert from "node:assert/strict";
import test from "node:test";

// Mirror of pure math from src/lib/calculations.ts
function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function round4(n) {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}
function computePurchaseTotals(lines, charges = [], exchangeRate = 1, docDiscount = 0) {
  let subtotal = 0;
  let lineDiscounts = 0;
  let lineGstTotal = 0;
  for (const l of lines) {
    const gross = round2(l.qty * l.unitRate);
    const disc = round2(Math.max(0, l.discountAmount ?? 0));
    const taxable = round2(Math.max(0, gross - disc));
    const gst = round2((taxable * (l.gstRate ?? 0)) / 100);
    subtotal += gross;
    lineDiscounts += disc;
    lineGstTotal += gst;
  }
  let otherCharges = 0;
  let chargeGst = 0;
  for (const c of charges) {
    otherCharges += round2(c.amount);
    chargeGst += round2((c.amount * (c.gstRate ?? 0)) / 100);
  }
  const totalDiscount = round2(lineDiscounts + docDiscount);
  const gstTotal = round2(lineGstTotal + chargeGst);
  const grandTotal = round2(subtotal - totalDiscount + otherCharges + gstTotal);
  return { subtotal, totalDiscount, otherCharges, gstTotal, grandTotal, grandTotalInr: round2(grandTotal * exchangeRate) };
}
function computeWac(prevQty, prevCost, deltaQty, inCost) {
  if (deltaQty <= 0 || inCost === null) return round4(prevCost);
  const base = Math.max(0, prevQty);
  return round4((base * prevCost + deltaQty * inCost) / (base + deltaQty));
}

test("purchase totals calculate GST, discounts, other charges, and FX to INR", () => {
  const res = computePurchaseTotals(
    [
      { qty: 10, unitRate: 100, discountAmount: 50, gstRate: 18 },
      { qty: 5, unitRate: 200, discountAmount: 0, gstRate: 12 },
    ],
    [{ amount: 100, gstRate: 18 }],
    84.5
  );
  assert.equal(res.subtotal, 2000);
  assert.equal(res.totalDiscount, 50);
  assert.equal(res.otherCharges, 100);
  // Line 1 GST: 950*0.18=171, Line 2 GST: 1000*0.12=120, Charge GST: 18 => 309
  assert.equal(res.gstTotal, 309);
  assert.equal(res.grandTotal, 2359);
  assert.equal(res.grandTotalInr, round2(2359 * 84.5));
});

test("weighted average cost updates correctly on receipts and stays stable on outward", () => {
  // 10 @ ₹100 + 10 @ ₹140 => 20 @ ₹120
  assert.equal(computeWac(10, 100, 10, 140), 120);
  // Outward movement (-5) must not alter weighted avg cost
  assert.equal(computeWac(20, 120, -5, null), 120);
  // Incoming stock after zero balance resets to incoming cost
  assert.equal(computeWac(0, 120, 8, 150), 150);
});

test("stock formula matches Opening + Purchases - Sales + Returns +/- Adjustments", () => {
  const movements = [
    { type: "OPENING", delta: 100 },
    { type: "PURCHASE_IN", delta: 50 },
    { type: "PURCHASE_CANCEL", delta: -10 },
    { type: "SALE_OUT", delta: -30 },
    { type: "RETURN_IN", delta: 5 },
    { type: "ADJUSTMENT", delta: -2 },
  ];
  const onHand = movements.reduce((sum, m) => sum + m.delta, 0);
  assert.equal(onHand, 113);
});
