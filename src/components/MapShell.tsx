import * as React from "react";
import { useState, useMemo, useEffect } from "react";
import {
  Paper,
  Stack,
  Typography,
  Switch,
  FormControlLabel,
  Slider,
  IconButton,
  Divider,
  Tooltip,
  Chip,
  Collapse,
} from "@mui/material";
import MyLocationIcon from "@mui/icons-material/MyLocation";
import RefreshIcon from "@mui/icons-material/Refresh";
import LayersIcon from "@mui/icons-material/Layers";
import TimelineIcon from "@mui/icons-material/Timeline";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { useMap } from "./MapView";
import DeckOverlay from "./DeckOverlay";

import { MapView, TracksLayer } from "./MapView";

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
  loading?: boolean;
  error?: string | null;
  onReload?: () => void;
};

export default function MapShell({ tracks, loading, error, onReload }: Props) {
  const [showPoints, setShowPoints] = useState(false);
  const [colorBy, setColorBy] = useState<"mis" | "constant">("mis");
  const [lineWidth, setLineWidth] = useState<number>(0.5);
  const [fitToData, setFitToData] = useState<boolean>(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [show3D, setShow3D] = useState(false);

  // panel open/closed (collapses everything under the header row)
  const [panelOpen, setPanelOpen] = useState(true);

  const counts = useMemo(() => {
    const pts = tracks.reduce((s, t) => s + t.pts.length, 0);
    return { balloons: tracks.length, points: pts };
  }, [tracks]);

  useEffect(() => {
    if (!show3D && fitToData) {
      setFitToData(true);
    }
  }, [show3D, fitToData]);

  function PitchSync({
    pitch = 0,
    bearing = 0,
  }: {
    pitch?: number;
    bearing?: number;
  }) {
    const map = useMap();
    useEffect(() => {
      if (!map) return;
      try {
        map.easeTo({ pitch, bearing, duration: 600 });
      } catch {}
    }, [map, pitch, bearing]);
    return null;
  }

  return (
    <div style={{ position: "fixed", inset: 0 }}>
      {/* Floating control panel */}
      <Paper
        elevation={3}
        sx={{
          position: "absolute",
          top: 16,
          left: 16,
          zIndex: 2,
          p: 1.5,
          borderRadius: 2,
          minWidth: 320,
          backdropFilter: "blur(4px)",
        }}
      >
        <Stack spacing={1.25}>
          {/* Header row (always visible) */}
          <Stack
            direction="row"
            spacing={1}
            alignItems="center"
            justifyContent="space-between"
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <LayersIcon fontSize="small" />
              <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                WindBorne — Last 24h
              </Typography>
            </Stack>
            <Stack direction="row" spacing={1} alignItems="center">
              <Chip size="small" label={`Balloons: ${counts.balloons}`} />
              <Chip size="small" label={`Points: ${counts.points}`} />
              <IconButton
                size="small"
                onClick={() => setPanelOpen((v) => !v)}
                aria-label={panelOpen ? "Collapse panel" : "Expand panel"}
                sx={{
                  transform: panelOpen ? "rotate(180deg)" : "rotate(0deg)",
                  transition: "transform 200ms ease",
                  border: "2px solid rgba(0,0,0,0.15)",
                }}
              >
                <ExpandMoreIcon fontSize="small" />
              </IconButton>
            </Stack>
          </Stack>

          {/* Collapsible body (everything below the header) */}
          <Collapse in={panelOpen} timeout={200} unmountOnExit>
            <Stack spacing={1.25}>
              {/* Status */}
              {error ? (
                <Typography variant="caption" color="error">
                  {error}
                </Typography>
              ) : (
                <Typography variant="caption" sx={{ opacity: 0.75 }}>
                  {loading ? "Loading…" : "Ready"}
                </Typography>
              )}

              <Divider />

              {/* Legend */}
              <Legend colorBy={colorBy} />

              {/* Toggles */}
              <Stack
                direction="row"
                spacing={2}
                alignItems="center"
                justifyContent="space-between"
              >
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={showPoints}
                      onChange={(e) => setShowPoints(e.target.checked)}
                    />
                  }
                  label="Points"
                />
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={colorBy === "mis"}
                      onChange={(e) =>
                        setColorBy(e.target.checked ? "mis" : "constant")
                      }
                    />
                  }
                  label="Color by misalignment"
                />
                <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={fitToData}
                      onChange={(e) => setFitToData(e.target.checked)}
                    />
                  }
                  label="Auto-fit"
                />
                {/* <FormControlLabel
                  control={
                    <Switch
                      size="small"
                      checked={show3D}
                      onChange={(e) => setShow3D(e.target.checked)}
                    />
                  }
                  label="3D"
                /> */}
              </Stack>

              {/* Line width */}
              <Stack spacing={0.5}>
                <Stack direction="row" alignItems="center" spacing={1}>
                  <TimelineIcon fontSize="small" />
                  <Typography variant="caption">Line width</Typography>
                </Stack>
                <Slider
                  size="small"
                  min={1}
                  max={6}
                  step={0.5}
                  value={lineWidth}
                  onChange={(_, v) => setLineWidth(v as number)}
                />
              </Stack>

              {/* Actions */}
              <Stack direction="row" spacing={1} justifyContent="flex-end">
                <Tooltip title="Reset view (fit to data)">
                  <span>
                    <IconButton
                      size="small"
                      onClick={() => setFitToData(true)}
                      disabled={loading}
                    >
                      <MyLocationIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
                <Tooltip title="Reload data">
                  <span>
                    <IconButton
                      size="small"
                      onClick={onReload}
                      disabled={loading}
                    >
                      <RefreshIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              </Stack>
            </Stack>
          </Collapse>
        </Stack>
      </Paper>

      {/* Map & Tracks */}
      <MapView>
        {/* <PitchSync pitch={show3D ? 60 : 0} bearing={show3D ? 0 : 0} /> */}
        {/* {show3D ? ( */}
        {/* <>
            {/* set camera pitch when 3D */}
        {/* <DeckOverlay
              tracks={tracks}
              selectedTrackId={selectedId}
              onTrackClick={setSelectedId}
              colorBy={colorBy}
              lineWidth={lineWidth}
              showPoints={showPoints}
            />
          </> */}
        {/* ) : ( */}
        <TracksLayer
          tracks={tracks}
          selectedTrackId={selectedId}
          onTrackClick={setSelectedId}
          showPoints={showPoints}
          colorBy={colorBy}
          fitToData={fitToData}
          lineWidth={lineWidth}
        />
      </MapView>

      {/* Bottom status bar */}
      <Paper
        elevation={1}
        sx={{
          position: "absolute",
          bottom: 16,
          left: 16,
          zIndex: 2,
          p: 1,
          borderRadius: 2,
          opacity: 0.9,
        }}
      >
        <Typography variant="caption">
          {selectedId ? `Selected: ${selectedId}` : "Click a track to inspect"}
        </Typography>
      </Paper>
    </div>
  );
}

/** Legend (single instance) */
function Legend({ colorBy }: { colorBy: "mis" | "constant" }) {
  return (
    <Stack spacing={0.75}>
      <Typography variant="caption" sx={{ fontWeight: 700 }}>
        Legend
      </Typography>
      {colorBy === "mis" ? (
        <Stack spacing={0.5}>
          <div
            style={{
              height: 10,
              borderRadius: 6,
              background:
                "linear-gradient(90deg, #2DC937 0%, #99C140 17%, #E7B416 33%, #E38627 50%, #CC3232 75%, #8B0000 100%)",
              border: "1px solid rgba(0,0,0,0.1)",
            }}
          />
          <Stack direction="row" justifyContent="space-between">
            <Typography variant="caption">0°</Typography>
            <Typography variant="caption">90°</Typography>
            <Typography variant="caption">180°</Typography>
          </Stack>
          <Typography variant="caption" sx={{ opacity: 0.7 }}>
            Color = average misalignment (per track)
          </Typography>
        </Stack>
      ) : (
        <Stack direction="row" spacing={1} alignItems="center">
          <div
            style={{
              width: 24,
              height: 10,
              borderRadius: 6,
              background: "#4463ff",
              border: "1px solid rgba(0,0,0,0.1)",
            }}
          />
          <Typography variant="caption">Tracks (constant color)</Typography>
        </Stack>
      )}
    </Stack>
  );
}
