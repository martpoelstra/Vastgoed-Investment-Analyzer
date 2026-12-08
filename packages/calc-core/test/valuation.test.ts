import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexFactor, quarterOf, valueGroup, valueProject, distanceM } from '../src/valuation.ts';
import { assess } from '../src/assessment.ts';
import type { Comparable, PriceIndexSeries } from '../src/types.ts';
import { loadLibrary, G1, G6 } from './fixtures.ts';

const lib = loadLibrary();
const ASOF = '2026-12-08';
const index: PriceIndexSeries = {
  regionCode: 'PV20', regionName: 'Groningen (PV)',
  points: [{ period: '2025KW01', value: 155.2 }, { period: '2025KW02', value: 157.5 }, { period: '2025KW03', value: 163.6 }, { period: '2025KW04', value: 163.7 }, { period: '2026KW01', value: 166.4 }, { period: '2026KW02', value: 169.9 }, { period: '2026KW03', value: 170.9 }],
  source: { id: 'pbk', name: 'CBS', url: '', license: 'CC BY 4.0', kind: 'statistiek', retrievedOn: ASOF, reliability: 'hoog' },
};
let n = 0;
const comp = (o: Partial<Comparable>): Comparable => ({
  id: String(++n), group: 'aankoop', price: 250000, priceType: 'verkocht', date: '2026-09-15', livingAreaM2: 100, buildYear: 1930,
  dwellingType: 'tussenwoning', condition: 'gedateerd', ...o,
});
const subject = { livingAreaM2: 100, buildYear: 1932, dwellingType: 'tussenwoning' as const, condition: 'gedateerd' as const };

test('kwartaal en indexfactor', () => {
  assert.equal(quarterOf('2025-08-14'), '2025KW03');
  assert.equal(quarterOf('2025-12-31'), '2025KW04');
  assert.equal(indexFactor(index, '2026-11-01').factor, 1); // nieuwer dan de laatste index
  assert.ok(Math.abs(indexFactor(index, '2025-02-10').factor! - 170.9 / 155.2) < 1e-12);
  assert.equal(indexFactor(index, '2024-05-01').factor, null);
  assert.ok(Math.abs(distanceM(6.56, 53.21, 6.57, 53.21) - 667) < 5);
});

test('alleen echt vergelijkbare woningen tellen mee, met reden voor de rest', () => {
  const comps = [
    comp({ price: 240000 }), comp({ price: 260000 }), comp({ price: 250000, livingAreaM2: 95 }),
    comp({ condition: 'gerenoveerd', price: 330000 }),
    comp({ dwellingType: 'vrijstaand', price: 400000 }),
    comp({ livingAreaM2: 160, price: 380000 }),
    comp({ buildYear: 1975 }),
    comp({ date: '2023-06-01' }),
    comp({ condition: undefined }),
    comp({ group: 'verkoop', condition: 'gerenoveerd', price: 340000 }),
  ];
  const g = valueGroup(subject, comps, 'aankoop', { asOf: ASOF, index });
  assert.equal(g.rows.length, 9); // verkoopgroep valt erbuiten
  assert.equal(g.used, 3);
  const reasons = g.rows.filter((r) => !r.included).map((r) => r.reasons[0]);
  assert.deepEqual(reasons, ['andere staat (gerenoveerd / instapklaar)', 'ander type (vrijstaand)', 'oppervlakte 160 m² wijkt meer dan 25% af', 'bouwjaar 1975 wijkt meer dan 15 jaar af', 'ouder dan 24 maanden', 'staat niet ingevuld']);
  // 3 woningen: laagste / mediaan / hoogste (2026KW03 = laatste index, factor 1)
  assert.deepEqual(g.perM2, { low: 2400, median: 2600, high: 2630 });
  assert.deepEqual(g.value, { voorzichtig: 240000, verwacht: 260000, optimistisch: 263000 });
  assert.equal(g.reliability, 'middel');
});

test('te weinig vergelijkbare woningen: geen waarde, wel uitleg', () => {
  const g = valueGroup(subject, [comp({}), comp({ condition: 'opknapper' })], 'aankoop', { asOf: ASOF });
  assert.equal(g.value, null);
  assert.equal(g.reliability, 'onvoldoende');
  assert.match(g.notes.join(' '), /1 van de minimaal 3/);
  const noType = valueGroup({ ...subject, dwellingType: undefined }, [comp({}), comp({}), comp({})], 'aankoop', { asOf: ASOF });
  assert.equal(noType.value, null);
  assert.match(noType.notes.join(' '), /Type van de woning ontbreekt/);
});

test('vraagprijzen: wel gebruikt, maar betrouwbaarheid laag', () => {
  const g = valueGroup(subject, [comp({ priceType: 'vraagprijs' }), comp({ priceType: 'vraagprijs' }), comp({})], 'aankoop', { asOf: ASOF });
  assert.equal(g.reliability, 'laag');
  assert.match(g.notes.join(' '), /vraagprijzen/i);
});

test('oudere verkoop wordt met de index naar nu gebracht', () => {
  const g = valueGroup(subject, [comp({ date: '2025-02-01', price: 200000 }), comp({}), comp({})], 'aankoop', { asOf: ASOF, index });
  const row = g.rows[0];
  assert.ok(Math.abs(row.adjustedPerM2! - 2000 * (170.9 / 155.2)) < 1e-9);
  assert.match(g.notes.join(' '), /prijsindex/);
});

test('project: aankoop- en verkoopgroep en de renovatiepremie', () => {
  const p = {
    ...G6, livingAreaM2: 100, buildYear: 1932, dwellingType: 'tussenwoning' as const, condition: 'opknapper' as const, conditionAfter: 'gerenoveerd' as const,
    comparables: [
      comp({ condition: 'opknapper', price: 220000 }), comp({ condition: 'opknapper', price: 230000 }), comp({ condition: 'opknapper', price: 225000 }),
      comp({ group: 'verkoop', condition: 'gerenoveerd', price: 320000 }), comp({ group: 'verkoop', condition: 'gerenoveerd', price: 330000 }), comp({ group: 'verkoop', condition: 'gerenoveerd', price: 310000 }),
    ],
  };
  const v = valueProject(p, ASOF);
  assert.equal(v.aankoop.value!.verwacht, 225000);
  assert.equal(v.verkoop.value!.verwacht, 320000);
  assert.deepEqual(v.renovationPremium, { perM2: 950, total: 95000 });
});

test('toets: marktreferentie uit vergelijkbare woningen, verkoopprijs boven de duurste is niet onderbouwd', () => {
  const comps = [comp({ condition: 'opknapper', price: 220000 }), comp({ condition: 'opknapper', price: 230000 }), comp({ condition: 'opknapper', price: 225000 }),
    comp({ group: 'verkoop', condition: 'gerenoveerd', price: 300000 }), comp({ group: 'verkoop', condition: 'gerenoveerd', price: 310000 }), comp({ group: 'verkoop', condition: 'gerenoveerd', price: 305000 })];
  const base = { ...G6, livingAreaM2: 100, buildYear: 1932, dwellingType: 'tussenwoning' as const, condition: 'opknapper' as const, conditionAfter: 'gerenoveerd' as const, comparables: comps };
  const a = assess({ ...base, exit: { ...base.exit, salePrice: 360000 } }, lib, {}, undefined, { asOf: ASOF });
  const market = a.checks.find((c) => c.id === 'prijs_markt')!;
  assert.match(market.explanation, /3 vergelijkbare woningen in staat "opknapper"/);
  const sale = a.checks.find((c) => c.id === 'verkoop_onderbouwd')!;
  assert.equal(sale.status, 'slecht');
  assert.equal(a.bid.marketLimit, Math.floor((225000 * 0.95) / 1000) * 1000);
  const ok = assess({ ...base, exit: { ...base.exit, salePrice: 300000 } }, lib, {}, undefined, { asOf: ASOF });
  assert.equal(ok.checks.find((c) => c.id === 'verkoop_onderbouwd')!.status, 'goed');
});

test('toets zonder vergelijkbare woningen blijft werken (onbekend)', () => {
  const a = assess(G1, lib, {}, undefined, { asOf: ASOF });
  assert.equal(a.checks.find((c) => c.id === 'prijs_markt')!.status === 'onbekend' || !!G1.market, true);
  assert.equal(a.bid.marketLimit, null);
});
