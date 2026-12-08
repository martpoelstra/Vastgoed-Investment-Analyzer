import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, normalizeInput } from '../src/analyze.ts';
import { assess } from '../src/assessment.ts';
import { loadLibrary, G1, G6, G7_below } from './fixtures.ts';

const lib = loadLibrary();
const near = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} verwacht ${b}, kreeg ${a}`);

test('m²: invoer per m² geeft dezelfde uitkomst als totaalbedragen', () => {
  const perM2 = { ...G1, livingAreaM2: 100, purchasePricePerM2: 2650, rent: { ...G1.rent!, rentPerM2PerMonth: 11.5 }, exit: { ...G1.exit, salePricePerM2: 3000 } };
  const totals = { ...G1, livingAreaM2: 100, purchasePrice: 265000, rent: { ...G1.rent!, monthlyRent: 1150 }, exit: { ...G1.exit, salePrice: 300000 } };
  const a = analyze(perM2, lib, { skipBreakEven: true }).metrics;
  const b = analyze(totals, lib, { skipBreakEven: true }).metrics;
  near(a.totalProfitAfterTax, b.totalProfitAfterTax, 1e-6);
  near(a.perM2!.purchase, 2650, 1e-9);
  near(a.perM2!.sale, 3000, 1e-9);
  near(a.perM2!.rentPerMonth!, 11.5, 1e-9);
});

test('m²: verbouwing per m² en onvoorzien worden posten; normaliseren is idempotent', () => {
  const p = { ...G6, livingAreaM2: 100, investments: [], investmentPerM2: 400, investmentContingencyPct: 0.1 };
  const n = normalizeInput(p);
  assert.deepEqual(n.investments.map((c) => [c.name, c.amount]), [['Verbouwing (per m²)', 40000], ['Onvoorzien', 4000]]);
  assert.deepEqual(normalizeInput(n), n);
});

test('toets G1: verhuur in Ten Boer met negatieve cashflow wordt niet zonder meer interessant', () => {
  const a = assess(G1, lib, { equityAvailable: 120000, minMonthlyCashflow: 0, targetIrr: 0.06 });
  const ids = a.checks.map((c) => c.id);
  for (const id of ['prijs_markt', 'marge', 'veiligheidsmarge', 'huur', 'bar', 'cashflow', 'dscr', 'stress', 'ltv', 'irr', 'eigen_vermogen', 'vertraging', 'regels', 'onderzoek']) assert.ok(ids.includes(id), id);
  assert.equal(a.checks.find((c) => c.id === 'cashflow')!.status, 'slecht');
  assert.notEqual(a.verdict.level, 'interessant');
  // biedadvies voldoet aan de eisen
  if (a.bid.maxPrice !== null) assert.ok(a.bid.maxPrice < G1.purchasePrice);
});

test('toets G7: opkoopbescherming leidt tot niet doen', () => {
  const a = assess(G7_below, lib, { equityAvailable: 200000 });
  assert.equal(a.verdict.level, 'niet_doen');
  assert.equal(a.checks.find((c) => c.id === 'regels')!.status, 'slecht');
});

test('toets G6 BRS: winst op kosten, onvoorzien ontbreekt, box 1-risico', () => {
  const a = assess(G6, lib, { equityAvailable: 120000 });
  const poc = a.checks.find((c) => c.id === 'winst_op_kosten')!;
  assert.ok(poc);
  assert.equal(a.checks.find((c) => c.id === 'onvoorzien')!.status, 'slecht');
  assert.ok(a.checks.some((c) => c.id === 'fiscaal'));
  assert.ok(!a.checks.some((c) => c.id === 'cashflow'));
});

test('toets: referentie per m² beoordeelt aankoopprijs t.o.v. markt', () => {
  const a = assess({ ...G1, livingAreaM2: 100, market: { salePricePerM2: 3000 } }, lib, {});
  const c = a.checks.find((x) => x.id === 'prijs_markt')!;
  assert.equal(c.status, 'goed'); // 2650 / 3000 = 88%
  const b = assess({ ...G1, livingAreaM2: 100, market: { salePricePerM2: 2400 } }, lib, {});
  assert.equal(b.checks.find((x) => x.id === 'prijs_markt')!.status, 'slecht'); // 110%
});

test('BAG: geen woonfunctie waarschuwt, pand met meerdere adressen zet VvE op de onderzoekslijst', () => {
  const address = { verblijfsobjectId: '0014010010984739', street: 'Praediniussingel', houseNumber: 5, postcode: '9711AA', city: 'Groningen', usage: 'kantoorfunctie', status: 'Verblijfsobject in gebruik', unitsInBuilding: 10, retrievedOn: '2026-12-08' };
  const a = assess({ ...G1, address }, lib, {});
  assert.ok(a.result.warnings.some((w) => w.code === 'bag_gebruiksdoel'));
  assert.equal(a.checks.find((c) => c.id === 'regels')!.status, 'let_op');
  assert.ok(a.checks.find((c) => c.id === 'onderzoek')!.items!.some((i) => i.startsWith('VvE')));
});
