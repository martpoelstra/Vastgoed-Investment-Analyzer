import type { AnalysisResult, ProjectInput } from './types.ts';
import type { ParameterLibrary } from './params.ts';
import { analyze, normalizeInput, salePriceOf, type AnalyzeOptions } from './analyze.ts';
import { bisect } from './finance.ts';

/** Afwijkingen op een basisproject. Een scenario is nooit een kopie, alleen een set afwijkingen. */
export interface ScenarioOverrides {
  rentFactor?: number;
  vacancyRate?: number;
  rateDelta?: number;
  investmentFactor?: number;
  valueGrowth?: number;
  salePriceFactor?: number;
  purchasePriceFactor?: number;
}

export const DEFAULT_SCENARIOS: Record<'conservatief' | 'realistisch' | 'optimistisch', ScenarioOverrides> = {
  conservatief: { rentFactor: 0.95, vacancyRate: 0.05, rateDelta: 0.01, investmentFactor: 1.2, valueGrowth: 0, salePriceFactor: 0.95 },
  realistisch: {},
  optimistisch: { rentFactor: 1.03, vacancyRate: 0.01, rateDelta: -0.005, investmentFactor: 0.95, salePriceFactor: 1.05 },
};

export function applyOverrides(input: ProjectInput, o: ScenarioOverrides): ProjectInput {
  // Zelfde logica als de aankoopprijs-calculator: LTV-lening en %-kosten bewegen mee met de koopsom, verkoopprijs blijft gelijk.
  const q: ProjectInput =
    o.purchasePriceFactor !== undefined
      ? priceVariant(input, normalizeInput(input).purchasePrice * o.purchasePriceFactor, salePriceOf(input))
      : normalizeInput(input);
  if (q.rent) {
    if (o.rentFactor !== undefined) q.rent.monthlyRent *= o.rentFactor;
    if (o.vacancyRate !== undefined) q.rent.vacancyRate = o.vacancyRate;
  }
  if (o.rateDelta !== undefined) q.loans.forEach((l) => (l.annualRate = Math.max(0, l.annualRate + o.rateDelta!)));
  if (o.investmentFactor !== undefined) q.investments.forEach((c) => (c.amount *= o.investmentFactor!));
  if (o.valueGrowth !== undefined) q.exit.annualValueGrowth = o.valueGrowth;
  if (o.salePriceFactor !== undefined) q.exit.salePriceFactor = (q.exit.salePriceFactor ?? 1) * o.salePriceFactor;
  return q;
}

export function runScenarios(p: ProjectInput, lib: ParameterLibrary, scenarios: Record<string, ScenarioOverrides> = DEFAULT_SCENARIOS, options: AnalyzeOptions = {}): Record<string, AnalysisResult> {
  const out: Record<string, AnalysisResult> = {};
  for (const [name, o] of Object.entries(scenarios)) out[name] = analyze(applyOverrides(p, o), lib, options);
  return out;
}

export interface SensitivityRow {
  variable: string;
  step: string;
  irrLow: number | null;
  irrHigh: number | null;
  cashflowLow: number;
  cashflowHigh: number;
}

/** Tornado-analyse: effect van een vaste stap omlaag en omhoog per variabele op IRR en maandcashflow jaar 1. */
export function sensitivity(p: ProjectInput, lib: ParameterLibrary, options: AnalyzeOptions = {}): SensitivityRow[] {
  const opts = { ...options, skipBreakEven: true };
  const vars: Array<[string, string, ScenarioOverrides, ScenarioOverrides]> = [
    ['Huur', '-10% / +10%', { rentFactor: 0.9 }, { rentFactor: 1.1 }],
    ['Aankoopprijs', '+5% / -5%', { purchasePriceFactor: 1.05 }, { purchasePriceFactor: 0.95 }],
    ['Rente', '+1 pp / -1 pp', { rateDelta: 0.01 }, { rateDelta: -0.01 }],
    ['Verbouwingskosten', '+20% / -20%', { investmentFactor: 1.2 }, { investmentFactor: 0.8 }],
    ['Verkoopwaarde', '-10% / +10%', { salePriceFactor: 0.9 }, { salePriceFactor: 1.1 }],
  ];
  return vars.map(([variable, step, low, high]) => {
    const a = analyze(applyOverrides(p, low), lib, opts).metrics;
    const b = analyze(applyOverrides(p, high), lib, opts).metrics;
    return { variable, step, irrLow: a.irr, irrHigh: b.irr, cashflowLow: a.monthlyCashflowYear1AfterTax, cashflowHigh: b.monthlyCashflowYear1AfterTax };
  });
}

export interface PriceConstraints {
  targetIrr?: number;
  maxEquity?: number;
  minMonthlyCashflow?: number;
  minDscr?: number;
  /** Winst voor belasting gedeeld door de totale investering. */
  minProfitOnCost?: number;
}

export interface MaxPriceResult {
  maxPrice: number | null;
  binding: string | null;
  perConstraint: Record<string, number | null>;
}

/**
 * Hoogste koopsom die aan alle eisen voldoet. Een lening op basis van LTV schaalt mee met de koopsom
 * (de bank leent naar verhouding van wat je betaalt); een vast leningbedrag blijft vast.
 * De verkoopprijs wordt vastgezet op de waarde uit het basisproject, zodat een lagere koopsom de exit niet verlaagt.
 */
export function maxPurchasePrice(input: ProjectInput, lib: ParameterLibrary, c: PriceConstraints, options: AnalyzeOptions = {}): MaxPriceResult {
  const p = normalizeInput(input);
  const opts = { ...options, skipBreakEven: true };
  const mv = p.marketValue ?? p.purchasePrice;
  const frozenSale = salePriceOf(input);
  const at = (price: number) => analyze(priceVariant(input, price, frozenSale), lib, opts).metrics;
  const hi = mv * 3;
  const checks: Record<string, (price: number) => number> = {};
  if (c.targetIrr !== undefined) checks.doelrendement = (x) => (at(x).irr ?? -1) - c.targetIrr!;
  if (c.maxEquity !== undefined) checks.eigen_vermogen = (x) => c.maxEquity! - at(x).requiredEquity;
  if (c.minMonthlyCashflow !== undefined) checks.maandcashflow = (x) => at(x).monthlyCashflowYear1AfterTax - c.minMonthlyCashflow!;
  if (c.minDscr !== undefined) checks.dscr = (x) => (at(x).dscr ?? 0) - c.minDscr!;
  if (c.minProfitOnCost !== undefined) checks.winst_op_kosten = (x) => profitOnCost(at(x)) - c.minProfitOnCost!;
  const perConstraint: Record<string, number | null> = {};
  for (const [name, g] of Object.entries(checks)) {
    if (g(1) < 0) perConstraint[name] = null; // ook bij EUR 1 niet haalbaar
    else if (g(hi) >= 0) perConstraint[name] = hi; // niet begrenzend in zoekgebied
    else perConstraint[name] = bisect(g, 1, hi, 1);
  }
  const values = Object.entries(perConstraint);
  if (values.some(([, v]) => v === null)) {
    const failing = values.find(([, v]) => v === null)![0];
    return { maxPrice: null, binding: failing, perConstraint };
  }
  let best: [string, number] | null = null;
  for (const [k, v] of values) if (v !== null && (best === null || v < best[1])) best = [k, v];
  return { maxPrice: best ? Math.floor(best[1]) : null, binding: best ? best[0] : null, perConstraint };
}

/** Variant van een project bij een andere koopsom: LTV-leningen op de koopsom, verkoopprijs vast. */
export function priceVariant(input: ProjectInput, price: number, frozenSalePrice: number): ProjectInput {
  // Eerst de koopsom zetten, dan normaliseren: kosten in % van de koopsom bewegen zo mee.
  const raw: ProjectInput = structuredClone(input);
  delete raw.purchasePricePerM2;
  raw.purchasePrice = price;
  raw.marketValue = price;
  raw.exit = { ...raw.exit, salePrice: frozenSalePrice, salePriceFactor: 1 };
  delete raw.exit.salePricePerM2;
  return normalizeInput(raw);
}

/** Winst voor belasting gedeeld door de totale investering (ontwikkelaarsmaatstaf 'profit on cost'). */
export function profitOnCost(m: { totalProfitAfterTax: number; totalTax: number; totalInvestment: number }): number {
  return m.totalInvestment > 0 ? (m.totalProfitAfterTax + m.totalTax) / m.totalInvestment : 0;
}
