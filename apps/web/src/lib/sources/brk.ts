// Kadastrale kaart (BRK) via PDOK: het perceel onder een adres, met kadastrale grootte. Open data.
import type { LocationData, SourceMeta } from '../core.ts';
import { bboxAround, featureAt, getJson, num, str, today, type Json } from './http.ts';

const BRK = '/pdok/kadaster/brk-kadastrale-kaart/ogc/v1';

export const brkMeta = (): SourceMeta => ({
  id: 'brk',
  name: 'Kadastrale kaart (BRK, Kadaster via PDOK)',
  url: 'https://api.pdok.nl/kadaster/brk-kadastrale-kaart/ogc/v1',
  license: 'CC BY 4.0',
  kind: 'geregistreerd',
  retrievedOn: today(),
  reliability: 'hoog',
  note: 'Bij appartementen hoort het perceel bij het hele gebouw.',
});

export function parseParcel(body: unknown, lon: number, lat: number): LocationData['parcel'] | null {
  const f = featureAt(body, lon, lat);
  const p = (f?.properties ?? {}) as Json;
  const nr = num(p.perceelnummer);
  if (nr === null) return null;
  const gemeente = str(p.kadastrale_gemeente_waarde) ?? str(p.kadastrale_gemeente_code) ?? '';
  return {
    designation: `${gemeente} ${str(p.sectie) ?? ''} ${nr}`.replace(/\s+/g, ' ').trim(),
    sizeM2: num(p.kadastrale_grootte_waarde),
    sizeType: str(p.soort_grootte_waarde),
  };
}

export async function fetchParcel(lon: number, lat: number): Promise<{ parcel: LocationData['parcel'] | null; source: SourceMeta | null }> {
  const body = await getJson(`${BRK}/collections/perceel/items?f=json&limit=10&bbox=${bboxAround(lon, lat, 0.00005)}`);
  const parcel = parseParcel(body, lon, lat);
  return { parcel, source: parcel ? brkMeta() : null };
}
