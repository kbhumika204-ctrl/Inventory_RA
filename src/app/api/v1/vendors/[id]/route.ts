import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { vendorSchema } from "@/lib/validators";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "vendors.write");
    const { id } = await ctx.params;
    const raw = await req.json();
    const version = Number(raw.version);
    const body = vendorSchema.parse(raw);

    if (!Number.isInteger(version) || version < 1) {
      return fail(400, "VERSION_REQUIRED", "Record version is required for update.");
    }

    const result = await withTransaction(async (client) => {
      const prevRes = await client.query(`SELECT * FROM vendors WHERE id = $1 FOR UPDATE`, [id]);
      if (prevRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const prev = prevRes.rows[0];
      if (prev.version !== version) return { error: "VERSION_CONFLICT" as const };

      const upd = await client.query(
        `UPDATE vendors
         SET code = $1, name = $2, contact_person = $3, phone = $4, email = $5,
             gstin = $6, pan = $7, address_line1 = $8, address_line2 = $9,
             city = $10, state = $11, pincode = $12, country = $13,
             bank_details = $14, notes = $15, is_active = $16,
             version = version + 1, updated_by = $17, updated_at = now()
         WHERE id = $18
         RETURNING *`,
        [
          body.code,
          body.name,
          body.contactPerson ?? null,
          body.phone ?? null,
          body.email || null,
          body.gstin ?? null,
          body.pan ?? null,
          body.addressLine1 ?? null,
          body.addressLine2 ?? null,
          body.city ?? null,
          body.state ?? null,
          body.pincode ?? null,
          body.country,
          body.bankDetails ?? null,
          body.notes ?? null,
          body.isActive,
          user.id,
          id,
        ]
      );
      const next = upd.rows[0];
      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "UPDATE",
          entityType: "VENDOR",
          entityId: id,
          oldValues: { ...prev, bank_details: prev.bank_details ? "[REDACTED]" : null },
          newValues: { ...next, bank_details: next.bank_details ? "[REDACTED]" : null },
          ipAddress: getClientIp(req),
        },
        client
      );
      return { row: next };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Vendor not found.");
      return fail(409, "VERSION_CONFLICT", "This vendor was modified by another user. Reload and retry.");
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
