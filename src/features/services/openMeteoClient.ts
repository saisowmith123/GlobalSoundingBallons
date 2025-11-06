import { binKey, ymdUTC, binCoord } from "../logic/binning";
import { uvToSpeedDir } from "../../lib/geo/vector";

export type WindSample = {
  u: number;
  v: number;
  speed: number; // m/s
  dirFrom: number; // deg FROM
  src: "ERA5";
  tsHour: number; // ms UTC hour
  latBin: number;
  lonBin: number;
};

type CacheVal = WindSample | undefined;
const cache = new Map<string, CacheVal>();
const inFlight = new Map<string, Promise<CacheVal>>();

/** ── Rate limiting ───────────────────────────────────────────── */
const MAX_REQUESTS_PER_HOUR = 250; // ← tune this under the public API limit
const RATE_WINDOW_MS = 60 * 60 * 1000;

let windowStart = Date.now();
let used = 0;

function resetIfNeeded(now = Date.now()) {
  if (now - windowStart >= RATE_WINDOW_MS) {
    windowStart = now;
    used = 0;
  }
}
function takeBudget(n = 1): boolean {
  resetIfNeeded();
  if (used + n > MAX_REQUESTS_PER_HOUR) return false;
  used += n;
  return true;
}

/** ── Concurrency limiter (simple semaphore) ─────────────────── */
const MAX_CONCURRENCY = 6;
let active = 0;
const q: Array<() => void> = [];

async function withSemaphore<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENCY) {
    await new Promise<void>((res) => q.push(res));
  }
  active++;
  try {
    return await fn();
  } finally {
    active--;
    const next = q.shift();
    if (next) next();
  }
}

/** ── Helpers ────────────────────────────────────────────────── */
function era5Url(bLat: number, bLon: number, tsHourMs: number): string {
  const day = ymdUTC(tsHourMs);
  const u = new URL("https://archive-api.open-meteo.com/v1/era5");
  u.searchParams.set("latitude", bLat.toFixed(3));
  u.searchParams.set("longitude", bLon.toFixed(3));
  u.searchParams.set("hourly", "wind_u_component_100m,wind_v_component_100m");
  u.searchParams.set("start_date", day);
  u.searchParams.set("end_date", day);
  u.searchParams.set("timezone", "UTC");
  return u.toString();
}

function findHourIndex(times: string[], tsHourMs: number): number {
  const hh = new Date(tsHourMs).toISOString().slice(0, 13) + ":00";
  return times.findIndex((t) => t === hh);
}

/** ── Main API ───────────────────────────────────────────────── */
export async function getWindERA5(
  lat: number,
  lon: number,
  tsHourMs: number
): Promise<CacheVal> {
  const bLat = binCoord(lat);
  const bLon = binCoord(lon);
  const key = binKey(bLat, bLon, tsHourMs);

  // cache hit
  if (cache.has(key)) return cache.get(key)!;

  // coalesce in-flight
  const existing = inFlight.get(key);
  if (existing) return existing;

  // budget check (before we enqueue)
  if (!takeBudget(1)) {
    // out of budget: degrade gracefully
    cache.set(key, undefined);
    return undefined;
  }

  const p = withSemaphore(async (): Promise<CacheVal> => {
    try {
      const url = era5Url(bLat, bLon, tsHourMs);
      const r = await fetch(url);

      // If rate-limited by server, stop all further calls until the next window
      if (r.status === 429) {
        // burn the remaining budget for this window
        used = MAX_REQUESTS_PER_HOUR;
        cache.set(key, undefined);
        return undefined;
      }
      if (!r.ok) {
        cache.set(key, undefined);
        return undefined;
      }

      const data = await r.json();
      // Some Open-Meteo errors come as 200 with {error:true}
      if (data?.error) {
        if (
          String(data?.reason || "")
            .toLowerCase()
            .includes("limit")
        ) {
          used = MAX_REQUESTS_PER_HOUR;
        }
        cache.set(key, undefined);
        return undefined;
      }

      const times: string[] = data?.hourly?.time ?? [];
      const uArr: number[] = data?.hourly?.wind_u_component_100m ?? [];
      const vArr: number[] = data?.hourly?.wind_v_component_100m ?? [];
      const idx = findHourIndex(times, tsHourMs);
      if (idx < 0 || idx >= uArr.length || idx >= vArr.length) {
        cache.set(key, undefined);
        return undefined;
      }

      const u = Number(uArr[idx]);
      const v = Number(vArr[idx]);
      if (!Number.isFinite(u) || !Number.isFinite(v)) {
        cache.set(key, undefined);
        return undefined;
      }

      const { speed, dirFrom } = uvToSpeedDir(u, v);
      const sample: WindSample = {
        u,
        v,
        speed,
        dirFrom,
        src: "ERA5",
        tsHour: tsHourMs,
        latBin: bLat,
        lonBin: bLon,
      };
      cache.set(key, sample);
      return sample;
    } catch {
      cache.set(key, undefined);
      return undefined;
    } finally {
      inFlight.delete(key);
    }
  });

  inFlight.set(key, p);
  return p;
}
