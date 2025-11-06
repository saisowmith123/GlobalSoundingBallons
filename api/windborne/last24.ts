// /api/windborne/last24.ts
// Node serverless function (req/res). Aggregates 00..23 on the server,
// handles array-of-arrays payloads, synthesizes per-hour timestamps,
// stitches tracks when no id exists, and returns JSON with caching.

import {
  cleanHourBlob,
  dedupePoints,
  type NormalizedPoint,
} from "../_shared/clean.ts";
import { stitchTracks, type BarePoint } from "../_shared/stitchTracks.ts";
import { mergePointsToTracks, type Track } from "../_shared/mergeTracks.ts";

const UPSTREAM = "https://a.windbornesystems.com/treasure";
const FETCH_TIMEOUT_MS = 10000;

async function fetchWithTimeout(url: string, ms: number) {
  const ac = new AbortController();
  const id = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, { signal: ac.signal, cache: "no-store" });
  } finally {
    clearTimeout(id);
  }
}

async function fetchHour(h: number): Promise<unknown | null> {
  const hh = String(h).padStart(2, "0");
  const url = `${UPSTREAM}/${hh}.json`;
  try {
    const res = await fetchWithTimeout(url, FETCH_TIMEOUT_MS);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export default async function handler(req: any, res: any) {
  try {
    // CORS (harmless same-origin; useful if you test this route directly)
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") return res.status(204).end();
    if (req.method !== "GET")
      return res.status(405).json({ error: "method_not_allowed" });

    const now = Date.now(); // anchor clock for all 24 hours
    const hours = Array.from({ length: 24 }, (_, i) => i);
    const results = await Promise.allSettled(hours.map(fetchHour));

    let okHours = 0;
    let failedHours = 0;
    let rawRows = 0;

    // Two streams: object-shaped (can have real ids) and array-shaped (no ids)
    const objPointsRaw: NormalizedPoint[] = [];
    const arrayRows: BarePoint[] = [];

    for (let h = 0; h < results.length; h++) {
      const r = results[h];
      const tsHour = now - h * 3600_000; // 00→now, 01→now-1h, ...

      if (r.status !== "fulfilled" || r.value == null) {
        failedHours++;
        continue;
      }

      const blob = r.value;

      // Case A: array-of-arrays like [[lat, lon, alt?], ...]
      if (
        Array.isArray(blob) &&
        blob.length &&
        Array.isArray((blob as any[])[0])
      ) {
        const arr = blob as unknown[][];
        rawRows += arr.length;

        for (let i = 0; i < arr.length; i++) {
          const row = arr[i];
          const lat = Number(row[0]);
          const lon = Number(row[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;

          const altVal = typeof row[2] === "number" ? row[2] : undefined;

          arrayRows.push({
            id: `h${String(h).padStart(2, "0")}-i${i}`, // temporary per-row id
            lat,
            lon,
            t: tsHour, // synthesized timestamp for the hour file
            alt: altVal,
          });
        }
        okHours++;
        continue;
      }

      // Case B: object-shaped payloads → parse via cleaner
      const cleaned = cleanHourBlob(blob);
      rawRows += Array.isArray(blob) ? (blob as any[]).length : cleaned.length;

      // If cleaner produced points that lack t, assign the hour timestamp
      for (const p of cleaned) {
        if (p.t == null || !Number.isFinite(p.t)) {
          p.t = tsHour;
        }
      }

      objPointsRaw.push(...cleaned);
      okHours++;
    }

    // 1) Deduplicate object-shaped points by their real ids (if any)
    const objKept: NormalizedPoint[] = dedupePoints(objPointsRaw);

    // 2) Stitch array-shaped rows across consecutive hours into synthetic tracks
    const stitched = stitchTracks(arrayRows, {
      maxLinkKm: 150,
      maxSpeedMs: 60,
    }); // tweakable

    // Convert stitched tracks back to NormalizedPoint[] with synthetic ids
    const stitchedPoints: NormalizedPoint[] = [];
    for (const trk of stitched) {
      for (const p of trk.pts) {
        stitchedPoints.push({
          id: trk.id,
          lat: p.lat,
          lon: p.lon,
          t: p.t,
          alt: p.alt,
        });
      }
    }

    // 3) Merge both sources and build final tracks
    const allPoints: NormalizedPoint[] = objKept.concat(stitchedPoints);
    const { tracks } = mergePointsToTracks(allPoints);

    const payload: {
      points: NormalizedPoint[];
      tracks: Track[];
      summary: {
        okHours: number;
        failedHours: number;
        rawRows: number;
        keptRows: number;
        balloons: number; // = tracks.length
      };
    } = {
      points: allPoints,
      tracks,
      summary: {
        okHours,
        failedHours,
        rawRows,
        keptRows: allPoints.length,
        balloons: tracks.length,
      },
    };

    // Cache at the edge; client can re-use
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=600, stale-while-revalidate=60"
    );
    return res.status(200).send(JSON.stringify(payload));
  } catch (e: any) {
    console.error("[last24] fatal:", e);
    return res
      .status(500)
      .json({ error: "server_error", message: e?.message ?? String(e) });
  }
}
