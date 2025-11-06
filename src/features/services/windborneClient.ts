import type { NormalizedPoint } from "../../lib/parsing/clean";
import type { Track } from "../logic/mergeTracks";

const BASE = "/api/windborne"; // works in dev and on Vercel

export async function fetchLast24CleanPoints(): Promise<{
  points: NormalizedPoint[];
  summary: {
    okHours: number;
    failedHours: number;
    rawRows: number;
    keptRows: number;
    balloons: number;
  };
  tracks?: Track[];
}> {
  const res = await fetch(`${BASE}/last24`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`last24 fetch failed: ${res.status} ${text}`);
  }
  const data = await res.json();
  return {
    points: Array.isArray(data.points) ? data.points : [],
    summary: data.summary ?? {
      okHours: 0,
      failedHours: 24,
      rawRows: 0,
      keptRows: 0,
      balloons: 0,
    },
    tracks: Array.isArray(data.tracks) ? data.tracks : undefined,
  };
}
