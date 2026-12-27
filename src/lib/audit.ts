import type { PoolClient } from "pg";
import { query } from "@/lib/db";

export interface AuditEntry {
  userId?: string | null;
  userEmail?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValues?: unknown;
  newValues?: unknown;
  ipAddress?: string | null;
  requestId?: string | null;
}

export async function writeAuditLog(
  entry: AuditEntry,
  client?: PoolClient
): Promise<void> {
  const sql = `
    INSERT INTO audit_log (
      user_id, user_email, action, entity_type, entity_id,
      old_values, new_values, ip_address, request_id
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)
  `;
  const params = [
    entry.userId ?? null,
    entry.userEmail ?? null,
    entry.action,
    entry.entityType,
    entry.entityId,
    entry.oldValues !== undefined ? JSON.stringify(entry.oldValues) : null,
    entry.newValues !== undefined ? JSON.stringify(entry.newValues) : null,
    entry.ipAddress ?? null,
    entry.requestId ?? null,
  ];

  if (client) {
    await client.query(sql, params);
  } else {
    await query(sql, params);
  }
}
