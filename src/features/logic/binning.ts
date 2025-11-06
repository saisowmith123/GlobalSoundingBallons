export const LAT_LON_BIN = 0.25; // degrees

export function floorToHour(tsMs: number): number {
  return Math.floor(tsMs / 3600000) * 3600000;
}

export function hourIsoUTC(tsHourMs: number): string {
  const d = new Date(tsHourMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const HH = String(d.getUTCHours()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${HH}:00`;
}

export function ymdUTC(tsHourMs: number): string {
  const d = new Date(tsHourMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function binCoord(value: number, bin = LAT_LON_BIN): number {
  return Math.floor(value / bin) * bin;
}

export function binKey(lat: number, lon: number, tsHourMs: number): string {
  const bLat = binCoord(lat);
  const bLon = binCoord(lon);
  const hour = hourIsoUTC(tsHourMs);
  return `${hour}Z@${bLat.toFixed(2)},${bLon.toFixed(2)}`;
}
