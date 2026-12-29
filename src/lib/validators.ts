import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Username or email is required."),
  password: z.string().min(1, "Password is required."),
});

export const itemCreateSchema = z.object({
  name: z.string().trim().min(2, "Product name must be at least 2 characters.").max(200),
  description: z.string().trim().max(2000).optional().nullable(),
  sku: z.string().trim().toUpperCase().max(64).optional().nullable(),
  legacyCode: z.string().trim().max(64).optional().nullable(),
  skuYear: z.string().trim().regex(/^\d{4}$/, "Year must be 4 digits (e.g. 2026).").default(() => String(new Date().getFullYear())),
  // Accept EITHER typed text names (primary workflow) OR existing UUIDs
  categoryId: z.string().uuid().optional().nullable(),
  categoryName: z.string().trim().max(100).optional().nullable(),
  subcategoryId: z.string().uuid().optional().nullable(),
  subcategoryName: z.string().trim().max(100).optional().nullable(),
  genderId: z.string().uuid().optional().nullable(),
  genderName: z.string().trim().max(100).optional().nullable(),
  colorId: z.string().uuid().optional().nullable(),
  colorName: z.string().trim().max(100).optional().nullable(),
  sizeId: z.string().uuid().optional().nullable(),
  sizeName: z.string().trim().max(100).optional().nullable(),
  hsnCode: z.string().trim().max(20).optional().nullable(),
  gstRate: z.coerce.number().min(0).max(100).default(0),
  unitOfMeasure: z.string().trim().min(1).max(16).default("PCS"),
  isActive: z.boolean().default(true),
  ignoreSimilarWarning: z.boolean().optional().default(false),
}).refine((d) => Boolean(d.categoryId || (d.categoryName && d.categoryName.trim().length > 0)), {
  message: "Category / Patch is required.",
  path: ["categoryName"],
});

export const itemUpdateSchema = z.object({
  version: z.number().int().positive(),
  name: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(2000).optional().nullable(),
  legacyCode: z.string().trim().max(64).optional().nullable(),
  subcategoryId: z.string().uuid().optional().nullable(),
  hsnCode: z.string().trim().max(20).optional().nullable(),
  gstRate: z.coerce.number().min(0).max(100).optional(),
  unitOfMeasure: z.string().trim().min(1).max(16).optional(),
  isActive: z.boolean().optional(),
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
});

export const skuChangeSchema = z.object({
  newSku: z.string().trim().toUpperCase().min(2).max(64),
  reason: z.string().trim().min(3, "Reason is required for SKU changes.").max(500),
});

export const skuConfigUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  separator: z.string().max(2).default(""),
  seriesStyle: z.enum(["NUMERIC", "ALPHANUMERIC"]),
  seriesScope: z.enum(["GLOBAL", "BY_COMBINATION", "BY_YEAR"]),
  seriesLength: z.number().int().min(3).max(10),
  isConfirmed: z.boolean(),
  segments: z
    .array(
      z.object({
        key: z.enum(["year", "category", "gender", "color", "size", "series"]),
        label: z.string().trim().min(1).max(40),
        length: z.number().int().min(1).max(10),
        padChar: z.string().length(1).default("0"),
        required: z.boolean().default(true),
      })
    )
    .min(2)
    .max(6),
});

export const attributeCreateSchema = z.object({
  type: z.enum(["category", "subcategory", "gender", "color", "size"]),
  code: z.string().trim().toUpperCase().min(1).max(12),
  name: z.string().trim().min(1).max(100),
  categoryId: z.string().uuid().optional().nullable(),
});

export const vendorSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(32),
  name: z.string().trim().min(2).max(200),
  contactPerson: z.string().trim().max(120).optional().nullable(),
  phone: z
    .string()
    .trim()
    .regex(/^\d{0,10}$/, "Contact number must contain only digits (up to 10 digits).")
    .optional()
    .or(z.literal(""))
    .nullable(),
  email: z.string().trim().email().optional().or(z.literal("")).nullable(),
  gstin: z.string().trim().toUpperCase().max(20).optional().nullable(),
  pan: z.string().trim().toUpperCase().max(15).optional().nullable(),
  addressLine1: z.string().trim().max(250).optional().nullable(),
  addressLine2: z.string().trim().max(250).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  pincode: z.string().trim().max(16).optional().nullable(),
  country: z.string().trim().max(80).default("India"),
  bankDetails: z.string().trim().max(500).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const customerSchema = z.object({
  code: z.string().trim().toUpperCase().min(1).max(32),
  name: z.string().trim().min(2).max(200),
  contactPerson: z.string().trim().max(120).optional().nullable(),
  phone: z
    .string()
    .trim()
    .regex(/^\d{0,10}$/, "Contact number must contain only digits (up to 10 digits).")
    .optional()
    .or(z.literal(""))
    .nullable(),
  email: z.string().trim().email().optional().or(z.literal("")).nullable(),
  gstin: z.string().trim().toUpperCase().max(20).optional().nullable(),
  addressLine1: z.string().trim().max(250).optional().nullable(),
  addressLine2: z.string().trim().max(250).optional().nullable(),
  city: z.string().trim().max(100).optional().nullable(),
  state: z.string().trim().max(100).optional().nullable(),
  pincode: z.string().trim().max(16).optional().nullable(),
  country: z.string().trim().max(80).default("India"),
  notes: z.string().trim().max(1000).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const importColumnMappingSchema = z.object({
  columnMapping: z.object({
    name: z.string().min(1, "Product Name column mapping is required."),
    sku: z.string().optional().nullable(),
    legacyCode: z.string().optional().nullable(),
    description: z.string().optional().nullable(),
    skuYear: z.string().optional().nullable(),
    category: z.string().min(1, "Category column mapping is required."),
    subcategory: z.string().optional().nullable(),
    gender: z.string().optional().nullable(),
    color: z.string().optional().nullable(),
    size: z.string().optional().nullable(),
    hsnCode: z.string().optional().nullable(),
    gstRate: z.string().optional().nullable(),
    unitOfMeasure: z.string().optional().nullable(),
  }),
  autoCreateAttributes: z.boolean().default(true),
});

// ============================================================================
// Phase 2: Purchase Orders, Purchase Invoices & Inventory Adjustments
// ============================================================================

const chargeSchema = z.object({
  chargeName: z.string().trim().min(1, "Charge name is required.").max(100),
  amount: z.coerce.number().min(0, "Charge amount cannot be negative."),
  gstRate: z.coerce.number().min(0).max(100).default(0),
});

const purchaseLineSchema = z.object({
  itemId: z.string().uuid("Select a valid product."),
  purchaseOrderLineId: z.string().uuid().optional().nullable(),
  qty: z.coerce.number().positive("Quantity must be greater than zero."),
  unitRate: z.coerce.number().min(0, "Rate cannot be negative."),
  discountAmount: z.coerce.number().min(0).default(0),
  gstRate: z.coerce.number().min(0).max(100).optional(),
});

export const purchaseOrderCreateSchema = z.object({
  poDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  vendorId: z.string().uuid("Select a valid vendor."),
  currencyCode: z.string().trim().toUpperCase().min(3).max(6).default("INR"),
  exchangeRate: z.coerce.number().positive("Exchange rate must be greater than zero.").default(1),
  docDiscount: z.coerce.number().min(0).default(0),
  remarks: z.string().trim().max(1000).optional().nullable(),
  lines: z.array(purchaseLineSchema).min(1, "Add at least one product line."),
  charges: z.array(chargeSchema).default([]),
});

export const purchaseInvoiceCreateSchema = z.object({
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  vendorInvoiceNo: z.string().trim().min(1, "Vendor invoice number is required.").max(80),
  vendorInvoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  purchaseOrderId: z.string().uuid().optional().nullable(),
  vendorId: z.string().uuid("Select a valid vendor."),
  currencyCode: z.string().trim().toUpperCase().min(3).max(6).default("INR"),
  exchangeRate: z.coerce.number().positive("Exchange rate must be greater than zero.").default(1),
  docDiscount: z.coerce.number().min(0).default(0),
  vendorInvoiceTotal: z.coerce.number().min(0).optional().nullable(),
  remarks: z.string().trim().max(1000).optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional().nullable(),
  lines: z.array(purchaseLineSchema).min(1, "Add at least one product line."),
  charges: z.array(chargeSchema).default([]),
});

export const cancelDocumentSchema = z.object({
  reason: z.string().trim().min(3, "Provide a cancellation reason.").max(500),
});

export const stockAdjustmentCreateSchema = z.object({
  adjDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  adjType: z.enum(["OPENING", "ADJUSTMENT", "RETURN_IN", "RETURN_OUT"]),
  reason: z.string().trim().min(3, "Reason is required.").max(500),
  referenceDocNo: z.string().trim().max(80).optional().nullable(),
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid("Select a valid product."),
        qtyDelta: z.coerce
          .number()
          .refine((v) => v !== 0 && Number.isFinite(v), "Quantity adjustment cannot be zero."),
        unitCostInr: z.coerce.number().min(0).optional().nullable(),
        remarks: z.string().trim().max(300).optional().nullable(),
      })
    )
    .min(1, "Add at least one item line."),
});

export const stockAdjustmentRejectSchema = z.object({
  rejectionReason: z.string().trim().min(3, "Rejection reason is required.").max(500),
});

// ============================================================================
// Phase 3: Sales Orders & Sales Invoices
// ============================================================================

const salesLineSchema = z.object({
  itemId: z.string().uuid("Select a valid product."),
  salesOrderLineId: z.string().uuid().optional().nullable(),
  qty: z.coerce.number().positive("Quantity must be greater than zero."),
  unitRate: z.coerce.number().min(0, "Selling price cannot be negative."),
  discountAmount: z.coerce.number().min(0).default(0),
});

export const salesOrderCreateSchema = z.object({
  soDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  customerId: z.string().uuid("Select a valid customer."),
  placeOfSupply: z.string().trim().max(80).optional().nullable(),
  isInterstate: z.boolean().default(false),
  docDiscount: z.coerce.number().min(0).default(0),
  remarks: z.string().trim().max(1000).optional().nullable(),
  lines: z.array(salesLineSchema).min(1, "Add at least one product line."),
});

export const salesInvoiceCreateSchema = z.object({
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD date format."),
  customerId: z.string().uuid("Select a valid customer."),
  salesOrderId: z.string().uuid().optional().nullable(),
  placeOfSupply: z.string().trim().max(80).optional().nullable(),
  isInterstate: z.boolean().default(false),
  docDiscount: z.coerce.number().min(0).default(0),
  remarks: z.string().trim().max(1000).optional().nullable(),
  idempotencyKey: z.string().trim().max(120).optional().nullable(),
  lines: z.array(salesLineSchema).min(1, "Add at least one product line."),
});

