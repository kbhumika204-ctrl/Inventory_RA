import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { AuthError } from "@/lib/auth";

export function newRequestId(): string {
  return crypto.randomUUID().slice(0, 8);
}

export function ok<T>(data: T, meta?: Record<string, unknown>, status = 200) {
  return NextResponse.json({ data, meta: meta ?? null, error: null }, { status });
}

export function fail(
  status: number,
  code: string,
  message: string,
  details?: unknown,
  requestId = newRequestId()
) {
  return NextResponse.json(
    { data: null, meta: null, error: { code, message, details, requestId } },
    { status }
  );
}

export function handleApiError(err: unknown) {
  const requestId = newRequestId();

  if (err instanceof AuthError) {
    return fail(err.status, err.code, err.message, undefined, requestId);
  }

  if (err instanceof ZodError) {
    return fail(
      400,
      "VALIDATION_ERROR",
      "Please check the highlighted fields.",
      err.flatten().fieldErrors,
      requestId
    );
  }

  if (typeof err === "object" && err !== null && "code" in err) {
    const pgErr = err as { code?: string; detail?: string; message?: string };
    if (pgErr.code === "23505") {
      return fail(
        409,
        "DUPLICATE_RECORD",
        pgErr.detail || "A record with the same unique code or SKU already exists.",
        undefined,
        requestId
      );
    }
    if (pgErr.code === "23503") {
      return fail(
        400,
        "INVALID_REFERENCE",
        "Referenced master record does not exist or is in use.",
        undefined,
        requestId
      );
    }
    if (pgErr.code === "22P02") {
      return fail(400, "INVALID_INPUT", "Invalid identifier or data format.", undefined, requestId);
    }
  }

  console.error(`[API ERROR ${requestId}]`, err);
  return fail(
    500,
    "INTERNAL_ERROR",
    err instanceof Error ? err.message : "An unexpected error occurred.",
    undefined,
    requestId
  );
}
