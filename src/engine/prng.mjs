/**
 * Deterministic PRNG (mulberry32) & UTC Date Utilities for Signal Relay Daily.
 */

export const EPOCH_DATE_STR = '2026-11-01';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDateStr(dateStr) {
  if (typeof dateStr !== 'string') return false;
  const m = DATE_RE.exec(dateStr);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function parseUtcDate(dateStr) {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`Invalid UTC date string "${dateStr}" (expected YYYY-MM-DD)`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatUtcDate(dateObj = new Date()) {
  const y = dateObj.getUTCFullYear();
  const m = String(dateObj.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addUtcDays(dateStr, deltaDays) {
  const dt = parseUtcDate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatUtcDate(dt);
}

export function diffUtcDays(dateStrA, dateStrB) {
  const a = parseUtcDate(dateStrA).getTime();
  const b = parseUtcDate(dateStrB).getTime();
  return Math.round((a - b) / 86400000);
}

export function puzzleNumberFromDate(dateStr) {
  const diff = diffUtcDays(dateStr, EPOCH_DATE_STR) + 1;
  return diff >= 1 ? diff : Math.abs(diff) + 10000;
}

export function isWeekendUtc(dateStr) {
  const dow = parseUtcDate(dateStr).getUTCDay();
  return dow === 0 || dow === 6;
}

export function hashSeedString(input) {
  let h = 0x811c9dc5;
  const str = `signal-relay-v1::${input}`;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function nextRandom() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randInt(rng, min, maxInclusive) {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

export function shuffleInPlace(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}
