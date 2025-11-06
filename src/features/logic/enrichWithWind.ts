// Join wind samples to track points; compute drift & misalignment.

import type { NormalizedPoint } from "../../lib/parsing/clean";
import type { Track } from "./mergeTracks";
import { floorToHour } from "./binning";
import { getWindERA5, type WindSample } from "../services/openMeteoClient";
import {
  driftFromConsecutive,
  angleError,
  speedError,
} from "../../lib/geo/vector";

export type Drift = { speed: number; bearing: number }; // m/s, deg TO
export type Misalignment = { angleDeg: number; speedError: number };
export type EnrichedPoint = NormalizedPoint & {
  wind?: WindSample;
  drift?: Drift;
  mis?: Misalignment;
};

export type EnrichedTrack = { id: string; pts: EnrichedPoint[] };

export async function enrichWithWind(
  tracks: Track[]
): Promise<EnrichedTrack[]> {
  const out: EnrichedTrack[] = [];

  for (const t of tracks) {
    const pts: EnrichedPoint[] = [];
    let prev: NormalizedPoint | null = null;

    for (const p of t.pts) {
      const ep: EnrichedPoint = { ...p };

      const tsHour = floorToHour(p.t);
      const wind = await getWindERA5(p.lat, p.lon, tsHour);
      if (wind) ep.wind = wind;

      if (prev) {
        const drift = driftFromConsecutive(prev, p);
        ep.drift = drift;

        if (wind) {
          // wind.dirFrom = where wind COMES FROM; drift.bearing = where balloon GOES TO
          const mis = {
            angleDeg: angleError(drift.bearing, (wind.dirFrom + 180) % 360), // convert to "TO" for comparison
            speedError: speedError(drift.speed, wind.speed),
          };
          ep.mis = mis;
        }
      }

      pts.push(ep);
      prev = p;
    }

    out.push({ id: t.id, pts });
  }

  return out;
}
