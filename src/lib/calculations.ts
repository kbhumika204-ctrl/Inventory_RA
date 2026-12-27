export interface LineInput {
  qty: number;
  unitRate: number;
  discountAmount?: number;
  gstRate?: number;
}

export interface ChargeInput {
  chargeName: string;
  amount: number;
  gstRate?: number;
}

export interface CalculatedLine {
  qty: number;
  unitRate: number;
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  gstRate: number;
  gstAmount: number;
  lineTotal: number;
  unitCostInr: number;
}

export interface CalculatedCharge {
  chargeName: string;
  amount: number;
  gstRate: number;
  gstAmount: number;
}

export interface DocumentTotals {
  lines: CalculatedLine[];
  charges: CalculatedCharge[];
  subtotal: number;
  discountAmount: number;
  otherCharges: number;
  gstTotal: number;
  grandTotal: number;
  grandTotalInr: number;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}

/**
 * Deterministic calculation for Purchase Orders and Purchase Invoices.
 * Invoice Total = sum(line taxable + line GST) + sum(charge amount + charge GST) - docDiscount
 */
export function calculatePurchaseDocument(
  lines: LineInput[],
  charges: ChargeInput[] = [],
  exchangeRate = 1,
  docDiscount = 0
): DocumentTotals {
  if (!Number.isFinite(exchangeRate) || exchangeRate <= 0) {
    throw new Error("Exchange rate must be greater than zero.");
  }

  let subtotal = 0;
  let lineDiscounts = 0;
  let lineGstTotal = 0;

  const calculatedLines: CalculatedLine[] = lines.map((line) => {
    const qty = Number(line.qty);
    const unitRate = Number(line.unitRate);
    const discountAmount = round2(Math.max(0, Number(line.discountAmount ?? 0)));
    const gstRate = Number(line.gstRate ?? 0);

    const grossAmount = round2(qty * unitRate);
    const taxableValue = round2(Math.max(0, grossAmount - discountAmount));
    const gstAmount = round2((taxableValue * gstRate) / 100);
    const lineTotal = round2(taxableValue + gstAmount);
    const unitCostInr = qty > 0 ? round4((taxableValue / qty) * exchangeRate) : 0;

    subtotal += grossAmount;
    lineDiscounts += discountAmount;
    lineGstTotal += gstAmount;

    return {
      qty,
      unitRate,
      grossAmount,
      discountAmount,
      taxableValue,
      gstRate,
      gstAmount,
      lineTotal,
      unitCostInr,
    };
  });

  let otherCharges = 0;
  let chargeGstTotal = 0;

  const calculatedCharges: CalculatedCharge[] = charges
    .filter((c) => c.chargeName.trim().length > 0 && Number(c.amount) >= 0)
    .map((c) => {
      const amount = round2(Number(c.amount));
      const gstRate = Number(c.gstRate ?? 0);
      const gstAmount = round2((amount * gstRate) / 100);
      otherCharges += amount;
      chargeGstTotal += gstAmount;
      return {
        chargeName: c.chargeName.trim(),
        amount,
        gstRate,
        gstAmount,
      };
    });

  const extraDocDiscount = round2(Math.max(0, Number(docDiscount || 0)));
  const totalDiscount = round2(lineDiscounts + extraDocDiscount);
  const gstTotal = round2(lineGstTotal + chargeGstTotal);
  const grandTotal = round2(Math.max(0, subtotal - totalDiscount + otherCharges + gstTotal));
  const grandTotalInr = round2(grandTotal * exchangeRate);

  return {
    lines: calculatedLines,
    charges: calculatedCharges,
    subtotal: round2(subtotal),
    discountAmount: totalDiscount,
    otherCharges: round2(otherCharges),
    gstTotal,
    grandTotal,
    grandTotalInr,
  };
}

/**
 * Weighted average unit cost update helper (INR).
 * When stock goes negative or zero, resets cleanly to incoming cost on positive receipts.
 */
export function computeWeightedAverageCost(
  prevQty: number,
  prevAvgCostInr: number,
  deltaQty: number,
  incomingUnitCostInr: number | null
): number {
  if (deltaQty <= 0 || incomingUnitCostInr === null || incomingUnitCostInr < 0) {
    return round4(Math.max(0, prevAvgCostInr));
  }
  const baseQty = Math.max(0, prevQty);
  const newQty = baseQty + deltaQty;
  if (newQty <= 0) return round4(incomingUnitCostInr);
  const totalValue = baseQty * prevAvgCostInr + deltaQty * incomingUnitCostInr;
  return round4(totalValue / newQty);
}

export function getIndianFinancialYear(dateStr?: string): string {
  const d = dateStr ? new Date(dateStr) : new Date();
  const year = d.getFullYear();
  const month = d.getMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String(startYear + 1).slice(-2);
  return `${startYear}-${endShort}`;
}

// ============================================================================
// Phase 3: Sales & GST Calculations (CGST/SGST intra-state vs IGST inter-state)
// Pending CA review & approval prior to production go-live.
// ============================================================================

export interface SalesLineInput {
  qty: number;
  unitRate: number;
  discountAmount?: number;
  gstRate: number;
}

export interface CalculatedSalesLine {
  qty: number;
  unitRate: number;
  grossAmount: number;
  discountAmount: number;
  taxableValue: number;
  gstRate: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
}

export interface SalesDocumentTotals {
  lines: CalculatedSalesLine[];
  subtotal: number;
  discountAmount: number;
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  gstTotal: number;
  roundOff: number;
  grandTotal: number;
}

export function calculateSalesDocument(
  lines: SalesLineInput[],
  isInterstate: boolean,
  docDiscount = 0
): SalesDocumentTotals {
  let subtotal = 0;
  let lineDiscounts = 0;
  let taxableTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  const calculatedLines: CalculatedSalesLine[] = lines.map((line) => {
    const qty = Number(line.qty);
    const unitRate = Number(line.unitRate);
    const discountAmount = round2(Math.max(0, Number(line.discountAmount ?? 0)));
    const gstRate = Number(line.gstRate ?? 0);

    const grossAmount = round2(qty * unitRate);
    const taxableValue = round2(Math.max(0, grossAmount - discountAmount));

    let cgstRate = 0;
    let sgstRate = 0;
    let igstRate = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;

    if (isInterstate) {
      igstRate = gstRate;
      igstAmount = round2((taxableValue * igstRate) / 100);
    } else {
      cgstRate = round2(gstRate / 2);
      sgstRate = round2(gstRate / 2);
      const halfTax = round2((taxableValue * gstRate) / 200);
      cgstAmount = halfTax;
      sgstAmount = halfTax;
    }

    const lineTotal = round2(taxableValue + cgstAmount + sgstAmount + igstAmount);

    subtotal += grossAmount;
    lineDiscounts += discountAmount;
    taxableTotal += taxableValue;
    cgstTotal += cgstAmount;
    sgstTotal += sgstAmount;
    igstTotal += igstAmount;

    return {
      qty,
      unitRate,
      grossAmount,
      discountAmount,
      taxableValue,
      gstRate,
      cgstRate,
      sgstRate,
      igstRate,
      cgstAmount,
      sgstAmount,
      igstAmount,
      lineTotal,
    };
  });

  const extraDiscount = round2(Math.max(0, Number(docDiscount || 0)));
  const totalDiscount = round2(lineDiscounts + extraDiscount);
  const netTaxable = round2(Math.max(0, taxableTotal - extraDiscount));
  const gstTotal = round2(cgstTotal + sgstTotal + igstTotal);
  const rawTotal = round2(netTaxable + gstTotal);
  const roundedTotal = Math.round(rawTotal);
  const roundOff = round2(roundedTotal - rawTotal);

  return {
    lines: calculatedLines,
    subtotal: round2(subtotal),
    discountAmount: totalDiscount,
    taxableTotal: netTaxable,
    cgstTotal: round2(cgstTotal),
    sgstTotal: round2(sgstTotal),
    igstTotal: round2(igstTotal),
    gstTotal,
    roundOff,
    grandTotal: roundedTotal,
  };
}

