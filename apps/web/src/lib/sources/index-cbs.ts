// Prijsindex bestaande koopwoningen (CBS/Kadaster, tabel 85792NED) en de provincie bij een punt (Kadaster, bestuurlijke gebieden).
// De index wordt alleen gebruikt om oudere verkoopprijzen naar nu te brengen, niet als prijsniveau.
import type { PriceIndexSeries, SourceMeta } from '../core.ts';
import { bboxAround, featureAt, getJson, num, str, today, type Json } from './http.ts';

const GEBIEDEN = '/pdok/kadaster/bestuurlijkegebieden/ogc/v1';
const PBK = '/cbs/ODataApi/OData/85792NED';
/** Gemeenten met een eigen reeks in 85792NED; voor de rest geldt de provincie. */
const OWN_SERIES: Record<string, string> = { GM0363: 'Amsterdam', GM0518: "'s-Gravenhage", GM0599: 'Rotterdam', GM0344: 'Utrecht' };

export const pbkMeta = (period: string): SourceMeta => ({
  id: 'pbk',
  name: 'CBS/Kadaster: prijsindex bestaande koopwoningen per regio',
  url: 'https://opendata.cbs.nl/statline/#/CBS/nl/dataset/85792NED',
  license: 'CC BY 4.0',
  kind: 'statistiek',
  period,
  retrievedOn: today(),
  reliability: 'hoog',
  note: 'Alleen gebruikt om oudere verkoopprijzen naar het laatste kwartaal te brengen.',
});

export function parseProvince(body: unknown, lon: number, lat: number): { code: string; name: string } | null {
  const p = ((featureAt(body, lon, lat)?.properties ?? {}) as Json);
  const code = str(p.ligt_in_provincie_code);
  if (!code) return null;
  return { code: `PV${code.padStart(2, '0')}`, name: str(p.ligt_in_provincie_naam) ?? code };
}

/** Kwartaalcijfers, oplopend; jaarcijfers (JJ00) vallen weg. */
export function parseIndex(body: unknown): Array<{ period: string; value: number }> {
  const rows = ((body as Json)?.value as Json[] | undefined) ?? [];
  return rows
    .map((r) => ({ period: String(r.Perioden ?? '').trim(), value: num(r.PrijsindexVerkoopprijzen_1) }))
    .filter((r): r is { period: string; value: number } => /^\d{4}KW0[1-4]$/.test(r.period) && r.value !== null && r.value > 0)
    .sort((a, b) => a.period.localeCompare(b.period));
}

export async function fetchProvince(lon: number, lat: number) {
  return parseProvince(await getJson(`${GEBIEDEN}/collections/gemeentegebied/items?f=json&limit=5&bbox=${bboxAround(lon, lat, 0.00005)}`), lon, lat);
}

export async function fetchPriceIndex(municipalityCode: string | undefined, province: { code: string; name: string } | null): Promise<PriceIndexSeries | null> {
  const region = municipalityCode && OWN_SERIES[municipalityCode] ? { code: municipalityCode, name: OWN_SERIES[municipalityCode] } : province ? { code: province.code, name: `${province.name} (provincie)` } : { code: 'NL01', name: 'Nederland' };
  const from = new Date().getFullYear() - 4;
  const url = `${PBK}/TypedDataSet?$filter=startswith(RegioS,'${region.code}') and Perioden ge '${from}'&$select=RegioS,Perioden,PrijsindexVerkoopprijzen_1&$format=json`;
  const points = parseIndex(await getJson(url));
  if (!points.length) return null;
  return { regionCode: region.code, regionName: region.name, points, source: pbkMeta(`${points[0].period}–${points[points.length - 1].period}`) };
}
