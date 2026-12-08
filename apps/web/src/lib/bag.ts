// Koppeling met de Basisregistratie Adressen en Gebouwen (BAG) van het Kadaster, via de PDOK OGC API.
// Open data (Public Domain Mark 1.0), geen API-sleutel. De app praat via /pdok (rewrite op Vercel, proxy in Vite).
import type { BagAddress } from './core.ts';

export const PDOK_BASE = '/pdok/kadaster/bag/ogc/v2';

export interface BagCandidate extends BagAddress {
  livingAreaM2: number | null;
  municipalityCode: string | null;
  /** Link naar het pand in de BAG-API. */
  pandHref: string | null;
}

export interface BagPand {
  bouwjaar: number | null;
  status: string | null;
  aantalVerblijfsobjecten: number | null;
  identificatie: string | null;
}

type Json = Record<string, unknown>;

/** Postcode als 1234AB, of null als hij niet klopt. */
export function normalizePostcode(input: string): string | null {
  const s = input.replace(/\s+/g, '').toUpperCase();
  return /^[1-9][0-9]{3}[A-Z]{2}$/.test(s) ? s : null;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v : null;
}
function int(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : null;
}

/** De pand-link staat als "pand.href" (lijst van URL's); ook andere vormen worden geaccepteerd. */
export function pandHrefOf(props: Json): string | null {
  const raw = props['pand.href'] ?? (props.pand as Json | undefined)?.href ?? props.pand;
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (typeof first === 'string') return first;
  if (first && typeof first === 'object' && typeof (first as Json).href === 'string') return (first as Json).href as string;
  return null;
}

const INACTIVE = /ingetrokken|niet gerealiseerd/i;

/** Zet het antwoord van verblijfsobject/items om naar kandidaten; ingetrokken objecten vallen af. */
export function parseVerblijfsobjecten(body: unknown): BagCandidate[] {
  const features = ((body as Json)?.features as Json[] | undefined) ?? [];
  const out: BagCandidate[] = [];
  for (const f of features) {
    const p = (f.properties ?? {}) as Json;
    const status = str(p.status) ?? '';
    if (INACTIVE.test(status)) continue;
    const bron = str(p.bronhouder_identificatie);
    out.push({
      verblijfsobjectId: str(p.identificatie) ?? '',
      street: str(p.openbare_ruimte_naam) ?? '',
      houseNumber: int(p.huisnummer) ?? 0,
      houseLetter: str(p.huisletter) ?? undefined,
      addition: str(p.toevoeging) ?? undefined,
      postcode: str(p.postcode) ?? '',
      city: str(p.woonplaats_naam) ?? '',
      usage: str(p.gebruiksdoel) ?? '',
      status,
      livingAreaM2: int(p.oppervlakte),
      municipalityCode: bron && /^\d{4}$/.test(bron) ? `GM${bron}` : null,
      pandHref: pandHrefOf(p),
    });
  }
  return out.sort((a, b) => (a.houseLetter ?? '').localeCompare(b.houseLetter ?? '') || (a.addition ?? '').localeCompare(b.addition ?? '', 'nl', { numeric: true }));
}

export function parsePand(body: unknown): BagPand {
  const p = (((body as Json)?.properties ?? {}) as Json);
  const vbo = p['verblijfsobject.href'] ?? (p.verblijfsobject as Json | undefined)?.href;
  return {
    bouwjaar: int(p.bouwjaar),
    status: str(p.status),
    aantalVerblijfsobjecten: int(p.aantal_verblijfsobjecten) ?? (Array.isArray(vbo) ? vbo.length : null),
    identificatie: str(p.identificatie),
  };
}

export function formatAddress(a: Pick<BagAddress, 'street' | 'houseNumber' | 'houseLetter' | 'addition' | 'postcode' | 'city'>): string {
  const nr = `${a.houseNumber}${a.houseLetter ?? ''}${a.addition ? '-' + a.addition : ''}`;
  return `${a.street} ${nr}, ${a.postcode.replace(/^(\d{4})([A-Z]{2})$/, '$1 $2')} ${a.city}`;
}

/** Pad op de PDOK-server omzetten naar onze eigen /pdok-route. */
function viaProxy(href: string): string {
  return href.replace(/^https:\/\/api\.pdok\.nl/, '/pdok');
}

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { Accept: 'application/geo+json, application/json' } });
  if (!res.ok) throw new Error(`BAG gaf status ${res.status}`);
  return res.json();
}

export async function searchAddress(postcodeInput: string, houseNumber: number): Promise<BagCandidate[]> {
  const postcode = normalizePostcode(postcodeInput);
  if (!postcode) throw new Error('Vul een geldige postcode in, bijvoorbeeld 9711 AA.');
  if (!Number.isInteger(houseNumber) || houseNumber < 1) throw new Error('Vul een huisnummer in.');
  const url = `${PDOK_BASE}/collections/verblijfsobject/items?f=json&limit=100&postcode=${postcode}&huisnummer=${houseNumber}`;
  return parseVerblijfsobjecten(await getJson(url));
}

export async function fetchPand(href: string): Promise<BagPand> {
  const url = viaProxy(href) + (href.includes('?') ? '&' : '?') + 'f=json';
  return parsePand(await getJson(url));
}
