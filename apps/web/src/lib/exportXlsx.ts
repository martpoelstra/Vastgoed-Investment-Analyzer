// Excel-export van een project: kostenoverzicht met BAR/NAR, cashflows per jaar en per maand, kerncijfers.
// De opbouw gebruikt formules, zodat je in Excel verder kunt rekenen; blauwe cellen zijn invoer.
import type { AnalysisResult } from '../../../../packages/calc-core/src/index.ts';
import { cashflowTable, costOverview, vatRegime, type CashflowRow, type CostLine } from '../../../../packages/calc-core/src/index.ts';
import { buildXlsx, ref, type Cell, type Sheet } from './xlsx.ts';

const T = (v: string, s: Cell['s'] = 'text'): Cell => ({ v, s });
const N = (v: number, s: Cell['s'] = 'eur'): Cell => ({ v: Math.round(v * 100) / 100, s });
const F = (f: string, s: Cell['s'] = 'eur'): Cell => ({ f, s });

function costSheet(r: AnalysisResult): Sheet {
  const o = costOverview(r);
  const p = r.input;
  const rows: Array<Array<Cell | null>> = [];
  const row = () => rows.length + 1; // rijnummer van de volgende rij
  rows.push([T(p.name, 'title')]);
  rows.push([T(`Btw: ${o.vatReason}`, 'note')]);
  rows.push([T('Woonoppervlakte (m²)'), { v: o.area ?? '', s: 'num' }]);
  const AREA = '$B$3';
  rows.push([T('Blauwe cellen zijn invoer; zwarte cellen zijn formules. "Btw terug" = ja als je de btw mag aftrekken.', 'note')]);
  rows.push([]);
  rows.push(['Post', 'Excl. btw', 'Btw-tarief', 'Btw', 'Incl. btw', 'Btw terug', 'Kosten voor jou', 'Per m²', '% van koopsom', 'Toelichting'].map((h) => T(h, 'header')));
  const headerRow = row() - 1;

  let KOOPSOM = '';
  const subtotal: Record<string, string> = {};
  const sectionRange: Record<string, [number, number]> = {};

  const costRow = (l: CostLine, isSale = false) => {
    const n = row();
    const g = isSale ? F(`B${n}`) : F(`IF(F${n}="ja",B${n},E${n})`);
    rows.push([
      T(l.label),
      N(l.net, 'eurInput'),
      l.vatRate !== null ? { v: l.vatRate, s: 'pctInput' } : { s: 'pctInput' },
      F(`B${n}*C${n}`),
      F(`B${n}+D${n}`),
      T(isSale ? (l.vat ? 'afdragen' : '') : l.vatRate === null ? '' : l.vatDeductible ? 'ja' : 'nee'),
      g,
      F(`IF(${AREA}>0,G${n}/${AREA},0)`),
      KOOPSOM ? F(`IF(${KOOPSOM}<>0,G${n}/${KOOPSOM},0)`, 'pct') : { s: 'pct' },
      T(l.note ?? '', 'note'),
    ]);
    return n;
  };

  for (const s of o.sections) {
    if (s.id === 'exploitatie' || s.id === 'verkoop') continue;
    rows.push([T(s.title, 'section')]);
    const first = row();
    if (s.lines.length === 0) rows.push([T('(geen posten)', 'note')]);
    s.lines.forEach((l, i) => {
      const n = costRow(l);
      if (s.id === 'aankoop' && i === 0) {
        KOOPSOM = `$B$${n}`;
        rows[n - 1][8] = F(`IF(${KOOPSOM}<>0,G${n}/${KOOPSOM},0)`, 'pct');
      }
    });
    const last = row() - 1;
    const n = row();
    rows.push([T(`Subtotaal ${s.title.toLowerCase()}`, 'bold'), F(`SUM(B${first}:B${last})`, 'eurBold'), null, F(`SUM(D${first}:D${last})`, 'eurBold'), F(`SUM(E${first}:E${last})`, 'eurBold'), null, F(`SUM(G${first}:G${last})`, 'eurBold'), F(`IF(${AREA}>0,G${n}/${AREA},0)`, 'eurBold'), F(`IF(${KOOPSOM}<>0,G${n}/${KOOPSOM},0)`, 'pctBold')]);
    subtotal[s.id] = `G${n}`;
    sectionRange[s.id] = [first, last];
    rows.push([]);
  }

  rows.push([T('Totalen', 'section')]);
  const allIn = row();
  rows.push([T('Aankoop + verbouwing', 'bold'), null, null, null, null, null, F(`${subtotal.aankoop}+${subtotal.verbouwing}`, 'eurBold'), F(`IF(${AREA}>0,G${allIn}/${AREA},0)`, 'eurBold'), null, T('Basis voor NAR op totale investering', 'note')]);
  const tot = row();
  rows.push([T('Totale investering (incl. financieringskosten)', 'bold'), null, null, null, null, null, F(`G${allIn}+${subtotal.financiering}`, 'eurBold'), F(`IF(${AREA}>0,G${tot}/${AREA},0)`, 'eurBold')]);
  const [a1, a2] = sectionRange.aankoop;
  const [v1, v2] = sectionRange.verbouwing;
  rows.push([T('Btw die je voorschiet en terugkrijgt'), null, null, null, null, null, F(`SUMIF(F${a1}:F${a2},"ja",D${a1}:D${a2})+SUMIF(F${v1}:F${v2},"ja",D${v1}:D${v2})`), null, null, T('Moet je eerst kunnen betalen', 'note')]);
  rows.push([T('Btw in je kosten die je niet terugkrijgt'), null, null, null, null, null, F(`SUMIF(F${a1}:F${a2},"nee",D${a1}:D${a2})+SUMIF(F${v1}:F${v2},"nee",D${v1}:D${v2})`)]);
  rows.push([]);

  const expl = o.sections.find((s) => s.id === 'exploitatie');
  if (expl && o.exploitation) {
    rows.push([T('Exploitatie per jaar (jaar 1)', 'section')]);
    const huur = row();
    rows.push([T('Brutohuur per jaar'), N(o.exploitation.grossRent, 'eurInput'), null, null, null, null, F(`B${huur}`), F(`IF(${AREA}>0,G${huur}/${AREA},0)`), null, T(`${(r.input.rent?.monthlyRent ?? 0).toLocaleString('nl-NL')} per maand x 12`, 'note')]);
    const leeg = row();
    rows.push([T('Leegstand en huurderving'), null, { v: r.input.rent?.vacancyRate ?? 0, s: 'pctInput' }, null, null, null, F(`-G${huur}*C${leeg}`)]);
    const first = row();
    expl.lines.forEach((l) => costRow(l));
    const last = row() - 1;
    const kosten = row();
    rows.push([T('Exploitatiekosten', 'bold'), F(`SUM(B${first}:B${last})`, 'eurBold'), null, F(`SUM(D${first}:D${last})`, 'eurBold'), F(`SUM(E${first}:E${last})`, 'eurBold'), null, F(`SUM(G${first}:G${last})`, 'eurBold')]);
    const noi = row();
    rows.push([T('Netto huuropbrengst (NOI)', 'bold'), null, null, null, null, null, F(`G${huur}+G${leeg}-G${kosten}`, 'eurBold'), F(`IF(${AREA}>0,G${noi}/${AREA},0)`, 'eurBold')]);
    rows.push([]);
    rows.push([T('Rendement', 'section')]);
    rows.push([T('BAR (bruto aanvangsrendement)', 'bold'), null, null, null, null, null, F(`IF(${KOOPSOM}<>0,G${huur}/${KOOPSOM},0)`, 'pctBold'), null, null, T('jaarhuur / koopsom', 'note')]);
    rows.push([T('BAR op aankoop incl. kosten'), null, null, null, null, null, F(`G${huur}/${subtotal.aankoop}`, 'pct'), null, null, T('jaarhuur / (koopsom + overdrachtsbelasting + aankoopkosten)', 'note')]);
    rows.push([T('NAR op aankoop', 'bold'), null, null, null, null, null, F(`G${noi}/${subtotal.aankoop}`, 'pctBold'), null, null, T('NOI / (koopsom + overdrachtsbelasting + aankoopkosten)', 'note')]);
    rows.push([T('NAR op totale investering', 'bold'), null, null, null, null, null, F(`G${noi}/G${allIn}`, 'pctBold'), null, null, T('NOI / (aankoop + verbouwing)', 'note')]);
    rows.push([]);
  }

  const sale = o.sections.find((s) => s.id === 'verkoop');
  if (sale) {
    rows.push([T(sale.title, 'section')]);
    const first = row();
    sale.lines.forEach((l) => costRow(l, true));
    const last = row() - 1;
    rows.push([T('Netto verkoopopbrengst (voor aflossing lening)', 'bold'), null, null, null, null, null, F(`SUM(G${first}:G${last})`, 'eurBold')]);
  }
  void headerRow;
  return { name: 'Kostenoverzicht', rows, cols: [44, 13, 10, 12, 13, 10, 15, 11, 12, 48], freeze: { row: 7, col: 1 } };
}

const CF_HEAD = ['Periode', 'Huur', 'Leegstand', 'Exploitatiekosten', 'Rente', 'Aflossing', 'Aankoop', 'Verbouwing', 'Lening ontvangen', 'Btw terug', 'Verkoop (na aflossing en kosten)', 'Btw op verkoop', 'Btw herziening', 'Belasting', 'Cashflow', 'Cumulatief', 'Eigen geld erin'];
const CF_KEYS: Array<keyof CashflowRow> = ['rent', 'vacancy', 'operatingCosts', 'interest', 'principalRepaid', 'acquisition', 'investments', 'loanDrawdown', 'vatRefund', 'sale', 'vatOnSale', 'vatRevision', 'tax'];

function cashflowSheet(name: string, data: CashflowRow[]): Sheet {
  const rows: Array<Array<Cell | null>> = [CF_HEAD.map((h) => T(h, 'header'))];
  data.forEach((d, i) => {
    const n = i + 2;
    rows.push([
      T(d.label),
      ...CF_KEYS.map((k) => N(d[k] as number)),
      F(`B${n}-C${n}-D${n}-E${n}-F${n}-G${n}-H${n}+I${n}+J${n}+K${n}-L${n}-M${n}-N${n}`),
      F(i === 0 ? `O${n}` : `P${n - 1}+O${n}`),
      F(`MAX(0,-P${n})`),
    ]);
  });
  const last = data.length + 1;
  rows.push([T('Totaal', 'bold'), ...Array.from({ length: 14 }, (_, i) => F(`SUM(${ref(i + 1, 2)}:${ref(i + 1, last)})`, 'eurBold')), null, F(`MAX(Q2:Q${last})`, 'eurBold')]);
  rows.push([T('Uitgaven staan als positieve bedragen in hun eigen kolom; Cashflow = huur - leegstand - kosten - rente - aflossing - aankoop - verbouwing + lening + btw terug + verkoop - btw op verkoop - btw herziening - belasting.', 'note')]);
  return { name, rows, cols: [18, ...Array(16).fill(13)], freeze: { row: 2, col: 1 } };
}

function keySheet(r: AnalysisResult, months: number): Sheet {
  const m = r.metrics;
  const regime = vatRegime(r.input);
  const rows: Array<Array<Cell | null>> = [[T('Kerncijfers', 'title')], []];
  const add = (label: string, cell: Cell, note = '') => rows.push([T(label), cell, T(note, 'note')]);
  add('Strategie', T(r.input.strategy === 'buy_hold' ? 'Kopen en verhuren' : 'Kopen, verbouwen, verkopen'));
  add('Structuur', T(r.input.structure === 'bv' ? 'BV (Vpb + box 2)' : 'Privé (box 3)'));
  add('Btw aftrekbaar', T(regime.deductible ? 'ja' : 'nee'), regime.reason);
  add('Levering', T(r.input.deliveryDate));
  add('Looptijd (maanden)', { v: r.input.exit.holdingMonths, s: 'num' });
  add('Totale investering', N(m.totalInvestment));
  add('Benodigd eigen vermogen', N(m.requiredEquity), m.vatPrefinanced > 0 ? 'inclusief voorgeschoten btw' : '');
  add('Btw voorgeschoten', N(m.vatPrefinanced));
  add('Btw in kosten (niet terug)', N(m.vatNonDeductible));
  if (r.input.propertyKind === 'niet_woning') add('Soort vastgoed', T(r.input.commercialType ?? 'bedrijfsvastgoed'));
  if (m.walt !== null) add('WALT (jaren)', { v: Math.round(m.walt * 10) / 10, s: 'num' }, 'resterende looptijd huurcontract bij aankoop');
  if (m.vatRevisionOnSale > 0) add('Btw-herziening bij verkoop', N(m.vatRevisionOnSale), 'indicatief');
  add('Verkoopprijs', N(m.salePrice));
  add('Totale belasting', N(m.totalTax));
  add('Winst na belasting', F(`'Cashflow per maand'!O${months + 2}`, 'eurBold'), 'som van de maandcashflows');
  add('IRR per jaar', F(`(1+IRR('Cashflow per maand'!O2:O${months + 1},0.01))^12-1`, 'pctBold'), `app: ${m.irr === null ? '–' : (m.irr * 100).toFixed(2) + '%'}`);
  if (m.bar !== null) add('BAR', { v: m.bar, s: 'pct' });
  if (m.nar !== null) add('NAR op aankoop', { v: m.nar, s: 'pct' });
  if (m.narAllIn !== null) add('NAR op totale investering', { v: m.narAllIn, s: 'pct' });
  if (m.dscr !== null) add('DSCR', { v: m.dscr, s: 'num' });
  rows.push([]);
  rows.push([T('Waarschuwingen', 'section')]);
  for (const w of r.warnings) rows.push([T(w.severity), T(w.message)]);
  rows.push([]);
  rows.push([T(`Rekenkern ${r.engineVersion}. Geen fiscaal of juridisch advies.`, 'note')]);
  return { name: 'Kerncijfers', rows, cols: [32, 18, 90] };
}

export function projectWorkbook(r: AnalysisResult): Uint8Array {
  const monthly = cashflowTable(r, 'month');
  return buildXlsx([
    costSheet(r),
    cashflowSheet('Cashflow per jaar', cashflowTable(r, 'year')),
    cashflowSheet('Cashflow per maand', monthly),
    keySheet(r, monthly.length),
  ]);
}

export function downloadWorkbook(r: AnalysisResult) {
  const bytes = projectWorkbook(r);
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${r.input.name.replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'project'}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
