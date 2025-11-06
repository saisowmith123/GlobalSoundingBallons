import React, { useEffect, useMemo, useRef } from "react";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { PathLayer, ScatterplotLayer } from "@deck.gl/layers";
import type { Color } from "@deck.gl/core";
import { useMap } from "./MapView"; // from your MapViewAndTracksLayer
// Types match your app
export type Mis = { angleDeg: number; speedError: number };
export type Pt = {
  lat: number;
  lon: number;
  t: number;
  alt?: number;
  mis?: Mis;
};
export type Track = { id: string; pts: Pt[] };

type Props = {
  tracks: Track[];
  selectedTrackId?: string | null;
  onTrackClick?: (id: string) => void;
  colorBy?: "mis" | "constant";
  constantColor?: Color; // [r,g,b, a]
  lineWidth?: number; // screen pixels
  showPoints?: boolean; // draw vertex dots in 3D as well
};

/** simple misalignment→color scale (0..180) */
function misToColor(a?: number): Color {
  if (a == null || !isFinite(a)) return [68, 99, 255, 200]; // fallback blue
  // green→yellow→orange→red
  if (a <= 0) return [45, 201, 55, 220];
  if (a <= 30) return [153, 193, 64, 220];
  if (a <= 60) return [231, 180, 22, 220];
  if (a <= 90) return [227, 134, 39, 220];
  if (a <= 120) return [204, 50, 50, 220];
  return [139, 0, 0, 220];
}

export default function DeckOverlay({
  tracks,
  selectedTrackId = null,
  onTrackClick,
  colorBy = "mis",
  constantColor = [68, 99, 255, 220],
  lineWidth = 2.0,
  showPoints = true,
}: Props) {
  const map = useMap();
  const overlayRef = useRef<MapboxOverlay | null>(null);

  // Build deck.gl data once per change
  const { pathData, pointData } = useMemo(() => {
    const paths: Array<{
      id: string;
      // deck.gl PathLayer expects [lon, lat, z] in meters for z
      path: [number, number, number][];
      avgMis: number | null;
    }> = [];
    const pts: Array<{
      id: string;
      position: [number, number, number];
      mis?: number | null;
    }> = [];

    for (const trk of tracks) {
      if (!trk.pts || trk.pts.length === 0) continue;

      // avg misalignment for line color
      const misVals = trk.pts
        .map((p) => p.mis?.angleDeg)
        .filter((v): v is number => typeof v === "number" && isFinite(v));
      const avgMis = misVals.length
        ? misVals.reduce((s, v) => s + v, 0) / misVals.length
        : null;

      const coords: [number, number, number][] = trk.pts.map((p) => [
        p.lon,
        p.lat,
        (p.alt ?? 0) * 1000 /* km→m if your alt is km; set to 0 if unknown */,
      ]);

      paths.push({ id: trk.id, path: coords, avgMis });

      if (showPoints) {
        for (const p of trk.pts) {
          pts.push({
            id: trk.id,
            position: [p.lon, p.lat, (p.alt ?? 0) * 1000],
            mis: p.mis?.angleDeg ?? null,
          });
        }
      }
    }

    return { pathData: paths, pointData: pts };
  }, [tracks, showPoints]);

  useEffect(() => {
    if (!map || overlayRef.current) return;

    const overlay = new MapboxOverlay({
      interleaved: true,
    } as any);

    map.addControl(overlay as any);
    overlayRef.current = overlay;

    return () => {
      try {
        map.removeControl(overlay as any);
      } catch {}
      overlayRef.current = null;
    };
  }, [map]);

  // Update layers
  useEffect(() => {
    if (!overlayRef.current) return;

    const layers = [
      new PathLayer({
        id: "tracks-3d",
        data: pathData,
        getPath: (d: any) => d.path,
        widthUnits: "pixels",
        getWidth: lineWidth,
        parameters: { depthTest: true },
        getColor:
          colorBy === "mis"
            ? (d: any) => misToColor(d.avgMis)
            : (_: any) => constantColor,
        pickable: true,
      }),
      showPoints &&
        new ScatterplotLayer({
          id: "track-points-3d",
          data: pointData,
          getPosition: (d: any) => d.position,
          radiusUnits: "pixels",
          getRadius: 2,
          stroked: true,
          getFillColor:
            colorBy === "mis"
              ? (d: any) => misToColor(d.mis)
              : (_: any) => constantColor,
          getLineColor: [255, 255, 255, 220],
          lineWidthUnits: "pixels",
          getLineWidth: 0.6,
          parameters: { depthTest: true },
          pickable: true,
        }),
    ].filter(Boolean) as any[];

    overlayRef.current.setProps({
      layers,
      onClick: (info: any) => {
        const id = info?.object?.id as string | undefined;
        if (id && onTrackClick) onTrackClick(id);
      },
    });
  }, [
    pathData,
    pointData,
    colorBy,
    constantColor,
    lineWidth,
    showPoints,
    onTrackClick,
  ]);

  return null;
}
