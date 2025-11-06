import type { EnrichedTrack, EnrichedPoint } from "./enrichWithWind";

export function summarizeBalloon(track: EnrichedTrack) {
  const withMis = track.pts.filter((p) => p.mis && p.drift);
  const n = withMis.length;

  const avgMis = n
    ? withMis.reduce((s, p) => s + p.mis!.angleDeg, 0) / n
    : null;

  const maxMis = n ? Math.max(...withMis.map((p) => p.mis!.angleDeg)) : null;

  const avgDrift = n
    ? withMis.reduce((s, p) => s + p.drift!.speed, 0) / n
    : null;

  const coveragePct = Math.round((n / Math.max(1, track.pts.length - 1)) * 100);

  return {
    id: track.id,
    nPts: track.pts.length,
    avgMisAngle: avgMis,
    maxMisAngle: maxMis,
    avgDriftSpeed: avgDrift,
    coveragePct, // % of (consecutive) points that had wind+drift
  };
}

export function leaderboard(tracks: EnrichedTrack[], k = 5, minPts = 3) {
  const rows = tracks
    .map(summarizeBalloon)
    .filter((r) => (r.nPts ?? 0) >= minPts && r.avgMisAngle != null) as Array<
    ReturnType<typeof summarizeBalloon> & { avgMisAngle: number }
  >;

  rows.sort((a, b) => b.avgMisAngle - a.avgMisAngle);
  return rows.slice(0, k);
}

export function overallAverageMisalignment(
  tracks: EnrichedTrack[]
): number | null {
  const all: number[] = [];
  for (const t of tracks) {
    for (const p of t.pts) {
      if (p.mis) all.push(p.mis.angleDeg);
    }
  }
  if (!all.length) return null;
  return all.reduce((s, v) => s + v, 0) / all.length;
}
