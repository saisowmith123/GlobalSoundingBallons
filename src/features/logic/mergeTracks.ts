// Groups normalized points into time-ordered tracks by balloon id.
// Optionally re-dedupes adjacent points within spatial/temporal epsilons.

import type { NormalizedPoint } from "../../lib/parsing/clean";
import { EPS_DEG, TIME_EPS_S } from "../../lib/parsing/clean";

export type Track = {
  id: string;
  pts: NormalizedPoint[];
};

export type MergeOptions = {
  minPoints?: number;
  rededupe?: boolean;
  epsDeg?: number;
  timeEpsMs?: number;
};

export type MergeResult = {
  tracks: Track[];
  summary: {
    balloons: number;
    points: number;
    droppedEmpty: number;
  };
};

function rededupeSorted(
  points: NormalizedPoint[],
  epsDeg: number,
  timeEpsMs: number
) {
  if (points.length <= 1) return points;
  const kept: NormalizedPoint[] = [];
  let last: NormalizedPoint | undefined;

  for (const p of points) {
    if (!last) {
      kept.push(p);
      last = p;
      continue;
    }
    const closeInTime = Math.abs(p.t - last.t) <= timeEpsMs;
    const closeInSpace =
      Math.abs(p.lat - last.lat) <= epsDeg &&
      Math.abs(p.lon - last.lon) <= epsDeg;

    if (closeInTime && closeInSpace) {
      continue;
    }
    kept.push(p);
    last = p;
  }
  return kept;
}

/**
 * Merge a flat array of NormalizedPoint into per-id tracks.
 * - Groups by `id`
 * - Sorts each group's points by `t` ascending
 * - Filters out tracks with fewer than `minPoints`
 */
export function mergePointsToTracks(
  points: NormalizedPoint[],
  opts: MergeOptions = {}
): MergeResult {
  const {
    minPoints = 1,
    rededupe = false,
    epsDeg = EPS_DEG,
    timeEpsMs = TIME_EPS_S * 1000,
  } = opts;

  const byId = new Map<string, NormalizedPoint[]>();
  for (const p of points) {
    const arr = byId.get(p.id);
    if (arr) arr.push(p);
    else byId.set(p.id, [p]);
  }

  const tracks: Track[] = [];
  let droppedEmpty = 0;

  byId.forEach((arr, id) => {
    arr.sort((a, b) => a.t - b.t);
    const pts = rededupe ? rededupeSorted(arr, epsDeg, timeEpsMs) : arr;
    if (pts.length >= minPoints) tracks.push({ id, pts });
    else droppedEmpty++;
  });

  tracks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const pointsKept = tracks.reduce((sum, t) => sum + t.pts.length, 0);
  return {
    tracks,
    summary: {
      balloons: tracks.length,
      points: pointsKept,
      droppedEmpty,
    },
  };
}
