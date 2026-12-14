import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, leaseAt } from '../src/analyze.ts';
import { assess } from '../src/assessment.ts';
import { costOverview, cashflowTable } from '../src/overview.ts';
import { revisionAmount } from '../src/vat.ts';
import type { ProjectInput } from '../src/types.ts';
import { loadLibrary, G1 } from './fixtures.ts';

const lib = loadLibrary();
const close = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

// Kantoor in Groningen, levering 2026-06-01, contract tot eind mei 2029.
const OFFICE: ProjectInput = {
  ...G1,
  name: 'Kantoor test',
  propertyKind: 'niet_woning',
  commercialType: 'kantoor',
  energyLabel: 'B',
  purchasePrice: 400000,
  wozValue: 380000,
  livingAreaM2: 250,
  rent: { monthlyRent: 3000, startMonth: 1, vacancyRate: 0, annualIncrease: 0.03, lease: { contractEnd: '2029-05-31', rentFreeMonths: 3, reletVoidMonths: 6, reletCostMonths: 3, reletMonthlyRent: 2800, reletTermMonths: 60 } },
  loans: [{ name: 'Commerciële lening', type: 'overig', ltv: 0.6, annualRate: 0.055, termMonths: 120, repayment: 'lineair', costs: 3000 }],
  operatingCosts: [{ name: 'Onderhoud', annualAmount: 4000, indexation: 0.02 }, { name: 'Verzekering', annualAmount: 900 }, { name: 'OZB eigenaar', annualAmount: 1800 }],
};

test('niet-woning: 10,4% overdrachtsbelasting en geen wettelijke huurgrens', () => {
  const r = analyze(OFFICE, lib);
  close(r.metrics.transferTax, 400000 * 0.104);
  assert.ok(!r.warnings.some((w) => ['huurstijging_begrensd', 'wws_onbekend', 'opkoopbescherming'].includes(w.code)));
  // 3% indexatie wordt niet begrensd: jaar 2 (maand 13) = 3000 * 1,03
  close(r.months[13].rent, 3090);
});

test('huurcontract: huurvrije periode, einde contract, leegstand en herverhuur', () => {
  const r = analyze(OFFICE, lib);
  assert.equal(r.months[1].rent, 0);
  assert.equal(r.months[3].rent, 0);
  close(r.months[4].rent, 3000);
  // contract tot 2029-05-31 = maand 35 (2029-05); daarna 6 maanden leegstand (36-41), nieuw contract vanaf maand 42
  assert.ok(r.months[35].rent > 0);
  assert.equal(r.months[36].rent, 0);
  assert.equal(r.months[41].rent, 0);
  close(r.months[42].rent, 2800);
  assert.equal(leaseAt(r.input, 42).reletCost, 3 * 2800);
  close(r.months[42].operatingCosts - r.months[41].operatingCosts, 3 * 2800, 1);
  close(r.metrics.walt!, 35 / 12, 1e-9);
  assert.ok(r.warnings.some((w) => w.code === 'herverhuur'));
  assert.ok(r.warnings.some((w) => w.code === 'huurregime' && /230a/.test(w.message)));
});

test('box 3: bedrijfspand voor de volle WOZ-waarde (geen leegwaarderatio)', () => {
  const r = analyze(OFFICE, lib);
  const y = r.years.find((x) => x.year === 2027)!;
  close(y.taxDetail?.box3_waarde_woning ?? (y as unknown as { box3_waarde_woning: number }).box3_waarde_woning, 380000 * 1.02, 1);
});

test('kantoor met label D: blokkade; winkel is 290-ruimte', () => {
  const r = analyze({ ...OFFICE, energyLabel: 'D' }, lib);
  assert.equal(r.warnings.find((w) => w.code === 'kantoor_label')?.severity, 'blokkerend');
  const a = assess({ ...OFFICE, energyLabel: 'D' }, lib);
  assert.equal(a.checks.find((c) => c.id === 'regels')!.status, 'slecht');
  const shop = analyze({ ...OFFICE, commercialType: 'winkel', energyLabel: 'G' }, lib);
  assert.ok(!shop.warnings.some((w) => w.code === 'kantoor_label'));
  assert.ok(shop.warnings.some((w) => w.code === 'huurregime' && /290/.test(w.message)));
});

test('toets: WALT en strengere bankeisen voor commercieel', () => {
  const a = assess(OFFICE, lib);
  const walt = a.checks.find((c) => c.id === 'walt')!;
  assert.equal(walt.status, 'let_op'); // 2,9 jaar
  const ltv = a.checks.find((c) => c.id === 'ltv')!;
  assert.match(ltv.explanation + ltv.value, /%/);
  assert.ok(!a.checks.some((c) => /WWS/.test(c.label)));
  const woning = assess(G1, lib);
  assert.ok(!woning.checks.some((c) => c.id === 'walt'));
});

test('btw: koop nieuw pand met btw en verhuur met btw', () => {
  const p: ProjectInput = { ...OFFICE, structure: 'bv', tax: { bvAnnualCosts: 0 }, vat: { optedTaxedRent: true, purchaseTaxed: true } };
  const r = analyze(p, lib);
  assert.equal(r.metrics.transferTax, 0);
  close(r.metrics.purchaseVat, 84000);
  close(r.months[0].acquisition - r.months[0].loanDrawdown * 0, 400000 + 84000 + 3000 + 2700, 1);
  close(r.months.reduce((s, x) => s + x.vatRefund, 0), 84000);
  assert.ok(r.warnings.some((w) => w.code === 'btw_koop_samenloop'));
  // verkoop na 10 jaar (2036): herzieningsperiode 2026-2035 is voorbij
  assert.equal(r.metrics.vatRevisionOnSale, 0);
});

test('btw-herziening bij verkoop zonder btw binnen 10 jaar; optie belaste levering voorkomt dat', () => {
  const base: ProjectInput = { ...OFFICE, structure: 'bv', tax: { bvAnnualCosts: 0 }, vat: { optedTaxedRent: true, purchaseTaxed: true }, exit: { ...OFFICE.exit, holdingMonths: 36 } };
  const r = analyze(base, lib);
  // levering 2026, verkoop 2029: jaren 2030-2035 = 6/10 van 84.000
  close(r.metrics.vatRevisionOnSale, 84000 * 0.6);
  close(r.months[36].vatRevision, 84000 * 0.6);
  assert.ok(r.warnings.some((w) => w.code === 'btw_herziening_verkoop'));
  const opt = analyze({ ...base, vat: { ...base.vat, saleOptTaxed: true } }, lib);
  assert.equal(opt.metrics.vatRevisionOnSale, 0);
  // optie belaste levering: prijs exclusief btw, koper betaalt btw erbovenop; netto gelijk
  close(opt.months[36].vatOnSale, opt.metrics.salePrice * 0.21, 1);
  close(opt.metrics.totalProfitAfterTax - r.metrics.totalProfitAfterTax > 0 ? 1 : 0, 1);
  const o = costOverview(r);
  assert.ok(o.sections.find((s) => s.id === 'verkoop')!.lines.some((l) => /Herziening/.test(l.label)));
  assert.equal(o.vatRevisionRisk[0].year, 2027);
  close(o.vatRevisionRisk[0].repay, 84000 * 0.9);
  close(cashflowTable(r, 'year').reduce((s, x) => s + x.vatRevision, 0), 84000 * 0.6);
});

test('herziening: verbouwing vanaf € 30.000 heeft 5 jaar, kleinere posten niet', () => {
  const p: ProjectInput = { ...OFFICE, vat: { optedTaxedRent: true }, investments: [
    { name: 'Installaties', amount: 50000, month: 2, taxTreatment: 'activeren', vatRate: 0.21, exclVat: true },
    { name: 'Schilderwerk', amount: 10000, month: 2, taxTreatment: 'activeren', vatRate: 0.21, exclVat: true },
  ] };
  const r = analyze(p, lib);
  assert.deepEqual(r.vatRevisionItems.map((i) => [i.label, i.periodYears, i.startYear]), [['Installaties', 5, 2026]]);
  close(revisionAmount(r.vatRevisionItems, 2028, true), 10500 * 3 / 5);
});
