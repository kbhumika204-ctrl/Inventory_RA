import crypto from "node:crypto";

export function signSyncPayload(rawBody: string, timestamp: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

export function verifySyncSignature(
  rawBody: string,
  timestamp: string | null,
  signature: string | null,
  secret: string,
  maxSkewSeconds = 300
): { valid: boolean; reason?: string } {
  if (!timestamp || !signature) {
    return { valid: false, reason: "Missing sync signature or timestamp headers." };
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) {
    return { valid: false, reason: "Invalid timestamp header." };
  }
  const skew = Math.abs(Math.floor(Date.now() / 1000) - ts);
  if (skew > maxSkewSeconds) {
    return { valid: false, reason: "Sync request timestamp expired (replay protection)." };
  }

  const expected = signSyncPayload(rawBody, timestamp, secret);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(signature, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: "Invalid HMAC signature." };
  }
  return { valid: true };
}

export function computeBatchChecksum(rawBody: string): string {
  return crypto.createHash("sha256").update(rawBody).digest("hex");
}
