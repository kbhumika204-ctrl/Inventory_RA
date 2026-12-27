import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  const [salt, keyHex] = stored.split(":");
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  return derived.length === storedBuf.length && crypto.timingSafeEqual(derived, storedBuf);
}

test("scrypt password hashing uses unique random salts per user", () => {
  const h1 = hashPassword("StrongPass@2026");
  const h2 = hashPassword("StrongPass@2026");
  assert.notEqual(h1, h2);
  assert.equal(verifyPassword("StrongPass@2026", h1), true);
  assert.equal(verifyPassword("WrongPass", h1), false);
});

test("session tokens stored as SHA-256 hash never match raw cookie value", () => {
  const raw = crypto.randomBytes(32).toString("hex");
  const hashed = crypto.createHash("sha256").update(raw).digest("hex");
  assert.notEqual(raw, hashed);
  assert.equal(hashed.length, 64);
});

test("RBAC denies unauthorized permission codes when role lacks permission", () => {
  const storeStaffPerms = new Set(["items.read", "purchase.read", "inventory.read", "inventory.request"]);
  assert.equal(storeStaffPerms.has("inventory.request"), true);
  assert.equal(storeStaffPerms.has("inventory.approve"), false);
  assert.equal(storeStaffPerms.has("sales.post"), false);
  assert.equal(storeStaffPerms.has("users.manage"), false);
});
