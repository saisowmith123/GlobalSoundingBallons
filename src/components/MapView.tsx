import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useContext,
  createContext,
  type PropsWithChildren,
} from "react";
import maplibregl, {
  Map as MLMap,
  type LngLatBoundsLike,
  type MapLayerMouseEvent,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

/** ==== Types that match your data model ==== */

export type Mis = { angleDeg: number; speedError: number };
export type Pt = {
  lat: number;
  lon: number;
  t: number; // ms
  alt?: number;
  mis?: Mis; // optional, if enriched
};
export type Track = { id: string; pts: Pt[] };

// Accept either your Track or EnrichedTrack shape; they both have id + pts
type TracksLike = Array<Track>;

/** ==== Map Context so layers can access the map instance ==== */

const MapCtx = createContext<MLMap | null>(null);
export const useMap = () => useContext(MapCtx);

/** ==== MapView: sets up MapLibre, provides context, optional fit-to-bounds ==== */

type MapViewProps = PropsWithChildren<{
  initialCenter?: [number, number]; // [lon, lat]
  initialZoom?: number;
  styleUrl?: string;
  className?: string;
  onReady?: (map: MLMap) => void;
}>;

export function MapView({
  initialCenter = [0, 20],
  initialZoom = 1.8,
  styleUrl = "https://demotiles.maplibre.org/style.json", // public, no key
  className,
  onReady,
  children,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [map, setMap] = useState<MLMap | null>(null);

  useEffect(() => {
    if (!containerRef.current || map) return;
    const m = new maplibregl.Map({
      container: containerRef.current,
      style: styleUrl,
      center: initialCenter,
      zoom: initialZoom,
      hash: false,
      attributionControl: false,
    });

    m.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "top-right"
    );
    m.addControl(
      new maplibregl.ScaleControl({ unit: "metric" }),
      "bottom-left"
    );

    const onLoad = () => {
      setMap(m);
      onReady?.(m);
    };
    m.once("load", onLoad);

    return () => {
      m.off("load", onLoad);
      m.remove();
      setMap(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [styleUrl]);

  return (
    <MapCtx.Provider value={map}>
      <div style={{ position: "relative", width: "100%", height: "100%" }}>
        <div
          ref={containerRef}
          className={className}
          style={{ position: "absolute", inset: 0, outline: "none" }}
        />
        {map && children}
      </div>
    </MapCtx.Provider>
  );
}

/** ==== TracksLayer: draws lines and (optionally) points, supports selection & color-by-mis ==== */

type TracksLayerProps = {
  id?: string; // layer/source id prefix
  tracks: TracksLike;
  selectedTrackId?: string | null;
  onTrackClick?: (id: string) => void;
  showPoints?: boolean;
  fitToData?: boolean;
  colorBy?: "mis" | "constant";
  lineColor?: string; // used when colorBy = "constant"
  lineWidth?: number;
};

export function TracksLayer({
  id = "tracks",
  tracks,
  selectedTrackId = null,
  onTrackClick,
  showPoints = true,
  fitToData = true,
  colorBy = "mis",
  lineColor = "#4463ff",
  lineWidth = 2.0,
}: TracksLayerProps) {
  const map = useMap();

  // Build a GeoJSON FeatureCollection for lines and points
  const { lineFC, pointFC, bounds } = useMemo(() => {
    // Compute per-track avg misalignment so we can color the whole line
    const features: any[] = [];
    const ptFeatures: any[] = [];

    let minLon = Infinity,
      minLat = Infinity,
      maxLon = -Infinity,
      maxLat = -Infinity;

    for (const trk of tracks) {
      if (!trk.pts || trk.pts.length < 2) {
        // still include as a point feature if single point
        if (trk.pts?.length === 1) {
          const p = trk.pts[0];
          ptFeatures.push({
            type: "Feature",
            properties: { id: trk.id, mis: p.mis?.angleDeg ?? null },
            geometry: { type: "Point", coordinates: [p.lon, p.lat] },
          });
          minLon = Math.min(minLon, p.lon);
          maxLon = Math.max(maxLon, p.lon);
          minLat = Math.min(minLat, p.lat);
          maxLat = Math.max(maxLat, p.lat);
        }
        continue;
      }

      // avg misalignment across points that have it
      const misVals = trk.pts
        .map((p) => p.mis?.angleDeg)
        .filter((v): v is number => typeof v === "number" && isFinite(v));
      const avgMis = misVals.length
        ? misVals.reduce((s, v) => s + v, 0) / misVals.length
        : null;

      const coords = trk.pts.map((p) => {
        minLon = Math.min(minLon, p.lon);
        maxLon = Math.max(maxLon, p.lon);
        minLat = Math.min(minLat, p.lat);
        maxLat = Math.max(maxLat, p.lat);
        // also add a point feature per vertex (for optional circles)
        ptFeatures.push({
          type: "Feature",
          properties: { id: trk.id, mis: p.mis?.angleDeg ?? null, t: p.t },
          geometry: { type: "Point", coordinates: [p.lon, p.lat] },
        });
        return [p.lon, p.lat];
      });

      features.push({
        type: "Feature",
        properties: { id: trk.id, avgMis },
        geometry: { type: "LineString", coordinates: coords },
      });
    }

    // Avoid invalid bounds
    const hasBounds =
      isFinite(minLon) &&
      isFinite(minLat) &&
      isFinite(maxLon) &&
      isFinite(maxLat);
    const bounds: LngLatBoundsLike | null = hasBounds
      ? [minLon, minLat, maxLon, maxLat]
      : null;

    return {
      lineFC: { type: "FeatureCollection", features },
      pointFC: { type: "FeatureCollection", features: ptFeatures },
      bounds,
    };
  }, [tracks]);

  // Add or update sources and layers
  useEffect(() => {
    if (!map) return;

    const srcId = `${id}-src`;
    const ptSrcId = `${id}-pts-src`;
    const lineLayerId = `${id}-line`;
    const selLineLayerId = `${id}-line-selected`;
    const ptLayerId = `${id}-points`;

    // ensure sources
    if (!map.getSource(srcId)) {
      map.addSource(srcId, { type: "geojson", data: lineFC as any });
    } else {
      (map.getSource(srcId) as any).setData(lineFC);
    }

    if (showPoints) {
      if (!map.getSource(ptSrcId)) {
        map.addSource(ptSrcId, { type: "geojson", data: pointFC as any });
      } else {
        (map.getSource(ptSrcId) as any).setData(pointFC);
      }
    } else if (map.getSource(ptSrcId)) {
      // if points are disabled, remove source & layer if present
      if (map.getLayer(ptLayerId)) map.removeLayer(ptLayerId);
      map.removeSource(ptSrcId);
    }

    // line color expression
    const misColor: any = [
      "interpolate",
      ["linear"],
      ["coalesce", ["get", "avgMis"], -1],
      -1,
      lineColor, // no mis data → constant color
      0,
      "#2DC937", // green
      30,
      "#99C140",
      60,
      "#E7B416",
      90,
      "#E38627",
      120,
      "#CC3232", // red
      180,
      "#8B0000", // dark red
    ];

    // base line layer
    if (!map.getLayer(lineLayerId)) {
      map.addLayer({
        id: lineLayerId,
        type: "line",
        source: srcId,
        paint: {
          "line-color": lineColor,
          "line-width": lineWidth,
          "line-opacity": 0.8,
        },
      });
    } else {
      map.setPaintProperty(
        lineLayerId,
        "line-color",
        colorBy === "mis" ? misColor : lineColor
      );
      map.setPaintProperty(lineLayerId, "line-width", lineWidth);
    }

    // selected line overlay (thicker, bright)
    if (!map.getLayer(selLineLayerId)) {
      map.addLayer({
        id: selLineLayerId,
        type: "line",
        source: srcId,
        filter: ["==", ["get", "id"], selectedTrackId ?? ""],
        paint: {
          "line-color": "#ffffff",
          "line-width": lineWidth + 2.5,
          "line-opacity": 0.9,
        },
      });
    } else {
      map.setFilter(selLineLayerId, [
        "==",
        ["get", "id"],
        selectedTrackId ?? "",
      ]);
      map.setPaintProperty(selLineLayerId, "line-width", lineWidth + 2.5);
    }

    // circle layer for points (optional)
    if (showPoints) {
      const misPointColor: any = [
        "interpolate",
        ["linear"],
        ["coalesce", ["get", "mis"], -1],
        -1,
        "#888888",
        0,
        "#2DC937",
        30,
        "#99C140",
        60,
        "#E7B416",
        90,
        "#E38627",
        120,
        "#CC3232",
        180,
        "#8B0000",
      ];

      if (!map.getLayer(ptLayerId)) {
        map.addLayer({
          id: ptLayerId,
          type: "circle",
          source: ptSrcId,
          paint: {
            "circle-radius": 3,
            "circle-opacity": 0.9,
            "circle-color": colorBy === "mis" ? misPointColor : "#444",
            "circle-stroke-color": "#fff",
            "circle-stroke-width": 0.6,
          },
        });
      } else {
        map.setPaintProperty(
          ptLayerId,
          "circle-color",
          colorBy === "mis" ? misPointColor : "#444"
        );
      }
    }

    // click → select a track
    const clickHandler = (e: MapLayerMouseEvent) => {
      const feats = map.queryRenderedFeatures(e.point, {
        layers: [lineLayerId],
      });
      const f = feats[0];
      const clickedId = f?.properties?.id as string | undefined;
      if (clickedId && onTrackClick) onTrackClick(clickedId);
    };
    map.on("click", lineLayerId, clickHandler);

    return () => {
      map.off("click", lineLayerId, clickHandler);
      // We keep layers/sources alive across renders; cleanup on unmount handled below.
    };
  }, [
    map,
    id,
    lineFC,
    pointFC,
    selectedTrackId,
    showPoints,
    colorBy,
    lineColor,
    lineWidth,
    onTrackClick,
  ]);

  // Fit to bounds when tracks or map change
  useEffect(() => {
    if (!map || !fitToData || !bounds) return;
    try {
      map.fitBounds(bounds, { padding: 24, duration: 500 });
    } catch {
      // ignore
    }
  }, [map, bounds, fitToData]);

  // Cleanup on unmount
  useEffect(() => {
    if (!map) return;
    const srcId = `${id}-src`;
    const ptSrcId = `${id}-pts-src`;
    const lineLayerId = `${id}-line`;
    const selLineLayerId = `${id}-line-selected`;
    const ptLayerId = `${id}-points`;

    return () => {
      // remove layers first, then sources
      [ptLayerId, selLineLayerId, lineLayerId].forEach((lid) => {
        if (map.getLayer(lid)) map.removeLayer(lid);
      });
      [ptSrcId, srcId].forEach((sid) => {
        if (map.getSource(sid)) map.removeSource(sid);
      });
    };
  }, [map, id]);

  return null;
}
