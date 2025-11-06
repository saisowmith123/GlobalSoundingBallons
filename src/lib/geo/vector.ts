import type { NormalizedPoint } from "../../lib/parsing/clean";

const R = 6371e3; // meters

export function haversineMeters(
  a: [number, number],
  b: [number, number]
): number {
  const [lat1, lon1] = a;
  const [lat2, lon2] = b;
  const φ1 = (lat1 * Math.PI) / 180,
    φ2 = (lat2 * Math.PI) / 180;
  const dφ = ((lat2 - lat1) * Math.PI) / 180;
  const dλ = ((lon2 - lon1) * Math.PI) / 180;
  const s =
    Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function bearing(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const φ1 = (lat1 * Math.PI) / 180,
    φ2 = (lat2 * Math.PI) / 180;
  const λ1 = (lon1 * Math.PI) / 180,
    λ2 = (lon2 * Math.PI) / 180;
  const y = Math.sin(λ2 - λ1) * Math.cos(φ2);
  const x =
    Math.cos(φ1) * Math.sin(φ2) -
    Math.sin(φ1) * Math.cos(φ2) * Math.cos(λ2 - λ1);
  return (Math.atan2(y, x) * 180) / Math.PI + (360 % 360);
}

export function uvToSpeedDir(
  u: number,
  v: number
): { speed: number; dirFrom: number } {
  const speed = Math.hypot(u, v);
  const dirFrom = (Math.atan2(-u, -v) * 180) / Math.PI;
  return { speed, dirFrom: (dirFrom + 360) % 360 };
}

export function driftFromConsecutive(a: NormalizedPoint, b: NormalizedPoint) {
  const dMeters = haversineMeters([a.lat, a.lon], [b.lat, b.lon]);
  const dt = Math.max(1, (b.t - a.t) / 1000);
  const speed = dMeters / dt;
  const brg = bearing(a.lat, a.lon, b.lat, b.lon);
  return { speed, bearing: brg };
}

export function angleError(aDeg: number, bDeg: number): number {
  let d = Math.abs(aDeg - bDeg) % 360;
  return d > 180 ? 360 - d : d;
}

export function speedError(obs: number, model: number): number {
  return obs - model;
}
