import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, normalizeInput } from '../src/analyze.ts';
import { splitVat, vatRegime, refundMonth } from '../src/vat.ts';
import { costOverview, cashflowTable } from '../src/overview.ts';
import type { ProjectInput } from '../src/types.ts';
import { loadLibrary, G1, G6 } from './fixtures.ts';

const lib = loadLibrary();
const close = (a: number, b: number, eps = 0.01) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('btw splitsen: exclusief en inclusief', () => {
  assert.deepEqual(splitVat(1000, 0.21, true), { net: 1000, vat: 210, gross: 1210 });
  const s = splitVat(1210, 0.21, false);
  close(s.net, 1000);
  close(s.vat, 210);
  assert.deepEqual(splitVat(500, undefined, true), { net: 500, vat: 0, gross: 500 });
});

test('btw-regime hangt af van de activiteit, niet van privé of BV', () => {
  assert.equal(vatRegime({ ...G1, structure: 'bv' }).deductible, false);
  assert.equal(vatRegime(G6).deductible, false);
  assert.equal(vatRegime({ ...G6, structure: 'bv' }).deductible, false);
  assert.equal(vatRegime({ ...G6, structure: 'bv', vat: { newBuildSale: true } }).taxedSale, true);
  assert.equal(vatRegime({ ...G1, propertyKind: 'niet_woning', vat: { optedTaxedRent: true } }).deductible, true);
  // optie belaste verhuur kan niet bij een woning
  assert.equal(vatRegime({ ...G1, vat: { optedTaxedRent: true } }).deductible, false);
});

test('teruggaafmaand: einde kwartaal plus wachttijd', () => {
  // levering juni: maand 0 = juni (einde Q2), teruggaaf 2 maanden later
  assert.equal(refundMonth('2026-06-01', 0, 2), 2);
  // maand 1 = juli: kwartaal eindigt september (maand 3), plus 2 = 5
  assert.equal(refundMonth('2026-06-01', 1, 2), 5);
});

const reno: ProjectInput = {
  ...G6,
  structure: 'bv',
  investments: [
    { name: 'Keuken en badkamer', amount: 20000, month: 1, taxTreatment: 'activeren', vatRate: 0.21, exclVat: true },
    { name: 'Schilderwerk', amount: 5000, month: 2, taxTreatment: 'activeren', vatRate: 0.09, exclVat: true },
  ],
  tax: { bvAnnualCosts: 0 },
};

test('BV verbouwen en verkopen bestaande woning: btw is kosten', () => {
  const r = analyze(reno, lib);
  const btw = 20000 * 0.21 + 5000 * 0.09;
  close(r.metrics.vatNonDeductible, btw);
  assert.equal(r.metrics.vatPrefinanced, 0);
  close(r.months[1].investments, 24200);
  assert.equal(r.months.reduce((s, x) => s + x.vatRefund, 0), 0);
  const base = analyze({ ...reno, investments: reno.investments.map((c) => ({ ...c, vatRate: undefined, exclVat: undefined })) }, lib);
  close(base.metrics.totalInvestment + btw, r.metrics.totalInvestment);
  assert.ok(r.warnings.some((w) => w.code === 'btw_9_controle'));
});

test('BV met fiscale nieuwbouw: btw terug, verkoop belast', () => {
  const p: ProjectInput = { ...reno, vat: { newBuildSale: true } };
  const r = analyze(p, lib);
  const btw = 20000 * 0.21 + 5000 * 0.09;
  close(r.metrics.vatPrefinanced, btw);
  close(r.months.reduce((s, x) => s + x.vatRefund, 0), btw);
  // levering juni: maand 1 (juli) en 2 (aug) -> teruggaaf in maand 5
  close(r.months[5].vatRefund, btw);
  const saleVat = 375000 - 375000 / 1.21;
  close(r.months[12].vatOnSale, saleVat);
  // investering zonder btw
  const plain = analyze({ ...reno, investments: reno.investments.map((c) => ({ ...c, vatRate: undefined, exclVat: undefined })) }, lib);
  close(r.metrics.totalInvestment, plain.metrics.totalInvestment);
  assert.ok(r.warnings.some((w) => w.code === 'btw_nieuwbouw_toetsen'));
  // eigen vermogen: voorgeschoten btw komt erbij
  close(r.metrics.requiredEquity, plain.metrics.requiredEquity + btw);
});

test('verbouwing per m² met btw en onvoorzien per btw-groep', () => {
  const p = normalizeInput({ ...G6, livingAreaM2: 100, investmentPerM2: 500, investmentVat: { rate: 0.21, exclVat: true }, investmentContingencyPct: 0.1, investments: [{ name: 'Schilder', amount: 1000, month: 1, taxTreatment: 'activeren', vatRate: 0.09, exclVat: true }] });
  const o = p.investments.filter((c) => /Onvoorzien/.test(c.name));
  assert.equal(o.length, 2);
  assert.deepEqual(o.map((c) => [c.amount, c.vatRate]).sort(), [[100, 0.09], [5000, 0.21]]);
  assert.equal(normalizeInput(p).investments.length, p.investments.length); // idempotent
});

test('9% bij nieuwbouw of niet-woning geeft waarschuwing', () => {
  const r = analyze({ ...reno, buildYear: 2026 }, lib);
  assert.ok(r.warnings.some((w) => w.code === 'btw_9_niet_van_toepassing'));
});

test('kostenoverzicht en NAR: NAR op aankoop gelijk aan metrics, NAR all-in lager bij verbouwing', () => {
  const p: ProjectInput = { ...G1, investments: [{ name: 'Badkamer', amount: 10000, month: 1, taxTreatment: 'activeren', vatRate: 0.21, exclVat: true }] };
  const r = analyze(p, lib);
  const o = costOverview(r);
  const nar = o.returns.find((x) => x.id === 'nar')!;
  close(nar.value!, r.metrics.nar!, 1e-9);
  const allIn = o.returns.find((x) => x.id === 'nar_allin')!;
  close(allIn.value!, r.metrics.narAllIn!, 1e-9);
  assert.ok(allIn.value! < nar.value!);
  close(o.sections.find((s) => s.id === 'verbouwing')!.total.cost, 12100);
  close(o.investmentAllIn + o.sections.find((s) => s.id === 'financiering')!.total.cost, r.metrics.totalInvestment);
  const bar = o.returns.find((x) => x.id === 'bar')!;
  close(bar.value!, r.metrics.bar!, 1e-9);
});

test('cashflowtabel: maand en jaar tellen op tot hetzelfde', () => {
  const r = analyze({ ...reno, vat: { newBuildSale: true } }, lib);
  const mo = cashflowTable(r, 'month');
  const yr = cashflowTable(r, 'year');
  assert.equal(mo.length, r.months.length);
  close(mo.at(-1)!.cumulative, r.metrics.totalProfitAfterTax);
  close(yr.at(-1)!.cumulative, r.metrics.totalProfitAfterTax);
  close(yr.reduce((s, x) => s + x.vatRefund, 0), mo.reduce((s, x) => s + x.vatRefund, 0));
  assert.deepEqual(yr.map((x) => x.period), ['2026', '2027']);
});
