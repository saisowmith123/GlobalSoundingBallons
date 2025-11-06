// Normalization & validation utilities for WindBorne-like points.
//
// Contract (normalized):
//   NormalizedPoint = { id: string; lat: number; lon: number; t: number(ms); alt?: number }
//
// Rules:
//   - Lat ∈ [-90, 90], Lon ∈ [-180, 180]; else drop
//   - Timestamp t: accept ISO string | unix seconds | unix ms → normalize to ms; else drop
//   - ID is required (from id|balloon|buoy|name); else drop
//   - Deduplication: points within EPS (1e-5 deg) and ≤ TIME_EPS_S (60s) are considered duplicates

export type NormalizedPoint = {
  id: string;
  lat: number;
  lon: number;
  t: number;
  alt?: number;
};

export const EPS_DEG = 1e-5;
export const TIME_EPS_S = 60;

function toNum(x: unknown): number | null {
  if (typeof x === "number" && Number.isFinite(x)) return x;
  if (typeof x === "string" && x.trim() !== "") {
    const n = Number(x);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function normalizeTimestamp(x: unknown): number | null {
  if (typeof x === "number" && Number.isFinite(x)) {
    return x > 1e12 ? Math.trunc(x) : Math.trunc(x * 1000);
  }
  if (typeof x === "string" && x.trim() !== "") {
    const asNum = Number(x);
    if (Number.isFinite(asNum)) {
      return asNum > 1e12 ? Math.trunc(asNum) : Math.trunc(asNum * 1000);
    }
    const ms = Date.parse(x);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

function pickId(obj: Record<string, unknown>): string | null {
  const cands = ["id", "balloon", "buoy", "name"];
  for (const k of cands) {
    const v = obj[k];
    if (typeof v === "string" && v.trim() !== "") return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return null;
}

function pickLat(obj: Record<string, unknown>): number | null {
  const cands = ["lat", "latitude"];
  for (const k of cands) {
    const n = toNum(obj[k]);
    if (n != null) return n;
  }
  return null;
}

function pickLon(obj: Record<string, unknown>): number | null {
  const cands = ["lon", "lng", "longitude"];
  for (const k of cands) {
    const n = toNum(obj[k]);
    if (n != null) return n;
  }
  return null;
}

function pickAlt(obj: Record<string, unknown>): number | undefined {
  const cands = ["alt", "altitude"];
  for (const k of cands) {
    const n = toNum(obj[k]);
    if (n != null) return n;
  }
  return undefined;
}

function pickTime(obj: Record<string, unknown>): number | null {
  const cands = ["t", "time", "timestamp"];
  for (const k of cands) {
    const ms = normalizeTimestamp(obj[k]);
    if (ms != null) return ms;
  }
  return null;
}

function pointFromArrayRow(row: unknown[]): NormalizedPoint | null {
  const lat = toNum(row[0]);
  const lon = toNum(row[1]);
  if (lat == null || lon == null) return null;

  // Attempt to find a plausible time in position 2 or 3
  let t: number | null = null;
  if (row.length >= 3) t = normalizeTimestamp(row[2]);
  if (t == null && row.length >= 4) t = normalizeTimestamp(row[3]);
  if (t == null) return null;

  return null;
}
function fromArrayRow(row: unknown[]): NormalizedPoint | null {
  // Try to pick lat/lon from first two numeric fields
  const nums = row.filter((x) => typeof x === "number") as number[];
  if (nums.length < 2) return null;
  const lat = nums[0],
    lon = nums[1];
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

  // try to find a plausible timestamp in remaining numbers
  let t: number | null = null;
  for (let i = 2; i < row.length; i++) {
    t = normalizeTimestamp((row as any)[i]);
    if (t != null) break;
  }
  // If no timestamp present, we can't build a cross-hour track; skip
  if (t == null) return null;

  // try to find an id in remaining string/number values
  let id: string | null = null;
  for (let i = 2; i < row.length; i++) {
    const v = (row as any)[i];
    if (typeof v === "string" && v.trim()) {
      id = v.trim();
      break;
    }
    if (
      typeof v === "number" &&
      Number.isFinite(v) &&
      v !== lat &&
      v !== lon &&
      v !== t
    ) {
      // numeric id fallback
      id = String(v);
      break;
    }
  }
  if (!id) return null; // require id so tracks stitch across hours

  // optional altitude: any remaining finite number that isn't t
  let alt: number | undefined;
  for (let i = 2; i < row.length; i++) {
    const v = (row as any)[i];
    if (
      typeof v === "number" &&
      Number.isFinite(v) &&
      v !== lat &&
      v !== lon &&
      v !== t
    ) {
      alt = v;
      break;
    }
  }
  return { id, lat, lon, t, alt };
}

// Clean a single raw record (object or array). Returns null if invalid.
export function cleanOne(raw: unknown): NormalizedPoint | null {
  if (raw == null) return null;

  if (Array.isArray(raw)) {
    return fromArrayRow(raw);
  }

  if (typeof raw === "object") {
    const obj = raw as Record<string, unknown>;

    const id = pickId(obj);
    const lat = pickLat(obj);
    const lon = pickLon(obj);
    const t = pickTime(obj);
    const alt = pickAlt(obj);

    if (id == null || lat == null || lon == null || t == null) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;

    return { id, lat, lon, t, alt };
  }

  return null;
}

// Accept an "hour blob" which may be an array or an object with points/data.
// Returns an array of normalized points (invalid entries skipped).
export function cleanHourBlob(hourBlob: unknown): NormalizedPoint[] {
  const acc: NormalizedPoint[] = [];

  const tryArray = (arr: unknown[]) => {
    for (const r of arr) {
      const p = cleanOne(r);
      if (p) acc.push(p);
    }
  };

  if (Array.isArray(hourBlob)) {
    tryArray(hourBlob);
    return acc;
  }

  if (hourBlob && typeof hourBlob === "object") {
    const obj = hourBlob as Record<string, unknown>;
    const containerKeys = [
      "points",
      "data",
      "items",
      "positions",
      "samples",
      "rows",
    ];
    let foundAny = false;
    for (const k of containerKeys) {
      const v = obj[k];
      if (Array.isArray(v)) {
        tryArray(v);
        foundAny = true;
      }
    }
    if (!foundAny) {
      for (const v of Object.values(obj)) {
        if (Array.isArray(v)) {
          tryArray(v);
          foundAny = true;
        }
      }
    }
    return acc;
  }

  return acc;
}

// Deduplicate within each id by spatial & temporal epsilon.
// Assumes points are roughly within the same hour bucket; still sorts by time first.
export function dedupePoints(points: NormalizedPoint[]): NormalizedPoint[] {
  const byId = new Map<string, NormalizedPoint[]>();
  for (const p of points) {
    if (!byId.has(p.id)) byId.set(p.id, []);
    byId.get(p.id)!.push(p);
  }

  const kept: NormalizedPoint[] = [];
  byId.forEach((arr) => {
    arr.sort((a, b) => a.t - b.t);
    let last: NormalizedPoint | null = null;
    for (const p of arr) {
      if (!last) {
        kept.push(p);
        last = p;
        continue;
      }
      const closeInTime = Math.abs(p.t - last.t) <= TIME_EPS_S * 1000;
      const closeInSpace =
        Math.abs(p.lat - last.lat) <= EPS_DEG &&
        Math.abs(p.lon - last.lon) <= EPS_DEG;

      if (closeInTime && closeInSpace) {
        // duplicate → skip
        continue;
      }
      kept.push(p);
      last = p;
    }
  });
  return kept;
}
