// Places on Earth and flat maps of them.

/** A place in degrees. */
export interface LatLon {
  lat: number;
  lon: number;
}

/**
 * A flat map of one region, drawn in its own units. `west` and `north` are the
 * degrees at its top left corner, and `kx` and `ky` the units per degree.
 * `land`, `lakes`, `lines` (borders), and `rivers` are SVG paths.
 */
export interface MapChart {
  west: number;
  north: number;
  kx: number;
  ky: number;
  /** Defaults to 600 by 440. */
  width?: number;
  height?: number;
  land: string;
  lakes?: string;
  lines?: string;
  rivers?: string;
}

const RAD = Math.PI / 180;

/** Great-circle distance in whole kilometers. */
export function distanceKm(a: LatLon, b: LatLon): number {
  const s1 = Math.sin(((b.lat - a.lat) * RAD) / 2);
  const s2 = Math.sin(((b.lon - a.lon) * RAD) / 2);
  const h = s1 * s1 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * s2 * s2;
  return Math.round(12742 * Math.asin(Math.min(1, Math.sqrt(h))));
}

/** Whether `v` is a place on Earth. */
export const isLatLon = (v: any): v is LatLon =>
  !!v &&
  typeof v.lat === 'number' &&
  Math.abs(v.lat) <= 90 &&
  typeof v.lon === 'number' &&
  Math.abs(v.lon) <= 180;

/** Where a place falls on a chart. */
export const onChart = (c: MapChart, p: LatLon) => ({
  x: (p.lon - c.west) * c.kx,
  y: (c.north - p.lat) * c.ky,
});

/** The place at a point of a chart. */
export const offChart = (c: MapChart, x: number, y: number): LatLon => ({
  lat: c.north - y / c.ky,
  lon: c.west + x / c.kx,
});

/** 12345 as 12,345. */
export const withCommas = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
