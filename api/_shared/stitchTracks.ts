// api/_shared/stitchTracks.ts
// Greedy stitcher: links points across consecutive hours into tracks by nearest neighbor,
// bounded by max distance and max speed.

export type BarePoint = {
  // NOTE: id here is just a per-row temporary id; stitching creates real track ids.
  id: string; // temporary unique per row (e.g., hHH-iXXXX)
  lat: number;
  lon: number;
  t: number; // ms
  alt?: number;
};

export type TrackOut = { id: string; pts: BarePoint[] };

// Earth radius (meters)
const R = 6371e3;

function toRad(d: number) {
  return (d * Math.PI) / 180;
}

function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const φ1 = toRad(lat1),
    φ2 = toRad(lat2);
  const dφ = toRad(lat2 - lat1);
  const dλ = toRad(lon2 - lon1);
  const s =
    Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export type StitchOpts = {
  maxLinkKm?: number; // max great-circle distance between consecutive-hours points
  maxSpeedMs?: number; // cap on inferred speed between points
};

export function stitchTracks(
  points: BarePoint[],
  opts: StitchOpts = {}
): TrackOut[] {
  const { maxLinkKm = 150, maxSpeedMs = 60 } = opts;

  if (points.length === 0) return [];

  // Group by hour bucket (ms)
  const byHour = new Map<number, BarePoint[]>();
  for (const p of points) {
    const h = Math.floor(p.t / 3600000) * 3600000;
    const arr = byHour.get(h);
    if (arr) arr.push(p);
    else byHour.set(h, [p]);
  }

  // Sort hours ascending
  const hours = Array.from(byHour.keys()).sort((a, b) => a - b);
  for (const h of hours) byHour.get(h)!.sort((a, b) => a.t - b.t);

  // For each hour, greedily match to the next hour
  const nextOf = new Map<string, string>(); // p.id -> q.id
  const prevOf = new Map<string, string>(); // q.id -> p.id

  for (let i = 0; i < hours.length - 1; i++) {
    const h = hours[i];
    const hNext = hours[i + 1];
    const A = byHour.get(h)!;
    const B = byHour.get(hNext)!;

    // Track which B's are already used
    const usedB = new Set<string>();

    for (const p of A) {
      let best: { id: string; dist: number } | null = null;

      for (const q of B) {
        if (usedB.has(q.id)) continue;
        const dist = haversineMeters(p.lat, p.lon, q.lat, q.lon);
        const dtSec = Math.max(1, (q.t - p.t) / 1000);
        const spd = dist / dtSec;

        if (dist <= maxLinkKm * 1000 && spd <= maxSpeedMs) {
          if (!best || dist < best.dist) best = { id: q.id, dist };
        }
      }

      if (best) {
        nextOf.set(p.id, best.id);
        prevOf.set(best.id, p.id);
        usedB.add(best.id);
      }
    }
  }

  // Build chains: start at heads (nodes with no prev)
  const idToPoint = new Map(points.map((p) => [p.id, p]));
  const visited = new Set<string>();
  const tracks: TrackOut[] = [];
  let seq = 0;

  for (const p of points) {
    if (visited.has(p.id)) continue;
    if (prevOf.has(p.id)) continue; // not a head; has a predecessor

    // Walk forward
    const chain: BarePoint[] = [];
    let curId: string | undefined = p.id;
    while (curId && !visited.has(curId)) {
      visited.add(curId);
      const cur = idToPoint.get(curId)!;
      chain.push(cur);
      curId = nextOf.get(curId);
    }

    if (chain.length >= 1) {
      chain.sort((a, b) => a.t - b.t);
      tracks.push({ id: `trk-${++seq}`, pts: chain });
    }
  }

  return tracks;
}
