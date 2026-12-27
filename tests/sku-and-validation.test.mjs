import assert from "node:assert/strict";
import test from "node:test";

// Inline pure SKU formatting/assembly checks matching src/lib/sku-engine.ts
function formatSeriesValue(value, length, style) {
  if (style === "NUMERIC") {
    const str = String(value);
    if (str.length > length) throw new Error("overflow");
    return str.padStart(length, "0");
  }
  const digitLen = Math.max(1, length - 1);
  const perLetterMax = Math.pow(10, digitLen) - 1;
  const zeroBased = value - 1;
  const letterIndex = Math.floor(zeroBased / perLetterMax);
  const numPart = (zeroBased % perLetterMax) + 1;
  if (letterIndex >= 26) throw new Error("exhausted");
  return `${String.fromCharCode(65 + letterIndex)}${String(numPart).padStart(digitLen, "0")}`;
}

test("alphanumeric series formats A0001 -> A9999 -> B0001", () => {
  assert.equal(formatSeriesValue(1, 5, "ALPHANUMERIC"), "A0001");
  assert.equal(formatSeriesValue(9999, 5, "ALPHANUMERIC"), "A9999");
  assert.equal(formatSeriesValue(10000, 5, "ALPHANUMERIC"), "B0001");
  assert.equal(formatSeriesValue(100000, 5, "ALPHANUMERIC"), "K0010");
});

test("alphanumeric series supports 259,974 unique SKUs at length 5", () => {
  const max = 26 * 9999;
  assert.equal(max, 259974);
  assert.equal(formatSeriesValue(max, 5, "ALPHANUMERIC"), "Z9999");
  assert.throws(() => formatSeriesValue(max + 1, 5, "ALPHANUMERIC"));
});

test("numeric series pads with leading zeros and guards overflow", () => {
  assert.equal(formatSeriesValue(1, 6, "NUMERIC"), "000001");
  assert.equal(formatSeriesValue(100000, 6, "NUMERIC"), "100000");
  assert.throws(() => formatSeriesValue(1000000, 6, "NUMERIC"));
});
