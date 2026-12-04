import { test } from 'node:test';
import assert from 'node:assert/strict';
import { annuityPayment, irrMonthly, loanSchedule, npvMonthly } from '../src/finance.ts';
import { leegwaarderatio, box3ForfaitTax, twoBracketTax } from '../src/taxes.ts';
import { analyze } from '../src/analyze.ts';
import { runScenarios, maxPurchasePrice, sensitivity, priceVariant } from '../src/scenarios.ts';
import { loadLibrary, G1, G2, G3, G4, G5, G6, G7_above, G7_below } from './fixtures.ts';

const lib = loadLibrary();
const near = (a: number, b: number, tol: number, msg?: string) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} verwacht ${b}, kreeg ${a}`);

// ---------- Basisformules met bekende uitkomsten
test('annuiteit: EUR 100.000 tegen 5% over 30 jaar = EUR 536,82 per maand', () => {
  near(annuityPayment(100000, 0.05, 360), 536.82, 0.005);
});

test('lening: annuitair schema lost precies het volledige bedrag af', () => {
  const s = loanSchedule(185500, { annualRate: 0.05, termMonths: 360, repayment: 'annuitair' }, 360);
  near(s.reduce((a, r) => a + r.principal, 0), 185500, 0.01);
  near(s[359].balanceAfter, 0, 0.01);
});

test('lening: lineair lost elke maand hetzelfde af; aflossingsvrij alleen aan het eind', () => {
  const lin = loanSchedule(120000, { annualRate: 0.04, termMonths: 120, repayment: 'lineair' }, 120);
  near(lin[0].principal, 1000, 1e-9);
  near(lin[0].interest, 400, 1e-9);
  const af = loanSchedule(100000, { annualRate: 0.06, termMonths: 24, repayment: 'aflossingsvrij' }, 24);
  near(af[0].interest, 500, 1e-9);
  near(af[22].principal, 0, 1e-9);
  near(af[23].principal, 100000, 1e-9);
});

test('IRR: -100 nu en +110 na 12 maanden = 10% per jaar', () => {
  const cf = [-100, ...Array(11).fill(0), 110];
  near(irrMonthly(cf)!, 0.1, 1e-6);
  near(npvMonthly(cf, 0.1), 0, 1e-6);
});

test('schijventarief Vpb 2026: EUR 250.000 winst', () => {
  near(twoBracketTax(250000, 0.19, 200000, 0.258), 200000 * 0.19 + 50000 * 0.258, 1e-9);
});

// ---------- Box 3
test('leegwaarderatio: jaarhuur 4,0% van WOZ geeft 90% (voorbeeld Rabobank)', () => {
  const table = lib.context().table('box3.leegwaarderatio', '2026-01-01');
  assert.equal(leegwaarderatio(table, 32000, 800000), 0.9);
  assert.equal(leegwaarderatio(table, 1000, 800000), 0.73);
  assert.equal(leegwaarderatio(table, 50000, 800000), 1.0);
});

test('box 3 forfait 2026: verhuurde woning WOZ 800.000, waarde 720.000, geen spaargeld of schuld', () => {
  const r = box3ForfaitTax(lib.context(), 2026, { savings: 0, otherAssets: 720000, debts: 0 }, 1);
  near(r.detail.rendement, 43200, 1e-6);
  near(r.detail.grondslag, 720000 - 59357, 1e-6);
  near(r.tax, 0.36 * 43200 * (720000 - 59357) / 720000, 1e-6);
});

// ---------- Parameterbibliotheek
test('overdrachtsbelasting: 8% in 2026; 2027 standaard 8% met waarschuwing, met voorstellen 7%', () => {
  assert.equal(lib.context().num('ovb.woning_niet_hoofdverblijf', '2026-06-01'), 0.08);
  const ctx = lib.context();
  assert.equal(ctx.num('ovb.woning_niet_hoofdverblijf', '2027-01-15'), 0.08);
  assert.ok(ctx.extrapolated.has('ovb.woning_niet_hoofdverblijf'));
  assert.equal(lib.context({ includeProposals: true }).num('ovb.woning_niet_hoofdverblijf', '2027-01-15'), 0.07);
});

// ---------- Casus G1: samenhang
test('G1: kerncijfers en boekhoudkundige samenhang', () => {
  const r = analyze(G1, lib);
  const m = r.metrics;
  near(m.transferTax, 265000 * 0.08, 1e-6, 'overdrachtsbelasting');
  near(m.ltv!, 0.7, 1e-9, 'LTV');
  near(m.totalInvestment, 265000 + 21200 + 2700 + 2500, 1e-6, 'totale investering');
  near(m.requiredEquity, m.totalInvestment - 0.7 * 265000, 1e-6, 'eigen vermogen');
  // Onafhankelijke recompositie van de winst
  const opRows = r.months;
  const sum = (f: (x: (typeof opRows)[number]) => number) => opRows.reduce((s, x) => s + f(x), 0);
  const recomposed = sum((x) => x.rent - x.vacancy - x.operatingCosts - x.interest) - sum((x) => x.tax) + (m.salePrice - m.salePrice * 0.015 - 500) - 265000 - 21200 - 2700 - 2500;
  near(m.totalProfitAfterTax, recomposed, 0.01, 'winst = exploitatie - rente - belasting + verkoopsaldo - investering');
  // NPV bij IRR = 0
  near(npvMonthly(r.months.map((x) => x.equityCashflow), m.irr!), 0, 1, 'NPV bij IRR');
  // Box 3 elk jaar met peildatum binnen de looptijd: 2027 t/m 2036
  const box3Years = r.years.filter((y) => y.taxDetail.box3 !== undefined).map((y) => y.year);
  assert.deepEqual(box3Years, [2027, 2028, 2029, 2030, 2031, 2032, 2033, 2034, 2035, 2036]);
  // Geen opkoopbescherming (Ten Boer)
  assert.ok(!r.warnings.some((w) => w.code === 'opkoopbescherming'));
  // Elke gebruikte parameter heeft een bron
  assert.ok(r.usedParameters.length > 5 && r.usedParameters.every((u) => u.sourceUrl.startsWith('https://')));
});

test('G1: break-even huur geeft maandcashflow 0 voor belasting', () => {
  const r = analyze(G1, lib);
  const be = r.metrics.breakEvenMonthlyRent!;
  const r2 = analyze({ ...G1, rent: { ...G1.rent!, monthlyRent: be } }, lib, { skipBreakEven: true });
  near(r2.metrics.monthlyCashflowYear1BeforeTax, 0, 0.01);
});

test('G1: break-even verkoopprijs geeft winst na belasting 0', () => {
  const r = analyze(G1, lib);
  const be = r.metrics.breakEvenSalePrice!;
  const r2 = analyze({ ...G1, exit: { ...G1.exit, salePrice: be } }, lib, { skipBreakEven: true });
  near(r2.metrics.totalProfitAfterTax, 0, 5);
});

// ---------- G2 BV
test('G2 BV: Vpb en box 2 worden geheven; geen box 3', () => {
  const r = analyze(G2, lib);
  const vpbTotal = r.years.reduce((s, y) => s + (y.taxDetail.vpb ?? 0), 0);
  const box2 = r.years.reduce((s, y) => s + (y.taxDetail.box2 ?? 0), 0);
  assert.ok(vpbTotal > 0, 'Vpb > 0');
  assert.ok(box2 > 0, 'box 2 > 0');
  assert.ok(r.years.every((y) => y.taxDetail.box3 === undefined));
});

// ---------- G3 leveringsdatum
test('G3: levering 2027 met voorstel 7% scheelt precies 1% van de koopsom aan eigen vermogen', () => {
  const a = analyze(G1, lib).metrics.requiredEquity;
  const b = analyze(G3, lib, { includeProposals: true }).metrics.requiredEquity;
  near(a - b, 2650, 1e-6);
  const c = analyze(G3, lib); // zonder voorstellen: 8% doorgetrokken
  assert.ok(c.warnings.some((w) => w.code.startsWith('parameter_doorgetrokken:ovb')));
});

// ---------- G4 verduurzaming
test('G4: verduurzaming verhoogt eigen vermogen niet bij aankoop maar wel de totale investering', () => {
  const a = analyze(G1, lib).metrics;
  const b = analyze(G4, lib).metrics;
  near(b.totalInvestment - a.totalInvestment, 18000, 1e-6);
});

// ---------- G6 BRS
test('G6 Buy, Renovate & Sell: geen huur, een box 3-peildatum, waarschuwing box 1-risico', () => {
  const r = analyze(G6, lib);
  assert.equal(r.months.reduce((s, x) => s + x.rent, 0), 0);
  assert.deepEqual(r.years.filter((y) => y.taxDetail.box3 !== undefined).map((y) => y.year), [2027]);
  assert.equal(r.years.find((y) => y.year === 2027)!.taxDetail.box3_leegwaarderatio, 1);
  assert.ok(r.warnings.some((w) => w.code === 'resultaat_overige_werkzaamheden'));
  assert.ok(!r.warnings.some((w) => w.code === 'opkoopbescherming'), 'BRS valt niet onder verhuurverbod');
});

// ---------- G5 en G7 opkoopbescherming
test('G7: opkoopbescherming Groningen blokkeert bij WOZ 429.000, niet bij 431.000', () => {
  assert.ok(analyze(G7_below, lib).warnings.some((w) => w.code === 'opkoopbescherming' && w.severity === 'blokkerend'));
  assert.ok(!analyze(G7_above, lib).warnings.some((w) => w.code === 'opkoopbescherming'));
  assert.ok(!analyze(G5, lib).warnings.some((w) => w.code === 'opkoopbescherming'));
});

// ---------- Scenario's en gevoeligheid
test("scenario's: conservatief < realistisch < optimistisch (IRR)", () => {
  const s = runScenarios(G1, lib, undefined, { skipBreakEven: true });
  assert.ok(s.conservatief.metrics.irr! < s.realistisch.metrics.irr!);
  assert.ok(s.realistisch.metrics.irr! < s.optimistisch.metrics.irr!);
});

test('gevoeligheid: hogere rente verlaagt de maandcashflow', () => {
  const rows = sensitivity(G1, lib);
  const rente = rows.find((r) => r.variable === 'Rente')!;
  assert.ok(rente.cashflowLow < rente.cashflowHigh);
  assert.equal(rows.length, 5);
});

// ---------- G8 aankoopprijs terugrekenen
test('G8: maximale aankoopprijs voldoet aan alle eisen, EUR 500 meer niet', () => {
  const c = { maxEquity: 80000, minMonthlyCashflow: 150, minDscr: 1.2 };
  // G1 heeft bij de vraagprijs een negatieve cashflow; de calculator moet een lagere prijs vinden.
  const res = maxPurchasePrice(G1, lib, c);
  assert.ok(res.maxPrice !== null && res.binding !== null);
  const frozen = analyze(G1, lib).metrics.salePrice;
  const check = (price: number) => analyze(priceVariant(G1, price, frozen), lib, { skipBreakEven: true }).metrics;
  const ok = check(res.maxPrice!);
  assert.ok(ok.requiredEquity <= 80000 && ok.monthlyCashflowYear1AfterTax >= 150 - 0.01 && ok.dscr! >= 1.2 - 1e-9);
  const over = check(res.maxPrice! + 500);
  const fails = over.requiredEquity > 80000 || over.monthlyCashflowYear1AfterTax < 150 || over.dscr! < 1.2;
  assert.ok(fails, `prijs + 500 zou een eis moeten breken (bindend: ${res.binding})`);
});

// ---------- Huurregulering en energielabel
test('WWS: huur boven maximum bij middenhuur blokkeert; binnen grens alleen info', () => {
  const tooHigh = analyze({ ...G1, rent: { ...G1.rent!, monthlyRent: 1300, wwsPoints: 170 } }, lib, { skipBreakEven: true });
  assert.ok(tooHigh.warnings.some((w) => w.code === 'huur_boven_maximum' && w.severity === 'blokkerend'));
  const ok = analyze(G1, lib, { skipBreakEven: true });
  assert.ok(ok.warnings.some((w) => w.code === 'wws_midden'));
  const vrij = analyze({ ...G1, rent: { ...G1.rent!, monthlyRent: 1600, wwsPoints: 200 } }, lib, { skipBreakEven: true });
  assert.ok(!vrij.warnings.some((w) => w.code === 'huur_boven_maximum'));
});

test('energielabel: label F zonder verduurzaming waarschuwt, met verduurzaming alleen info', () => {
  const zonder = analyze({ ...G4, investments: [] }, lib, { skipBreakEven: true });
  assert.ok(zonder.warnings.some((w) => w.code === 'energielabel_2029' && w.severity === 'waarschuwing'));
  const met = analyze(G4, lib, { skipBreakEven: true });
  assert.ok(met.warnings.some((w) => w.code === 'energielabel_2029' && w.severity === 'info'));
});

test('gevoeligheid aankoopprijs: hogere prijs verlaagt cashflow (lening schaalt mee)', () => {
  const rows = sensitivity(G1, lib);
  const prijs = rows.find((r) => r.variable === 'Aankoopprijs')!;
  assert.ok(prijs.cashflowLow < prijs.cashflowHigh);
});

test('doorgetrokken parameters geven precies een samenvattende waarschuwing', () => {
  const r = analyze(G1, lib, { skipBreakEven: true });
  assert.equal(r.warnings.filter((w) => w.code.startsWith('parameter_doorgetrokken')).length, 1);
});
