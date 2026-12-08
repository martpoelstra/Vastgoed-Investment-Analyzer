// Gedeelde hulpmiddelen voor alle databronnen. De app praat via eigen routes (/pdok, /cbs) die Vercel
// en Vite doorsturen naar de bron; zo zijn er geen problemen met browserbeveiliging (CORS).

export const today = () => new Date().toISOString().slice(0, 10);

export async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: 'application/geo+json, application/json' } });
  if (!res.ok) throw new Error(`Bron gaf status ${res.status}`);
  return res.json();
}

/** Kleine bbox rond een punt (graden), voor "wat ligt hier" bij OGC API Features. */
export function bboxAround(lon: number, lat: number, d = 0.0001): string {
  return [lon - d, lat - d, lon + d, lat + d].map((x) => x.toFixed(6)).join(',');
}

type Ring = number[][];

function inRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Ligt het punt in een (Multi)Polygon-geometrie (GeoJSON, lon/lat)? Gaten worden meegenomen. */
export function pointInGeometry(lon: number, lat: number, geometry: unknown): boolean {
  const g = geometry as { type?: string; coordinates?: unknown };
  const polygons: Ring[][] = g?.type === 'Polygon' ? [g.coordinates as Ring[]] : g?.type === 'MultiPolygon' ? (g.coordinates as Ring[][]) : [];
  return polygons.some((rings) => rings.length > 0 && inRing(lon, lat, rings[0]) && !rings.slice(1).some((hole) => inRing(lon, lat, hole)));
}

export type Json = Record<string, unknown>;
export const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Kies uit een FeatureCollection het object dat het punt bevat (of anders het eerste). */
export function featureAt(body: unknown, lon: number, lat: number): Json | null {
  const features = ((body as Json)?.features as Json[] | undefined) ?? [];
  return features.find((f) => pointInGeometry(lon, lat, f.geometry)) ?? features[0] ?? null;
}
