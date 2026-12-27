import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

function sign(rawBody, ts, secret) {
  return crypto.createHmac("sha256", secret).update(`${ts}.${rawBody}`).digest("hex");
}

function verify(rawBody, ts, sig, secret, maxSkew = 300) {
  if (!ts || !sig) return false;
  const skew = Math.abs(Math.floor(Date.now() / 1000) - Number(ts));
  if (skew > maxSkew) return false;
  const expected = sign(rawBody, ts, secret);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(sig, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

test("valid HMAC-SHA256 sync signature passes verification", () => {
  const secret = "test-sync-secret-123456";
  const body = JSON.stringify({ batchId: "b1", entityType: "items", rows: [] });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = sign(body, ts, secret);
  assert.equal(verify(body, ts, sig, secret), true);
});

test("tampered payload or wrong secret fails verification", () => {
  const secret = "test-sync-secret-123456";
  const body = JSON.stringify({ batchId: "b1", entityType: "items", rows: [{ sku: "A1" }] });
  const tampered = JSON.stringify({ batchId: "b1", entityType: "items", rows: [{ sku: "A2" }] });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = sign(body, ts, secret);
  assert.equal(verify(tampered, ts, sig, secret), false);
  assert.equal(verify(body, ts, sig, "wrong-secret"), false);
});

test("replayed timestamp outside 5-minute window is rejected", () => {
  const secret = "test-sync-secret-123456";
  const body = JSON.stringify({ batchId: "b1" });
  const oldTs = String(Math.floor(Date.now() / 1000) - 600);
  const sig = sign(body, oldTs, secret);
  assert.equal(verify(body, oldTs, sig, secret), false);
});
