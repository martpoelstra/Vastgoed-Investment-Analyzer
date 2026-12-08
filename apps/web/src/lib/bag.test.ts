// Tests voor het verwerken van BAG-antwoorden (vorm zoals de PDOK OGC API v2 ze teruggeeft).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatAddress, normalizePostcode, parsePand, parseVerblijfsobjecten, pandHrefOf } from './bag.ts';

const vbo = (props: Record<string, unknown>) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates: [6.56, 53.21] } });
const base = {
  identificatie: '0014010010984739', bronhouder_identificatie: '0014', openbare_ruimte_naam: 'Praediniussingel', huisnummer: 5,
  postcode: '9711AA', woonplaats_naam: 'Groningen', gebruiksdoel: 'woonfunctie', oppervlakte: 39,
  'pand.href': ['https://api.pdok.nl/kadaster/bag/ogc/v2/collections/pand/items/f52d0766-bc3c-5522-b720-9e3a3aa4a541'],
};

test('postcode wordt genormaliseerd', () => {
  assert.equal(normalizePostcode('9711 aa'), '9711AA');
  assert.equal(normalizePostcode('0711AA'), null);
  assert.equal(normalizePostcode('9711A'), null);
});

test('verblijfsobjecten: ingetrokken vallen af, gemeentecode en pandlink worden gelezen', () => {
  const body = {
    type: 'FeatureCollection',
    features: [
      vbo({ ...base, huisletter: 'c', toevoeging: '2', status: 'Verblijfsobject ingetrokken' }),
      vbo({ ...base, identificatie: '0014010000000002', huisletter: 'a', status: 'Verblijfsobject in gebruik' }),
      vbo({ ...base, identificatie: '0014010000000003', huisletter: 'b', status: 'Verblijfsobject in gebruik', oppervlakte: 52 }),
    ],
  };
  const list = parseVerblijfsobjecten(body);
  assert.equal(list.length, 2);
  assert.equal(list[0].houseLetter, 'a');
  assert.equal(list[1].livingAreaM2, 52);
  assert.equal(list[0].municipalityCode, 'GM0014');
  assert.ok(list[0].pandHref!.endsWith('/pand/items/f52d0766-bc3c-5522-b720-9e3a3aa4a541'));
  assert.equal(formatAddress(list[1]), 'Praediniussingel 5b, 9711 AA Groningen');
});

test('pandlink in andere vormen wordt ook herkend', () => {
  assert.equal(pandHrefOf({ pand: [{ href: 'x' }] }), 'x');
  assert.equal(pandHrefOf({ pand: { href: ['y'] } }), 'y');
  assert.equal(pandHrefOf({}), null);
});

test('pand: bouwjaar, status en aantal adressen', () => {
  const p = parsePand({ type: 'Feature', properties: { identificatie: '0014100010946099', bouwjaar: 1896, status: 'Pand in gebruik', aantal_verblijfsobjecten: 10 } });
  assert.deepEqual(p, { bouwjaar: 1896, status: 'Pand in gebruik', aantalVerblijfsobjecten: 10, identificatie: '0014100010946099' });
  const q = parsePand({ properties: { bouwjaar: '1975', 'verblijfsobject.href': ['a', 'b'] } });
  assert.equal(q.bouwjaar, 1975);
  assert.equal(q.aantalVerblijfsobjecten, 2);
});
