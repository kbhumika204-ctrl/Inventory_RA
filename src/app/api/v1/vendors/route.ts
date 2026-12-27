import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { handleApiError, ok } from "@/lib/api-response";
import { vendorSchema } from "@/lib/validators";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "vendors.read");
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
    const status = req.nextUrl.searchParams.get("status") ?? "all";

    const where: string[] = [];
    const params: unknown[] = [];

    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      where.push(`(code ILIKE ${p} OR name ILIKE ${p} OR COALESCE(gstin, '') ILIKE ${p} OR COALESCE(phone, '') ILIKE ${p})`);
    }
    if (status === "active") where.push("is_active = TRUE");
    if (status === "inactive") where.push("is_active = FALSE");

    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const res = await query(
      `SELECT id, code, name, contact_person, phone, email, gstin, pan,
              address_line1, address_line2, city, state, pincode, country,
              bank_details, notes, is_active, version, created_at, updated_at
       FROM vendors
       ${whereClause}
       ORDER BY name ASC
       LIMIT 200`,
      params
    );

    return ok(res.rows);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission(req, "vendors.write");
    const body = vendorSchema.parse(await req.json());

    const created = await withTransaction(async (client) => {
      const res = await client.query(
        `INSERT INTO vendors (
           code, name, contact_person, phone, email, gstin, pan,
           address_line1, address_line2, city, state, pincode, country,
           bank_details, notes, is_active, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$17)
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
        ]
      );
      const row = res.rows[0];
      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CREATE",
          entityType: "VENDOR",
          entityId: row.id,
          newValues: { ...row, bank_details: row.bank_details ? "[REDACTED]" : null },
          ipAddress: getClientIp(req),
        },
        client
      );
      return row;
    });

    return ok(created, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
