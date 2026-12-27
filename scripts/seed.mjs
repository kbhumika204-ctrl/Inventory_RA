import crypto from "node:crypto";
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
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.resolve(process.cwd(), ".env.local"));
loadEnvFile(path.resolve(process.cwd(), ".env"));

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("ERROR: DATABASE_URL is not set.");
  process.exit(1);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

const PERMISSIONS = [
  ["items.read", "items", "View items and search catalog"],
  ["items.write", "items", "Create and edit items"],
  ["items.sku_change", "items", "Change an existing item SKU (recorded in sku_history)"],
  ["items.deactivate", "items", "Activate or deactivate items"],
  ["items.approve", "items", "Approve pending items"],
  ["vendors.read", "vendors", "View vendor master"],
  ["vendors.write", "vendors", "Create and edit vendors"],
  ["customers.read", "customers", "View customer master"],
  ["customers.write", "customers", "Create and edit customers"],
  ["sku.config", "sku", "Configure SKU pattern and attribute codes"],
  ["imports.run", "imports", "Upload and run bulk Excel imports"],
  ["audit.read", "audit", "View append-only audit logs"],
  ["users.manage", "admin", "Manage users and role assignments"],
  // Phase 2: Purchase Inward & Inventory Management
  ["purchase.read", "purchase", "View purchase orders and purchase invoices"],
  ["purchase.write", "purchase", "Create and edit draft purchase orders and invoices"],
  ["purchase.post", "purchase", "Post purchase invoices (increases stock)"],
  ["purchase.cancel", "purchase", "Cancel posted purchase invoices (reverses stock)"],
  ["inventory.read", "inventory", "View stock balances, ledger, and valuation"],
  ["inventory.request", "inventory", "Request opening stock, returns, and adjustments"],
  ["inventory.approve", "inventory", "Approve or reject stock adjustments and returns"],
  // Phase 3: Sales & GST Management
  ["sales.read", "sales", "View sales orders and sales invoices"],
  ["sales.write", "sales", "Create draft sales orders and sales invoices"],
  ["sales.post", "sales", "Post sales invoices (deducts stock)"],
  ["sales.cancel", "sales", "Cancel posted sales invoices (reverses stock)"],
  ["reports.gst", "reports", "View GST return summaries and HSN reports"],
];

const ROLES = [
  {
    code: "ADMIN",
    name: "Administrator",
    description: "Full access to Phase 1 Master Management, SKU Configuration, Imports, and Audit Logs",
    perms: PERMISSIONS.map((p) => p[0]),
  },
  {
    code: "MANAGER",
    name: "Manager",
    description: "Manage items, approve SKUs, manage vendors/customers, run imports, view audit log",
    perms: [
      "items.read", "items.write", "items.sku_change", "items.deactivate", "items.approve",
      "vendors.read", "vendors.write", "customers.read", "customers.write",
      "imports.run", "audit.read",
      "purchase.read", "purchase.write", "purchase.post", "purchase.cancel",
      "inventory.read", "inventory.request", "inventory.approve",
      "sales.read", "sales.write", "sales.post", "sales.cancel", "reports.gst",
    ],
  },
  {
    code: "PURCHASE_STAFF",
    name: "Purchase Staff",
    description: "View items, manage purchase orders and draft purchase invoices",
    perms: ["items.read", "vendors.read", "purchase.read", "purchase.write", "inventory.read"],
  },
  {
    code: "SALES_STAFF",
    name: "Sales Staff",
    description: "View items, manage sales orders and draft sales invoices",
    perms: ["items.read", "customers.read", "inventory.read", "sales.read", "sales.write"],
  },
  {
    code: "STORE_STAFF",
    name: "Store Staff",
    description: "View stock and request adjustments/returns",
    perms: ["items.read", "purchase.read", "inventory.read", "inventory.request"],
  },
];

// Proposed SKU structure from approved PRD — marked is_confirmed = FALSE.
// NO unconfirmed attribute codes (categories, genders, colors, sizes) are seeded here.
const DEFAULT_DRAFT_SKU_SEGMENTS = [
  { key: "year", label: "Year", length: 4, padChar: "0", required: true },
  { key: "category", label: "Patch / Category", length: 3, padChar: "0", required: true },
  { key: "gender", label: "Gender", length: 2, padChar: "0", required: true },
  { key: "color", label: "Colour", length: 2, padChar: "0", required: true },
  { key: "size", label: "Size", length: 2, padChar: "0", required: true },
  { key: "series", label: "Series", length: 5, padChar: "0", required: true },
];

async function run() {
  const pool = new Pool({ connectionString });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // 1. Seed permissions
    const permIds = new Map();
    for (const [code, module, description] of PERMISSIONS) {
      const res = await client.query(
        `INSERT INTO permissions (code, module, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description
         RETURNING id`,
        [code, module, description]
      );
      permIds.set(code, res.rows[0].id);
    }

    // 2. Seed roles and role_permissions
    const roleIds = new Map();
    for (const role of ROLES) {
      const res = await client.query(
        `INSERT INTO roles (code, name, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
         RETURNING id`,
        [role.code, role.name, role.description]
      );
      const roleId = res.rows[0].id;
      roleIds.set(role.code, roleId);

      for (const permCode of role.perms) {
        await client.query(
          `INSERT INTO role_permissions (role_id, permission_id)
           VALUES ($1, $2)
           ON CONFLICT DO NOTHING`,
          [roleId, permIds.get(permCode)]
        );
      }
    }

    // 3. Seed initial Admin user
    const adminEmail = (process.env.SEED_ADMIN_EMAIL || "admin@inventory.local").toLowerCase();
    const adminPassword = process.env.SEED_ADMIN_PASSWORD || "ChangeMe@2026!";
    const adminName = process.env.SEED_ADMIN_NAME || "System Administrator";

    let adminId;
    const existingAdmin = await client.query("SELECT id FROM users WHERE email = $1", [adminEmail]);
    if (existingAdmin.rowCount > 0) {
      adminId = existingAdmin.rows[0].id;
      console.log(`[skip] Admin user already exists: ${adminEmail}`);
    } else {
      const inserted = await client.query(
        `INSERT INTO users (email, full_name, password_hash, is_active)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id`,
        [adminEmail, adminName, hashPassword(adminPassword)]
      );
      adminId = inserted.rows[0].id;
      console.log(`[ok] Created admin user: ${adminEmail}`);
    }

    await client.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [adminId, roleIds.get("ADMIN")]
    );

    // 4. Seed DRAFT (unconfirmed) SKU configuration only if none exists
    const existingCfg = await client.query("SELECT id FROM sku_configs WHERE is_active = TRUE");
    if (existingCfg.rowCount === 0) {
      await client.query(
        `INSERT INTO sku_configs (name, description, segments, separator, series_style, series_scope, series_length, is_confirmed, is_active, updated_by)
         VALUES ($1, $2, $3::jsonb, '', 'ALPHANUMERIC', 'GLOBAL', 5, FALSE, TRUE, $4)`,
        [
          "Proposed PRD Pattern (Pending Client Confirmation)",
          "Year + Patch/Category + Gender + Colour + Size + Series. Update lengths, separator, and mark Confirmed once client signs off.",
          JSON.stringify(DEFAULT_DRAFT_SKU_SEGMENTS),
          adminId,
        ]
      );
      console.log("[ok] Created draft SKU configuration (is_confirmed = FALSE). No unconfirmed attribute codes were seeded.");
    } else {
      console.log("[skip] Active SKU configuration already exists.");
    }

    await client.query("COMMIT");
    console.log("Seed completed successfully.");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

run().catch((err) => {
  console.error("Seed failed:", err.message);
  process.exit(1);
});
