import type { PoolClient } from "pg";

export type SkuSegmentKey = "year" | "category" | "gender" | "color" | "size" | "series";
export type SeriesStyle = "NUMERIC" | "ALPHANUMERIC";
export type SeriesScope = "GLOBAL" | "BY_COMBINATION" | "BY_YEAR";

export interface SkuSegmentConfig {
  key: SkuSegmentKey;
  label: string;
  length: number;
  padChar: string;
  required: boolean;
}

export interface SkuConfigRecord {
  id: string;
  name: string;
  description: string | null;
  segments: SkuSegmentConfig[];
  separator: string;
  series_style: SeriesStyle;
  series_scope: SeriesScope;
  series_length: number;
  is_confirmed: boolean;
  is_active: boolean;
  version: number;
}

export interface SkuCodeInputs {
  year: string;
  category?: string | null;
  gender?: string | null;
  color?: string | null;
  size?: string | null;
}

/**
 * Formats a positive integer sequence value into a fixed-length series token.
 * - NUMERIC: 1 -> "00001" (length 5)
 * - ALPHANUMERIC: 1 -> "A0001", 9999 -> "A9999", 10000 -> "B0001" (1 letter + N-1 digits)
 */
export function formatSeriesValue(
  value: number,
  length: number,
  style: SeriesStyle
): string {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error("SKU series value must be a positive integer.");
  }

  if (style === "NUMERIC") {
    const str = String(value);
    if (str.length > length) {
      throw new Error(`SKU numeric series overflow: ${str} exceeds length ${length}.`);
    }
    return str.padStart(length, "0");
  }

  // ALPHANUMERIC: 1 uppercase letter prefix + (length - 1) digits
  const digitLen = Math.max(1, length - 1);
  const perLetterMax = Math.pow(10, digitLen) - 1;
  const zeroBased = value - 1;
  const letterIndex = Math.floor(zeroBased / perLetterMax);
  const numPart = (zeroBased % perLetterMax) + 1;

  if (letterIndex >= 26) {
    throw new Error(`SKU alphanumeric series exhausted for length ${length}.`);
  }

  const letter = String.fromCharCode(65 + letterIndex);
  return `${letter}${String(numPart).padStart(digitLen, "0")}`;
}

export function normalizeSegmentValue(
  raw: string | null | undefined,
  segment: SkuSegmentConfig
): string {
  const cleaned = (raw ?? "").trim().toUpperCase();
  const pad = segment.padChar || "0";
  if (!cleaned) {
    // Gracefully pad blank gender/color/size (e.g. "00") instead of crashing with a 500 error.
    // Only fail if year or category is completely missing.
    if (segment.key === "year" || segment.key === "category") {
      throw new Error(`SKU segment "${segment.label}" (${segment.key}) is required.`);
    }
    return pad.repeat(segment.length);
  }
  if (cleaned.length > segment.length) {
    return cleaned.slice(-segment.length);
  }
  return cleaned.padStart(segment.length, pad);
}

export function buildSkuScopeKey(config: SkuConfigRecord, input: SkuCodeInputs): string {
  if (config.series_scope === "BY_YEAR") {
    return `YEAR:${(input.year || "").trim()}`;
  }
  if (config.series_scope === "BY_COMBINATION") {
    const parts = config.segments
      .filter((s): s is SkuSegmentConfig & { key: keyof SkuCodeInputs } => s.key !== "series")
      .map((s) => `${s.key}=${normalizeSegmentValue(input[s.key], s)}`);
    return `COMBO:${parts.join("|")}`;
  }
  return "GLOBAL";
}

export function assembleSku(
  config: SkuConfigRecord,
  input: SkuCodeInputs,
  seriesToken: string
): string {
  const tokens: string[] = [];
  for (const segment of config.segments) {
    if (segment.key === "series") {
      tokens.push(seriesToken);
    } else {
      tokens.push(normalizeSegmentValue(input[segment.key], segment));
    }
  }
  return tokens.join(config.separator);
}

export function previewSku(
  config: SkuConfigRecord,
  input: SkuCodeInputs,
  nextValue = 1
): { preview: string; scopeKey: string; seriesToken: string } {
  const seriesToken = formatSeriesValue(nextValue, config.series_length, config.series_style);
  const preview = assembleSku(config, input, seriesToken);
  const scopeKey = buildSkuScopeKey(config, input);
  return { preview, scopeKey, seriesToken };
}

export async function getActiveSkuConfig(client: PoolClient): Promise<SkuConfigRecord> {
  const res = await client.query<SkuConfigRecord>(
    `SELECT id, name, description, segments, separator, series_style, series_scope,
            series_length, is_confirmed, is_active, version
     FROM sku_configs
     WHERE is_active = TRUE
     LIMIT 1`
  );
  if (res.rowCount === 0) {
    throw new Error("No active SKU configuration found. Configure it in SKU Settings first.");
  }
  return res.rows[0];
}

/**
 * Atomically allocates the next SKU using PostgreSQL row-level upsert on sku_counters.
 * Safe under high concurrency — two simultaneous inserts can never receive the same series value.
 */
export async function allocateNextSku(
  client: PoolClient,
  config: SkuConfigRecord,
  input: SkuCodeInputs
): Promise<{ sku: string; scopeKey: string; sequenceValue: number }> {
  const scopeKey = buildSkuScopeKey(config, input);

  const counterRes = await client.query<{ last_value: string }>(
    `INSERT INTO sku_counters (scope_key, last_value, updated_at)
     VALUES ($1, 1, now())
     ON CONFLICT (scope_key)
     DO UPDATE SET last_value = sku_counters.last_value + 1, updated_at = now()
     RETURNING last_value`,
    [scopeKey]
  );

  const sequenceValue = Number(counterRes.rows[0].last_value);
  const seriesToken = formatSeriesValue(sequenceValue, config.series_length, config.series_style);
  const sku = assembleSku(config, input, seriesToken);

  return { sku, scopeKey, sequenceValue };
}
