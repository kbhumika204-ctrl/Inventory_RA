import type { PoolClient } from "pg";
import { computeWeightedAverageCost, getIndianFinancialYear, round4 } from "@/lib/calculations";

export async function nextDocumentNumber(
  client: PoolClient,
  docType: "PO" | "PI" | "ADJ" | "SO" | "SI",
  dateStr?: string
): Promise<string> {
  const fy = getIndianFinancialYear(dateStr);
  const prefix = `${docType}/${fy}/`;

  const res = await client.query<{ last_number: string }>(
    `INSERT INTO document_sequences (doc_type, financial_year, prefix, last_number, updated_at)
     VALUES ($1, $2, $3, 1, now())
     ON CONFLICT (doc_type, financial_year)
     DO UPDATE SET last_number = document_sequences.last_number + 1, updated_at = now()
     RETURNING last_number`,
    [docType, fy, prefix]
  );

  const num = Number(res.rows[0].last_number);
  return `${prefix}${String(num).padStart(5, "0")}`;
}

export type StockMovementType =
  | "OPENING"
  | "PURCHASE_IN"
  | "PURCHASE_CANCEL"
  | "SALE_OUT"
  | "SALE_CANCEL"
  | "ADJUSTMENT"
  | "RETURN_IN"
  | "RETURN_OUT"
  | "ADJ_CANCEL";

export interface StockMovementInput {
  itemId: string;
  movementType: StockMovementType;
  qtyDelta: number;
  unitCostInr?: number | null;
  sourceDocType: "PURCHASE_INVOICE" | "STOCK_ADJUSTMENT" | "SALES_INVOICE";
  sourceDocId: string;
  sourceDocNo: string;
  remarks?: string | null;
  userId: string;
}

/**
 * Atomically records append-only stock_ledger rows and updates stock_balances.
 * Locks rows in ascending item_id order to prevent deadlocks under concurrency.
 */
export async function applyStockMovements(
  client: PoolClient,
  movements: StockMovementInput[]
): Promise<void> {
  if (movements.length === 0) return;

  // Deterministic lock ordering by itemId prevents circular waits / deadlocks
  const uniqueItemIds = [...new Set(movements.map((m) => m.itemId))].sort();

  for (const itemId of uniqueItemIds) {
    await client.query(
      `INSERT INTO stock_balances (item_id, qty_on_hand, avg_cost_inr)
       VALUES ($1, 0, 0)
       ON CONFLICT (item_id) DO NOTHING`,
      [itemId]
    );
  }

  const lockRes = await client.query<{
    item_id: string;
    qty_on_hand: string;
    avg_cost_inr: string;
  }>(
    `SELECT item_id, qty_on_hand, avg_cost_inr
     FROM stock_balances
     WHERE item_id = ANY($1::uuid[])
     ORDER BY item_id ASC
     FOR UPDATE`,
    [uniqueItemIds]
  );

  const balanceMap = new Map<string, { qty: number; avgCost: number }>();
  for (const r of lockRes.rows) {
    balanceMap.set(r.item_id, {
      qty: Number(r.qty_on_hand),
      avgCost: Number(r.avg_cost_inr),
    });
  }

  for (const mv of movements) {
    const ledgerRes = await client.query<{ id: string }>(
      `INSERT INTO stock_ledger (
         item_id, movement_type, qty_delta, unit_cost_inr,
         source_doc_type, source_doc_id, source_doc_no, remarks, created_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [
        mv.itemId,
        mv.movementType,
        mv.qtyDelta,
        mv.unitCostInr ?? null,
        mv.sourceDocType,
        mv.sourceDocId,
        mv.sourceDocNo,
        mv.remarks ?? null,
        mv.userId,
      ]
    );

    const lastMovementId = Number(ledgerRes.rows[0].id);
    const cur = balanceMap.get(mv.itemId) ?? { qty: 0, avgCost: 0 };
    const newQty = round4(cur.qty + mv.qtyDelta);
    const newAvgCost = computeWeightedAverageCost(
      cur.qty,
      cur.avgCost,
      mv.qtyDelta,
      mv.unitCostInr ?? null
    );

    balanceMap.set(mv.itemId, { qty: newQty, avgCost: newAvgCost });

    await client.query(
      `UPDATE stock_balances
       SET qty_on_hand = $1,
           avg_cost_inr = $2,
           last_movement_id = $3,
           updated_at = now()
       WHERE item_id = $4`,
      [newQty, newAvgCost, lastMovementId, mv.itemId]
    );
  }
}

export async function refreshPurchaseOrderStatus(
  client: PoolClient,
  purchaseOrderId: string
): Promise<string> {
  const poRes = await client.query<{ status: string }>(
    `SELECT status FROM purchase_orders WHERE id = $1 FOR UPDATE`,
    [purchaseOrderId]
  );
  if (poRes.rowCount === 0) return "OPEN";
  if (poRes.rows[0].status === "CANCELLED") return "CANCELLED";

  const linesRes = await client.query<{ qty: string; received_qty: string }>(
    `SELECT qty, received_qty FROM purchase_order_lines WHERE purchase_order_id = $1`,
    [purchaseOrderId]
  );

  let anyReceived = false;
  let allReceived = linesRes.rows.length > 0;
  for (const row of linesRes.rows) {
    const qty = Number(row.qty);
    const rec = Number(row.received_qty);
    if (rec > 0) anyReceived = true;
    if (rec + 0.0001 < qty) allReceived = false;
  }

  const nextStatus = allReceived ? "CLOSED" : anyReceived ? "PARTIAL" : "OPEN";
  await client.query(
    `UPDATE purchase_orders SET status = $1, updated_at = now() WHERE id = $2`,
    [nextStatus, purchaseOrderId]
  );
  return nextStatus;
}

export async function refreshSalesOrderStatus(
  client: PoolClient,
  salesOrderId: string
): Promise<string> {
  const soRes = await client.query<{ status: string }>(
    `SELECT status FROM sales_orders WHERE id = $1 FOR UPDATE`,
    [salesOrderId]
  );
  if (soRes.rowCount === 0) return "OPEN";
  if (soRes.rows[0].status === "CANCELLED") return "CANCELLED";

  const linesRes = await client.query<{ qty: string; invoiced_qty: string }>(
    `SELECT qty, invoiced_qty FROM sales_order_lines WHERE sales_order_id = $1`,
    [salesOrderId]
  );

  let anyInvoiced = false;
  let allInvoiced = linesRes.rows.length > 0;
  for (const row of linesRes.rows) {
    const qty = Number(row.qty);
    const inv = Number(row.invoiced_qty);
    if (inv > 0) anyInvoiced = true;
    if (inv + 0.0001 < qty) allInvoiced = false;
  }

  const nextStatus = allInvoiced ? "CLOSED" : anyInvoiced ? "PARTIAL" : "OPEN";
  await client.query(
    `UPDATE sales_orders SET status = $1, updated_at = now() WHERE id = $2`,
    [nextStatus, salesOrderId]
  );
  return nextStatus;
}
