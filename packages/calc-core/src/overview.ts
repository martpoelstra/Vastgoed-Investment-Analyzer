// Kostenoverzicht (zoals een Excel-begroting) en cashflowtabellen, afgeleid uit een AnalysisResult.
// Alles hier is presentatie: de bedragen komen uit dezelfde rekenregels als analyze().
import type { AnalysisResult, CostItem, OperatingCost } from './types.ts';
import { revisionAmount, splitVat, vatRegime } from './vat.ts';

export interface CostLine {
  label: string;
  /** Bedrag exclusief btw. */
  net: number;
  vat: number;
  gross: number;
  /** Btw-tarief, of null als niet uitgesplitst/geen btw. */
  vatRate: number | null;
  vatDeductible: boolean;
  /** Wat de post jou uiteindelijk kost (gross, of net als btw aftrekbaar is). */
  cost: number;
  note?: string;
}

export interface CostSection {
  id: 'aankoop' | 'verbouwing' | 'financiering' | 'exploitatie' | 'verkoop';
  title: string;
  lines: CostLine[];
  total: { net: number; vat: number; gross: number; cost: number };
}

export interface CostOverview {
  vatReason: string;
  vatDeductible: boolean;
  sections: CostSection[];
  /** Koopsom + overdrachtsbelasting + aankoopkosten (kostprijs). */
  acquisitionTotal: number;
  /** Aankoop + verbouwing (kostprijs), zonder financieringskosten. */
  investmentAllIn: number;
  /** Aankoop + verbouwing + financieringskosten: wat in metrics.totalInvestment zit. */
  totalInvestment: number;
  vatPrefinanced: number;
  exploitation: { grossRent: number; vacancy: number; operatingCosts: number; noi: number } | null;
  returns: Array<{ id: string; label: string; value: number | null; formula: string; numerator: number; denominator: number }>;
  area: number | null;
  /** Wat je terugbetaalt als het pand vanaf dat jaar vrijgesteld gebruikt wordt (bijv. huurder zonder btw-aftrek). */
  vatRevisionRisk: Array<{ year: number; repay: number }>;
}

const line = (label: string, amount: number, c: { vatRate?: number; exclVat?: boolean } | null, ded: boolean, note?: string): CostLine => {
  const s = splitVat(amount, c?.vatRate, c?.exclVat);
  const hasVat = !!c?.vatRate;
  return { label, net: s.net, vat: s.vat, gross: s.gross, vatRate: hasVat ? c!.vatRate! : null, vatDeductible: ded && hasVat, cost: ded ? s.net : s.gross, note };
};

const total = (lines: CostLine[]) => lines.reduce((t, l) => ({ net: t.net + l.net, vat: t.vat + l.vat, gross: t.gross + l.gross, cost: t.cost + l.cost }), { net: 0, vat: 0, gross: 0, cost: 0 });

export function costOverview(r: AnalysisResult): CostOverview {
  const p = r.input;
  const m = r.metrics;
  const regime = vatRegime(p);
  const ded = regime.deductible;
  const bh = p.strategy === 'buy_hold';
  const ovbRate = p.purchasePrice > 0 ? m.transferTax / p.purchasePrice : 0;

  const acq: CostLine[] = [
    p.vat?.purchaseTaxed
      ? line('Koopsom', p.purchasePrice, { vatRate: m.purchaseVat / p.purchasePrice, exclVat: true }, ded, 'Koop met btw (nieuw pand); geen overdrachtsbelasting')
      : line('Koopsom', p.purchasePrice, null, ded, 'Levering bestaand pand: geen btw'),
    line(`Overdrachtsbelasting (${(ovbRate * 100).toLocaleString('nl-NL', { maximumFractionDigits: 2 })}%)`, m.transferTax, null, ded, p.vat?.purchaseTaxed ? 'samenloopvrijstelling' : undefined),
    ...p.acquisitionCosts.map((c: CostItem) => line(c.name, c.amount, c, ded, c.quality === 'ontbrekend' ? 'nog invullen' : undefined)),
  ];
  const reno: CostLine[] = p.investments.map((c: CostItem) => line(c.name, c.amount, c, ded, c.month ? `maand ${c.month}` : undefined));
  const fin: CostLine[] = p.loans.filter((l) => (l.costs ?? 0) > 0).map((l) => line(`Afsluitkosten ${l.name}`, l.costs!, null, ded));

  const sections: CostSection[] = [
    { id: 'aankoop', title: 'Aankoop', lines: acq, total: total(acq) },
    { id: 'verbouwing', title: 'Verbouwing en verduurzaming', lines: reno, total: total(reno) },
    { id: 'financiering', title: 'Financieringskosten', lines: fin, total: total(fin) },
  ];

  // Exploitatie: eerste volle jaar (contracthuur x 12, leegstand, kosten zoals in maand 1-12).
  let exploitation: CostOverview['exploitation'] = null;
  if (bh && p.rent && p.rent.monthlyRent > 0) {
    const grossRent = p.rent.monthlyRent * 12;
    const vacancy = grossRent * (p.rent.vacancyRate ?? 0);
    const opLines: CostLine[] = p.operatingCosts.map((c: OperatingCost) => line(c.name, c.annualAmount, c, ded, c.quality === 'ontbrekend' ? 'nog invullen' : undefined));
    if (p.structure === 'bv' && (p.tax.bvAnnualCosts ?? 0) > 0) opLines.push(line('Kosten BV (administratie, jaarrekening)', p.tax.bvAnnualCosts!, null, ded));
    const opTotal = total(opLines);
    sections.push({ id: 'exploitatie', title: 'Exploitatiekosten per jaar', lines: opLines, total: opTotal });
    exploitation = { grossRent, vacancy, operatingCosts: opTotal.cost, noi: grossRent - vacancy - opTotal.cost };
  }

  if (!bh || m.salePrice > 0) {
    const last = r.months[r.months.length - 1];
    const saleCosts = m.salePrice * (p.exit.saleCostsPct ?? 0) + (p.exit.saleCostsFixed ?? 0);
    const sl: CostLine[] = [];
    if (regime.taxedSale) {
      const vat = last.vatOnSale;
      const inclVat = p.exit.salePriceInclVat ?? !p.vat?.saleOptTaxed;
      const received = inclVat ? m.salePrice : m.salePrice + vat;
      sl.push({ label: inclVat ? 'Verkoopprijs (inclusief btw)' : 'Verkoopprijs (plus btw)', net: received - vat, vat, gross: received, vatRate: vat > 0 ? vat / (received - vat) : null, vatDeductible: false, cost: received - vat, note: 'btw draag je af' });
    } else {
      sl.push(line('Verkoopprijs', m.salePrice, null, ded, p.propertyKind === 'woning' ? 'Levering bestaande woning: geen btw' : 'Levering bestaand pand: geen btw'));
    }
    sl.push(line('Verkoopkosten', -saleCosts, null, ded));
    if (m.vatRevisionOnSale > 0) sl.push(line('Herziening btw (verkoop zonder btw binnen herzieningsperiode)', -m.vatRevisionOnSale, null, ded, 'indicatief'));
    sections.push({ id: 'verkoop', title: bh ? `Verkoop na ${p.exit.holdingMonths} maanden` : 'Verkoop', lines: sl, total: total(sl) });
  }

  const acquisitionTotal = sections[0].total.cost;
  const investmentAllIn = acquisitionTotal + sections[1].total.cost;
  const returns: CostOverview['returns'] = [];
  if (exploitation) {
    const e = exploitation;
    returns.push(
      { id: 'bar', label: 'BAR (bruto aanvangsrendement)', value: e.grossRent / p.purchasePrice, formula: 'jaarhuur / koopsom', numerator: e.grossRent, denominator: p.purchasePrice },
      { id: 'bar_kvk', label: 'BAR op aankoop incl. kosten', value: e.grossRent / acquisitionTotal, formula: 'jaarhuur / (koopsom + overdrachtsbelasting + aankoopkosten)', numerator: e.grossRent, denominator: acquisitionTotal },
      { id: 'nar', label: 'NAR op aankoop', value: e.noi / acquisitionTotal, formula: '(jaarhuur - leegstand - exploitatiekosten) / (koopsom + overdrachtsbelasting + aankoopkosten)', numerator: e.noi, denominator: acquisitionTotal },
      { id: 'nar_allin', label: 'NAR op totale investering', value: e.noi / investmentAllIn, formula: '(jaarhuur - leegstand - exploitatiekosten) / (aankoop + verbouwing)', numerator: e.noi, denominator: investmentAllIn },
    );
  }
  return {
    vatReason: regime.reason,
    vatDeductible: ded,
    sections,
    acquisitionTotal,
    investmentAllIn,
    totalInvestment: m.totalInvestment,
    vatPrefinanced: m.vatPrefinanced,
    exploitation,
    returns,
    area: p.livingAreaM2 && p.livingAreaM2 > 0 ? p.livingAreaM2 : null,
    vatRevisionRisk: revisionRisk(r),
  };
}

function revisionRisk(r: AnalysisResult): Array<{ year: number; repay: number }> {
  const items = r.vatRevisionItems ?? [];
  if (!items.length) return [];
  const first = Math.min(...items.map((i) => i.startYear));
  const last = Math.max(...items.map((i) => i.startYear + i.periodYears - 1));
  const out: Array<{ year: number; repay: number }> = [];
  for (let y = first + 1; y <= last; y++) out.push({ year: y, repay: revisionAmount(items, y, true) });
  return out;
}

export interface CashflowRow {
  /** "M3" of jaartal. */
  period: string;
  label: string;
  rent: number;
  vacancy: number;
  operatingCosts: number;
  interest: number;
  principalRepaid: number;
  acquisition: number;
  investments: number;
  loanDrawdown: number;
  vatRefund: number;
  sale: number;
  vatOnSale: number;
  vatRevision: number;
  tax: number;
  cashflow: number;
  cumulative: number;
  /** Eigen geld dat op dit moment in het project zit (nooit negatief). */
  equityInvested: number;
}

const KEYS = ['rent', 'vacancy', 'operatingCosts', 'interest', 'principalRepaid', 'acquisition', 'investments', 'loanDrawdown', 'vatRefund', 'sale', 'vatOnSale', 'vatRevision', 'tax'] as const;

/** Kasstromen per maand of per kalenderjaar. Tekens: inkomsten positief, uitgaven als positieve bedragen in hun eigen kolom. */
export function cashflowTable(r: AnalysisResult, by: 'month' | 'year'): CashflowRow[] {
  const rows: CashflowRow[] = [];
  const groups = new Map<string, { label: string; months: typeof r.months }>();
  for (const mr of r.months) {
    const key = by === 'month' ? `M${mr.month}` : mr.date.slice(0, 4);
    const label = by === 'month' ? `${mr.date.slice(0, 7)}${mr.month === 0 ? ' (levering)' : ''}` : mr.date.slice(0, 4);
    const g = groups.get(key) ?? { label, months: [] };
    g.months.push(mr);
    groups.set(key, g);
  }
  let cum = 0;
  for (const [period, g] of groups) {
    const row = { period, label: g.label } as CashflowRow;
    for (const k of KEYS) row[k] = g.months.reduce((s, x) => s + x[k], 0);
    row.cashflow = g.months.reduce((s, x) => s + x.equityCashflow, 0);
    for (const x of g.months) cum += x.equityCashflow;
    row.cumulative = cum;
    row.equityInvested = Math.max(0, -cum);
    rows.push(row);
  }
  return rows;
}
