// CBS: buurtgrenzen (via PDOK), kerncijfers wijken en buurten, gemiddelde verkoopprijzen per gemeente.
// Open data onder CC BY 4.0.
import type { LocationData, SourceMeta } from '../core.ts';
import { bboxAround, featureAt, getJson, num, str, today, type Json } from './http.ts';

const PDOK_WB = '/pdok/cbs/wijken-en-buurten-2025/ogc/v1';
const PDOK_WB_PREV = '/pdok/cbs/wijken-en-buurten-2024/ogc/v1';
const KWB = '/cbs/ODataApi/OData/86165NED'; // Kerncijfers wijken en buurten 2025
const PRICES = '/cbs/ODataApi/OData/83625NED'; // Bestaande koopwoningen; gemiddelde verkoopprijzen, regio

export function meta(id: 'buurt' | 'kwb' | 'kwb-gemeente' | 'prijzen', period: string): SourceMeta {
  const base = { license: 'CC BY 4.0', retrievedOn: today() };
  switch (id) {
    case 'buurt':
      return { ...base, id, name: 'CBS Wijk- en buurtkaart (via PDOK)', url: 'https://api.pdok.nl/cbs/wijken-en-buurten-2025/ogc/v1', kind: 'geregistreerd', period, reliability: 'hoog' };
    case 'kwb':
      return { ...base, id, name: 'CBS Kerncijfers wijken en buurten', url: 'https://opendata.cbs.nl/statline/#/CBS/nl/dataset/86165NED', kind: 'statistiek', period, reliability: 'middel', note: 'Editie van de kerncijfers; de WOZ-waarde kan over een eerder peiljaar gaan. Gemiddelde van alle woningen in de buurt, koop en huur, alle typen.' };
    case 'kwb-gemeente':
      return { ...base, id, name: 'CBS Kerncijfers wijken en buurten (gemeente)', url: 'https://opendata.cbs.nl/statline/#/CBS/nl/dataset/86165NED', kind: 'statistiek', period, reliability: 'middel' };
    case 'prijzen':
      return { ...base, id, name: 'CBS/Kadaster: gemiddelde verkoopprijs bestaande koopwoningen', url: 'https://opendata.cbs.nl/statline/#/CBS/nl/dataset/83625NED', kind: 'gerealiseerd', period, reliability: 'middel', note: 'Gemiddelde van alle verkopen in de gemeente; geen correctie voor woningtype of grootte.' };
  }
}

/** Buurt waarin het punt ligt (code, naam, gemeente). */
export function parseBuurt(body: unknown, lon: number, lat: number): LocationData['buurt'] | null {
  const f = featureAt(body, lon, lat);
  const p = (f?.properties ?? {}) as Json;
  const code = str(p.buurtcode);
  if (!code) return null;
  return {
    code,
    name: str(p.buurtnaam) ?? code,
    wijkCode: str(p.wijkcode) ?? undefined,
    municipalityCode: str(p.gemeentecode) ?? `GM${code.slice(2, 6)}`,
    municipalityName: str(p.gemeentenaam) ?? '',
  };
}

/** Kerncijfers uit de CBS OData-tabel (een regel per regio). */
export function parseKwbRow(body: unknown): { avgWoz: number | null; housingStock: number | null; pctSingleFamily: number | null; pctMultiFamily: number | null; pctOwnerOccupied: number | null } | null {
  const row = (((body as Json)?.value as Json[] | undefined) ?? [])[0];
  if (!row) return null;
  const woz = num(row.GemiddeldeWOZWaardeVanWoningen_39);
  return {
    avgWoz: woz === null ? null : woz * 1000, // CBS publiceert x 1 000 euro
    housingStock: num(row.Woningvoorraad_35),
    pctSingleFamily: num(row.PercentageEengezinswoning_40),
    pctMultiFamily: num(row.PercentageMeergezinswoning_45),
    pctOwnerOccupied: num(row.Koopwoningen_47),
  };
}

/** Kerncijfers uit de PDOK-buurtkaart (terugval als de CBS-tabel geen waarde heeft). */
export function parsePdokStats(body: unknown, lon: number, lat: number) {
  const p = ((featureAt(body, lon, lat)?.properties ?? {}) as Json);
  const woz = num(p.gemiddelde_woningwaarde);
  return {
    avgWoz: woz === null || woz < 0 ? null : woz * 1000,
    housingStock: num(p.woningvoorraad),
    pctSingleFamily: num(p.percentage_eengezinswoning),
    pctMultiFamily: num(p.percentage_meergezinswoning),
    pctOwnerOccupied: num(p.percentage_koopwoningen),
    year: String(num(p.jaar) ?? ''),
  };
}

/** Gemiddelde verkoopprijs per jaar, oplopend. */
export function parseSalePrices(body: unknown): Array<{ year: number; value: number }> {
  const rows = ((body as Json)?.value as Json[] | undefined) ?? [];
  return rows
    .map((r) => ({ year: Number(String(r.Perioden ?? '').slice(0, 4)), value: num(r.GemiddeldeVerkoopprijs_1) }))
    .filter((r): r is { year: number; value: number } => Number.isFinite(r.year) && r.value !== null && r.value > 0)
    .sort((a, b) => a.year - b.year);
}

const odata = (table: string, region: string) => `${table}/TypedDataSet?$filter=startswith(${table === PRICES ? 'RegioS' : 'WijkenEnBuurten'},'${region}')&$format=json`;

/** Buurt, buurtcijfers en gemeentecijfers voor een punt. Elk onderdeel is los: een storing bij een bron laat de rest staan. */
export async function fetchNeighbourhood(lon: number, lat: number): Promise<Omit<LocationData, 'lon' | 'lat' | 'parcel'>> {
  const sources: SourceMeta[] = [];
  const bbox = bboxAround(lon, lat);
  const buurtBody = await getJson(`${PDOK_WB}/collections/buurten/items?f=json&limit=10&bbox=${bbox}`);
  const buurt = parseBuurt(buurtBody, lon, lat);
  if (!buurt) return { sources };
  sources.push(meta('buurt', '2025'));

  const [kwb, kwbGm, prices] = await Promise.allSettled([
    getJson(odata(KWB, buurt.code)),
    getJson(odata(KWB, buurt.municipalityCode)),
    getJson(odata(PRICES, buurt.municipalityCode)),
  ]);

  let buurtStats: LocationData['buurtStats'];
  const k = kwb.status === 'fulfilled' ? parseKwbRow(kwb.value) : null;
  if (k && k.avgWoz !== null) {
    buurtStats = { ...k, year: 'editie 2025' };
    sources.push(meta('kwb', 'editie 2025'));
  } else {
    // Terugval: cijfers op de buurtkaart van een jaar eerder.
    try {
      const prev = parsePdokStats(await getJson(`${PDOK_WB_PREV}/collections/buurten/items?f=json&limit=10&bbox=${bbox}`), lon, lat);
      if (prev.avgWoz !== null) {
        buurtStats = prev;
        sources.push(meta('kwb', prev.year || '2024'));
      }
    } catch {
      /* geen buurtcijfers beschikbaar */
    }
  }

  let municipalityStats: LocationData['municipalityStats'];
  const g = kwbGm.status === 'fulfilled' ? parseKwbRow(kwbGm.value) : null;
  const sp = prices.status === 'fulfilled' ? parseSalePrices(prices.value) : [];
  if (g || sp.length) {
    municipalityStats = { avgWoz: g?.avgWoz ?? null, avgSalePrice: sp.slice(-5) };
    if (g) sources.push(meta('kwb-gemeente', 'editie 2025'));
    if (sp.length) sources.push(meta('prijzen', `${sp[0].year}–${sp[sp.length - 1].year}`));
  }
  return { buurt, buurtStats, municipalityStats, sources };
}
