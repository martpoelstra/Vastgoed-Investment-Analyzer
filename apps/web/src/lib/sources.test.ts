// Tests voor de databronnen. De fixtures hebben de vorm van echte antwoorden (PDOK/CBS, gecontroleerd december 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pointInGeometry, bboxAround, featureAt } from './sources/http.ts';
import { parseBuurt, parseKwbRow, parsePdokStats, parseSalePrices } from './sources/cbs.ts';
import { parseParcel } from './sources/brk.ts';
import { fetchLocation } from './sources/index.ts';
import { parseVerblijfsobjecten, pointOf } from './bag.ts';

const square = (x0: number, y0: number, s: number) => [[[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s], [x0, y0]]];
const P = { lon: 6.5616, lat: 53.2136 };

const buurten = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { buurtcode: 'BU00140002', buurtnaam: 'Ernaast', gemeentecode: 'GM0014', gemeentenaam: 'Groningen' }, geometry: { type: 'Polygon', coordinates: square(6.5, 53.1, 0.05) } },
    {
      type: 'Feature',
      properties: { buurtcode: 'BU00140001', buurtnaam: 'Binnenstad-Zuid', wijkcode: 'WK001400', gemeentecode: 'GM0014', gemeentenaam: 'Groningen', jaar: 2024, gemiddelde_woningwaarde: 275, woningvoorraad: 4090, percentage_eengezinswoning: 8, percentage_meergezinswoning: 92, percentage_koopwoningen: 12 },
      geometry: { type: 'MultiPolygon', coordinates: [square(6.55, 53.2, 0.02)] },
    },
  ],
};

test('punt-in-polygoon, inclusief gaten', () => {
  assert.equal(pointInGeometry(1, 1, { type: 'Polygon', coordinates: square(0, 0, 2) }), true);
  assert.equal(pointInGeometry(3, 1, { type: 'Polygon', coordinates: square(0, 0, 2) }), false);
  const withHole = { type: 'Polygon', coordinates: [...square(0, 0, 4), ...square(1, 1, 2)] };
  assert.equal(pointInGeometry(2, 2, withHole), false);
  assert.equal(pointInGeometry(0.5, 0.5, withHole), true);
  assert.equal(bboxAround(6.5, 53.2, 0.001), '6.499000,53.199000,6.501000,53.201000');
});

test('buurt: kiest het vlak waar het punt in ligt, niet het eerste', () => {
  assert.equal((featureAt(buurten, P.lon, P.lat)?.properties as { buurtcode: string }).buurtcode, 'BU00140001');
  const b = parseBuurt(buurten, P.lon, P.lat)!;
  assert.deepEqual(b, { code: 'BU00140001', name: 'Binnenstad-Zuid', wijkCode: 'WK001400', municipalityCode: 'GM0014', municipalityName: 'Groningen' });
  assert.equal(parseBuurt({ features: [] }, P.lon, P.lat), null);
});

test('CBS kerncijfers: WOZ x 1000, ontbrekende waarden blijven leeg', () => {
  const k = parseKwbRow({ value: [{ WijkenEnBuurten: 'BU00140001', GemiddeldeWOZWaardeVanWoningen_39: 275, Woningvoorraad_35: 4090, PercentageEengezinswoning_40: 8, PercentageMeergezinswoning_45: 92, Koopwoningen_47: 12 }] })!;
  assert.equal(k.avgWoz, 275000);
  assert.equal(k.pctOwnerOccupied, 12);
  const empty = parseKwbRow({ value: [{ GemiddeldeWOZWaardeVanWoningen_39: null }] })!;
  assert.equal(empty.avgWoz, null);
  assert.equal(parseKwbRow({ value: [] }), null);
  // PDOK gebruikt negatieve getallen voor "geheim"
  assert.equal(parsePdokStats({ features: [{ properties: { gemiddelde_woningwaarde: -99999999 }, geometry: null }] }, 0, 0).avgWoz, null);
  assert.equal(parsePdokStats(buurten, P.lon, P.lat).avgWoz, 275000);
});

test('CBS verkoopprijzen: per jaar, oplopend, lege jaren vallen weg', () => {
  const s = parseSalePrices({ value: [
    { RegioS: 'GM0014', Perioden: '2025JJ00', GemiddeldeVerkoopprijs_1: 396626 },
    { RegioS: 'GM0014', Perioden: '2023JJ00', GemiddeldeVerkoopprijs_1: 349931 },
    { RegioS: 'GM0014', Perioden: '2024JJ00', GemiddeldeVerkoopprijs_1: 373411 },
    { RegioS: 'GM0014', Perioden: '2026JJ00', GemiddeldeVerkoopprijs_1: null },
  ] });
  assert.deepEqual(s.map((r) => r.year), [2023, 2024, 2025]);
  assert.equal(s[2].value, 396626);
});

test('kadastraal perceel', () => {
  const body = { features: [
    { properties: { kadastrale_gemeente_waarde: 'Groningen', sectie: 'I', perceelnummer: 3429, kadastrale_grootte_waarde: 176, soort_grootte_waarde: 'Vastgesteld' }, geometry: { type: 'Polygon', coordinates: square(0, 0, 1) } },
    { properties: { kadastrale_gemeente_waarde: 'Groningen', sectie: 'I', perceelnummer: 2752, kadastrale_grootte_waarde: 251, soort_grootte_waarde: 'Vastgesteld' }, geometry: { type: 'Polygon', coordinates: square(6.56, 53.21, 0.01) } },
  ] };
  assert.deepEqual(parseParcel(body, P.lon, P.lat), { designation: 'Groningen I 2752', sizeM2: 251, sizeType: 'Vastgesteld' });
  assert.equal(parseParcel({ features: [] }, 0, 0), null);
});

test('BAG levert de coördinaat mee; RD-coördinaten worden niet als lon/lat gelezen', () => {
  assert.deepEqual(pointOf({ type: 'Point', coordinates: [6.561659, 53.213588] }), { lon: 6.561659, lat: 53.213588 });
  assert.deepEqual(pointOf({ type: 'Point', coordinates: [233000, 582000] }), {});
  const [c] = parseVerblijfsobjecten({ features: [{ properties: { identificatie: '1', huisnummer: 1, status: 'Verblijfsobject in gebruik' }, geometry: { type: 'Point', coordinates: [6.5616, 53.2136] } }] });
  assert.equal(c.lat, 53.2136);
});

test('fetchLocation: een bron die faalt, wordt gemeld en de rest blijft staan', async () => {
  const orig = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    const u = String(url);
    const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
    if (u.includes('/collections/buurten/')) return ok(buurten);
    if (u.includes('86165NED') && u.includes("'BU")) return ok({ value: [{ GemiddeldeWOZWaardeVanWoningen_39: 275, Woningvoorraad_35: 4090, PercentageEengezinswoning_40: 8, PercentageMeergezinswoning_45: 92, Koopwoningen_47: 12 }] });
    if (u.includes('86165NED')) return ok({ value: [{ GemiddeldeWOZWaardeVanWoningen_39: 300 }] });
    if (u.includes('83625NED')) return ok({ value: [{ Perioden: '2024JJ00', GemiddeldeVerkoopprijs_1: 373411 }, { Perioden: '2025JJ00', GemiddeldeVerkoopprijs_1: 396626 }] });
    if (u.includes('brk-kadastrale-kaart')) return { ok: false, status: 503, json: async () => ({}) };
    if (u.includes('gemeentegebied')) return ok({ features: [{ properties: { ligt_in_provincie_code: '20', ligt_in_provincie_naam: 'Groningen' }, geometry: null }] });
    if (u.includes('85792NED')) {
      assert.ok(u.includes("'PV20'") || u.includes('%27PV20%27'));
      return ok({ value: [{ Perioden: '2026KW03', PrijsindexVerkoopprijzen_1: 170.9 }, { Perioden: '2026JJ00', PrijsindexVerkoopprijzen_1: 168 }, { Perioden: '2026KW02', PrijsindexVerkoopprijzen_1: 169.9 }] });
    }
    throw new Error('onverwachte url ' + u);
  }) as typeof fetch;
  try {
    const { location, failed } = await fetchLocation(P.lon, P.lat);
    assert.deepEqual(failed, ['Kadastrale kaart']);
    assert.equal(location.buurt?.code, 'BU00140001');
    assert.equal(location.buurtStats?.avgWoz, 275000);
    assert.equal(location.municipalityStats?.avgWoz, 300000);
    assert.equal(location.municipalityStats?.avgSalePrice.at(-1)?.value, 396626);
    assert.equal(location.parcel, undefined);
    assert.deepEqual(location.sources.map((s) => s.id), ['buurt', 'kwb', 'kwb-gemeente', 'prijzen', 'pbk']);
    assert.deepEqual(location.province, { code: 'PV20', name: 'Groningen' });
    assert.deepEqual(location.priceIndex?.points.map((p) => p.period), ['2026KW02', '2026KW03']);
    assert.ok(location.sources.every((s) => s.license && s.url && s.retrievedOn));
  } finally {
    globalThis.fetch = orig;
  }
});
