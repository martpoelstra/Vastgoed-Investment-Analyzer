import type { LoanInput } from './types.ts';

export interface LoanMonth {
  month: number;
  interest: number;
  principal: number;
  balanceAfter: number;
}

/** Maandschema van een lening. Maandrente = jaarrente / 12 (Nederlandse hypotheekpraktijk). */
export function loanSchedule(principal: number, loan: Pick<LoanInput, 'annualRate' | 'termMonths' | 'repayment'>, months: number): LoanMonth[] {
  const r = loan.annualRate / 12;
  const n = loan.termMonths;
  const rows: LoanMonth[] = [];
  let balance = principal;
  const annuity = annuityPayment(principal, loan.annualRate, n);
  for (let m = 1; m <= months; m++) {
    if (balance <= 1e-9 || m > n) {
      rows.push({ month: m, interest: 0, principal: 0, balanceAfter: Math.max(balance, 0) });
      continue;
    }
    const interest = balance * r;
    let principalPart = 0;
    if (loan.repayment === 'annuitair') principalPart = annuity - interest;
    else if (loan.repayment === 'lineair') principalPart = principal / n;
    else principalPart = m === n ? balance : 0;
    if (principalPart > balance) principalPart = balance;
    balance -= principalPart;
    rows.push({ month: m, interest, principal: principalPart, balanceAfter: balance });
  }
  return rows;
}

export function annuityPayment(principal: number, annualRate: number, termMonths: number): number {
  const r = annualRate / 12;
  if (r === 0) return principal / termMonths;
  return (principal * r) / (1 - Math.pow(1 + r, -termMonths));
}

/** Netto contante waarde van maandkasstromen bij een jaarlijkse disconteringsvoet. */
export function npvMonthly(cashflows: number[], annualRate: number): number {
  const rm = Math.pow(1 + annualRate, 1 / 12) - 1;
  return cashflows.reduce((sum, cf, t) => sum + cf / Math.pow(1 + rm, t), 0);
}

/**
 * Interne rentabiliteit van maandkasstromen, als jaarpercentage ((1+r_m)^12 - 1).
 * Geeft null als er geen tekenwissel is of geen oplossing in het zoekgebied.
 */
export function irrMonthly(cashflows: number[]): number | null {
  const hasNeg = cashflows.some((c) => c < 0);
  const hasPos = cashflows.some((c) => c > 0);
  if (!hasNeg || !hasPos) return null;
  const f = (rm: number) => cashflows.reduce((s, cf, t) => s + cf / Math.pow(1 + rm, t), 0);
  let lo = -0.99;
  let hi = 1.0;
  let flo = f(lo);
  let fhi = f(hi);
  if (flo * fhi > 0) return null;
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = f(mid);
    if (Math.abs(fm) < 1e-9) {
      lo = hi = mid;
      break;
    }
    if (flo * fm < 0) {
      hi = mid;
      fhi = fm;
    } else {
      lo = mid;
      flo = fm;
    }
  }
  const rm = (lo + hi) / 2;
  return Math.pow(1 + rm, 12) - 1;
}

/** Zoekt x in [lo, hi] waarvoor g(x) = 0, met g monotoon. Null als er geen tekenwissel is. */
export function bisect(g: (x: number) => number, lo: number, hi: number, tol = 0.005, maxIter = 200): number | null {
  let glo = g(lo);
  const ghi = g(hi);
  if (glo === 0) return lo;
  if (ghi === 0) return hi;
  if (glo * ghi > 0) return null;
  for (let i = 0; i < maxIter && hi - lo > tol; i++) {
    const mid = (lo + hi) / 2;
    const gm = g(mid);
    if (gm === 0) return mid;
    if (glo * gm < 0) hi = mid;
    else {
      lo = mid;
      glo = gm;
    }
  }
  return (lo + hi) / 2;
}

export function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/** Datum (ISO) van maand m na de leveringsdatum. */
export function addMonths(isoDate: string, m: number): string {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const total = (mo - 1) + m;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  const day = Math.min(d, 28);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
