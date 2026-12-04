import type { ParameterContext } from './params.ts';

/** Leegwaarderatio volgens tabel: rijen [ondergrens 'meer dan', percentage]; bovengrens inclusief. */
export function leegwaarderatio(table: Array<[number, number]>, annualRent: number, woz: number): number {
  if (woz <= 0) return 1;
  const ratio = annualRent / woz;
  let pct = table[0][1];
  for (const [lowerExclusive, p] of table) {
    if (ratio > lowerExclusive || (lowerExclusive === 0 && ratio >= 0)) pct = p;
  }
  return pct;
}

export interface Box3Position {
  savings: number;
  otherAssets: number;
  debts: number;
}

/**
 * Box 3 forfaitaire heffing (overbruggingsstelsel 2023-2027) voor een kalenderjaar.
 * Rendement wordt naar rato van rendementsgrondslag minus heffingsvrij vermogen belast.
 */
export function box3ForfaitTax(ctx: ParameterContext, year: number, pos: Box3Position, persons: number): { tax: number; detail: Record<string, number> } {
  const date = `${year}-01-01`;
  const rb = ctx.num('box3.forfait_banktegoeden', date);
  const ro = ctx.num('box3.forfait_overige_bezittingen', date);
  const rs = ctx.num('box3.forfait_schulden', date);
  const hvv = ctx.num('box3.heffingsvrij_vermogen_per_persoon', date) * persons;
  const drempel = ctx.num('box3.schuldendrempel_per_persoon', date) * persons;
  const tarief = ctx.num('box3.tarief', date);
  const schulden = Math.max(0, pos.debts - drempel);
  const rendement = pos.savings * rb + pos.otherAssets * ro - schulden * rs;
  const rg = pos.savings + pos.otherAssets - schulden;
  const grondslag = Math.max(0, rg - hvv);
  const voordeel = rg > 0 ? (rendement * grondslag) / rg : 0;
  const tax = Math.max(0, voordeel) * tarief;
  return { tax, detail: { rendement, rendementsgrondslag: rg, grondslag, voordeel, tax } };
}

/** Schijventarief met twee schijven. */
export function twoBracketTax(amount: number, rate1: number, bracket: number, rate2: number): number {
  if (amount <= 0) return 0;
  return Math.min(amount, bracket) * rate1 + Math.max(0, amount - bracket) * rate2;
}

export function vpb(ctx: ParameterContext, year: number, profit: number): number {
  const date = `${year}-01-01`;
  return twoBracketTax(profit, ctx.num('vpb.tarief_schijf1', date), ctx.num('vpb.schijfgrens', date), ctx.num('vpb.tarief_schijf2', date));
}

export function box2(ctx: ParameterContext, year: number, income: number, persons: number): number {
  const date = `${year}-01-01`;
  return twoBracketTax(income, ctx.num('box2.tarief_schijf1', date), ctx.num('box2.schijfgrens', date) * persons, ctx.num('box2.tarief_schijf2', date));
}
