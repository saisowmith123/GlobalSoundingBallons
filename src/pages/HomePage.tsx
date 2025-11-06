import { useEffect, useRef, useState } from "react";
import MapShell from "../components/MapShell";
import type { Track } from "../components/MapShell";
import { fetchLast24CleanPoints } from "../features/services/windborneClient";
import { mergePointsToTracks } from "../features/logic/mergeTracks";

export default function HomePage() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ran = useRef(false);

  async function load() {
    setLoading(true);
    setErr(null);
    try {
      const { points } = await fetchLast24CleanPoints();
      const { tracks } = mergePointsToTracks(points);
      setTracks(tracks as unknown as Track[]);
    } catch (e: any) {
      setErr(e?.message ?? String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    load();
  }, []);

  // Full-screen map or centered fallback
  if (!tracks.length) {
    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          display: "grid",
          placeItems: "center",
        }}
      >
        {loading ? "Loading…" : err ?? "No tracks yet"}
      </div>
    );
  }

  return (
    <MapShell tracks={tracks} loading={loading} error={err} onReload={load} />
  );
}
