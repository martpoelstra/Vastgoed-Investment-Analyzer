import type { AnalysisResult, MonthRow, ProjectInput, Warning, YearRow, Metrics } from './types.ts';
import { ParameterLibrary, type LookupOptions, type ParameterContext } from './params.ts';
import { addMonths, irrMonthly, loanSchedule, npvMonthly, bisect, type LoanMonth } from './finance.ts';
import { box2, box3ForfaitTax, leegwaarderatio, vpb } from './taxes.ts';
import { refundMonth, revisionAmount, splitVat, vatRegime, type RevisionItem } from './vat.ts';

export const ENGINE_VERSION = '0.3.0';

const eur = (x: number) => 'EUR ' + x.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface AnalyzeOptions extends LookupOptions {
  /** Peildatum voor de waardering met vergelijkbare woningen (ISO); standaard vandaag. */
  asOf?: string;
}

/**
 * Zet invoer per m² om naar totaalbedragen en maakt de posten voor verbouwing per m² en onvoorzien.
 * Idempotent: na normalisatie staan er geen velden per m² meer die nogmaals omgezet worden.
 */
export function normalizeInput(input: ProjectInput): ProjectInput {
  const p: ProjectInput = structuredClone(input);
  const area = p.livingAreaM2 && p.livingAreaM2 > 0 ? p.livingAreaM2 : null;
  if (area) {
    if (p.purchasePricePerM2 !== undefined) p.purchasePrice = p.purchasePricePerM2 * area;
    if (p.rent?.rentPerM2PerMonth !== undefined) p.rent.monthlyRent = p.rent.rentPerM2PerMonth * area;
    if (p.exit.salePricePerM2 !== undefined) p.exit.salePrice = p.exit.salePricePerM2 * area;
    if (p.exit.salePriceWithoutRenovationPerM2 !== undefined) p.exit.salePriceWithoutRenovation = p.exit.salePriceWithoutRenovationPerM2 * area;
    if (p.investmentPerM2) {
      p.investments = [...p.investments, {
        name: 'Verbouwing (per m²)', amount: p.investmentPerM2 * area, month: 1, taxTreatment: 'activeren', quality: 'geschat',
        ...(p.investmentVat ? { vatRate: p.investmentVat.rate, exclVat: p.investmentVat.exclVat } : {}),
      }];
    }
  }
  if (p.investmentContingencyPct && p.investmentContingencyPct > 0) {
    // Onvoorzien per btw-groep, zodat de btw-uitsplitsing klopt.
    const base = p.investments.filter((c) => !/onvoorzien/i.test(c.name));
    const groups = new Map<string, { amount: number; vatRate?: number; exclVat?: boolean }>();
    for (const c of base) {
      const key = `${c.vatRate ?? ''}|${c.vatRate ? !!c.exclVat : ''}`;
      const g = groups.get(key) ?? { amount: 0, vatRate: c.vatRate, exclVat: c.vatRate ? !!c.exclVat : undefined };
      g.amount += c.amount;
      groups.set(key, g);
    }
    const month = Math.min(...p.investments.map((c) => c.month ?? 0));
    const multi = groups.size > 1;
    for (const g of groups.values()) {
      if (g.amount <= 0) continue;
      p.investments = [...p.investments, {
        name: multi && g.vatRate ? `Onvoorzien (${Math.round(g.vatRate * 100)}% btw)` : 'Onvoorzien', amount: g.amount * p.investmentContingencyPct, month, taxTreatment: 'activeren', quality: 'geschat',
        ...(g.vatRate !== undefined ? { vatRate: g.vatRate, exclVat: g.exclVat } : {}),
      }];
    }
  }
  // Kosten die meebewegen met de koopsom
  p.acquisitionCosts = p.acquisitionCosts.map((c) => {
    if (!c.pctOfPurchase) return c;
    const { pctOfPurchase, ...rest } = c;
    return { ...rest, amount: rest.amount + pctOfPurchase * p.purchasePrice };
  });
  p.operatingCosts = p.operatingCosts.map((c) => {
    if (!c.pctOfPurchase) return c;
    const { pctOfPurchase, ...rest } = c;
    return { ...rest, annualAmount: rest.annualAmount + pctOfPurchase * p.purchasePrice };
  });
  delete p.purchasePricePerM2;
  delete p.exit.salePriceWithoutRenovationPerM2;
  delete p.investmentPerM2;
  delete p.investmentContingencyPct;
  delete p.investmentVat;
  if (p.rent) delete p.rent.rentPerM2PerMonth;
  delete p.exit.salePricePerM2;
  return p;
}

function marketValueOf(p: ProjectInput): number {
  return p.marketValue ?? p.purchasePrice;
}

export function loanPrincipal(p: ProjectInput, i: number): number {
  const l = p.loans[i];
  if (l.principal !== undefined && l.ltv !== undefined) throw new Error(`Lening ${l.name}: geef principal of ltv, niet beide`);
  if (l.principal !== undefined) return l.principal;
  if (l.ltv !== undefined) return l.ltv * marketValueOf(p);
  throw new Error(`Lening ${l.name}: principal of ltv ontbreekt`);
}

export function transferTaxRate(ctx: ParameterContext, p: ProjectInput): number {
  const key = p.propertyKind === 'woning' ? 'ovb.woning_niet_hoofdverblijf' : 'ovb.niet_woning';
  return ctx.num(key, p.deliveryDate);
}

export function salePriceOf(input: ProjectInput): number {
  const p = normalizeInput(input);
  const f = p.exit.salePriceFactor ?? 1;
  if (p.exit.salePrice !== undefined) return p.exit.salePrice * f;
  const g = p.exit.annualValueGrowth ?? 0;
  return (marketValueOf(p) * Math.pow(1 + g, p.exit.holdingMonths / 12) + (p.investmentValueUplift ?? 0)) * f;
}

function rentAt(p: ProjectInput, m: number, increase = p.rent?.annualIncrease ?? 0): number {
  return leaseAt(p, m, increase).rent;
}

/** Maanden tussen levering en een datum (afgerond naar beneden); null zonder datum. */
export function monthsUntil(from: string, to: string | undefined): number | null {
  if (!to || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null;
  const a = new Date(from + 'T00:00:00Z');
  const b = new Date(to + 'T00:00:00Z');
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth()) + (b.getUTCDate() >= a.getUTCDate() ? 0 : -1);
}

/**
 * Huur in maand m, met (bij een commercieel huurcontract) huurvrije periode, einde contract, leegstand en herverhuur.
 * Na het einde van een contract volgt `reletVoidMonths` leegstand; daarna een nieuw contract met `reletMonthlyRent`
 * (of de geïndexeerde huur) en herverhuurkosten in de eerste maand. Dat herhaalt zich per nieuwe contractperiode.
 */
export function leaseAt(p: ProjectInput, m: number, increase = p.rent?.annualIncrease ?? 0): { rent: number; reletCost: number; phase: 'voor_start' | 'huurvrij' | 'verhuurd' | 'leegstand' } {
  if (!p.rent || p.strategy !== 'buy_hold') return { rent: 0, reletCost: 0, phase: 'voor_start' };
  const start = p.rent.startMonth ?? 1;
  if (m < start) return { rent: 0, reletCost: 0, phase: 'voor_start' };
  const indexed = (k: number) => p.rent!.monthlyRent * Math.pow(1 + increase, Math.floor((k - start) / 12));
  const l = p.rent.lease;
  if (!l) return { rent: indexed(m), reletCost: 0, phase: 'verhuurd' };
  const free = l.rentFreeMonths ?? 0;
  const end = monthsUntil(p.deliveryDate, l.contractEnd);
  if (end === null || m <= end) {
    if (m < start + free) return { rent: 0, reletCost: 0, phase: 'huurvrij' };
    return { rent: indexed(m), reletCost: 0, phase: 'verhuurd' };
  }
  // Na het contract: cycli van leegstand + nieuw contract.
  const voidM = Math.max(0, l.reletVoidMonths ?? 0);
  const term = Math.max(1, l.reletTermMonths ?? 60);
  let cycleStart = end + 1; // eerste maand na het contract
  for (;;) {
    const newStart = cycleStart + voidM;
    if (m < newStart) return { rent: 0, reletCost: 0, phase: 'leegstand' };
    const newEnd = newStart + term - 1;
    if (m <= newEnd) {
      const base = l.reletMonthlyRent ?? indexed(newStart);
      const rent = base * Math.pow(1 + increase, Math.floor((m - newStart) / 12));
      return { rent, reletCost: m === newStart ? (l.reletCostMonths ?? 0) * base : 0, phase: 'verhuurd' };
    }
    cycleStart = newEnd + 1;
  }
}

/** Huurregime bedrijfsruimte, afgeleid uit het soort vastgoed. */
export function leaseRegimeOf(p: ProjectInput): '290' | '230a' | null {
  if (p.propertyKind !== 'niet_woning') return null;
  if (p.leaseRegime) return p.leaseRegime;
  return p.commercialType === 'winkel' || p.commercialType === 'horeca' ? '290' : '230a';
}

/**
 * Wettelijk maximum voor de jaarlijkse huurverhoging, naar segment (WWS-punten of huurhoogte).
 * Sociale huur heeft nog geen parameter: dan geen begrenzing, wel een melding.
 */
export function rentIncreaseCap(ctx: ParameterContext, p: ProjectInput): { cap: number | null; segment: string } {
  if (!p.rent || p.strategy !== 'buy_hold') return { cap: null, segment: 'n.v.t.' };
  if (p.propertyKind !== 'woning') return { cap: null, segment: 'bedrijfsruimte' };
  const date = addMonths(p.deliveryDate, p.rent.startMonth ?? 1);
  const pts = p.rent.wwsPoints;
  const vrij = () => ctx.num('huur.max_verhoging_vrije_sector', date);
  const midden = () => ctx.num('huur.max_verhoging_middenhuur', date);
  if (pts !== undefined) {
    if (pts <= 143) return { cap: null, segment: 'sociaal' };
    if (pts <= 186) return { cap: midden(), segment: 'middenhuur' };
    return { cap: vrij(), segment: 'vrije sector' };
  }
  // Punten onbekend: huur boven de liberalisatiegrens is vrije sector; anders het laagste van beide maxima (voorzichtig).
  const max186 = ctx.num('wws.zelfstandig.max_huur_186_punten', date);
  if (p.rent.monthlyRent > max186) return { cap: vrij(), segment: 'vrije sector' };
  return { cap: Math.min(vrij(), midden()), segment: 'onbekend' };
}

/** Kostprijs van een post: zonder btw als die aftrekbaar is, anders inclusief btw. */
export function costOf(amount: number, c: { vatRate?: number; exclVat?: boolean }, deductible: boolean): number {
  const s = splitVat(amount, c.vatRate, c.exclVat);
  return deductible ? s.net : s.gross;
}

function opexAt(p: ProjectInput, m: number, deductible = vatRegime(p).deductible): number {
  if (m < 1) return 0;
  const idx = Math.floor((m - 1) / 12);
  // Bij aftrekbare btw rekenen we exploitatiekosten exclusief btw; de kwartaalverrekening laten we hier buiten beschouwing.
  let total = p.operatingCosts.reduce((s, c) => s + (costOf(c.annualAmount, c, deductible) * Math.pow(1 + (c.indexation ?? 0), idx)) / 12, 0);
  if (p.structure === 'bv') total += (p.tax.bvAnnualCosts ?? 0) / 12;
  return total;
}

function yearOf(p: ProjectInput, m: number): number {
  return Number(addMonths(p.deliveryDate, m).slice(0, 4));
}

function checkLocalRules(ctx: ParameterContext, p: ProjectInput, warnings: Warning[]) {
  if (p.strategy !== 'buy_hold' || !p.municipalityCode || p.propertyKind !== 'woning') return;
  const rule = ctx.localRule(p.municipalityCode, 'opkoopbescherming') as
    | { applies_if?: { woz_max_eur?: number; inschrijving_na?: string }; duur_jaren?: number; source_url?: string }
    | undefined;
  if (!rule?.applies_if?.woz_max_eur) return;
  const after = rule.applies_if.inschrijving_na ?? '0000-01-01';
  if (p.wozValue <= rule.applies_if.woz_max_eur && p.deliveryDate > after && !p.outsideBuyToLetArea && !p.buyToLetPermit) {
    warnings.push({
      code: 'opkoopbescherming',
      severity: 'blokkerend',
      message: `Opkoopbescherming: WOZ-waarde EUR ${p.wozValue.toLocaleString('nl-NL')} is niet hoger dan EUR ${rule.applies_if.woz_max_eur.toLocaleString('nl-NL')}. Verhuur is de eerste ${rule.duur_jaren ?? 4} jaar na aankoop verboden zonder vergunning. Bron: ${rule.source_url}`,
    });
  }
}

/** Huurregulering op basis van WWS-punten (Wet betaalbare huur). Exacte maximale huur per punt volgt later uit de volledige WWS-tabel. */
export function checkRentRegulation(ctx: ParameterContext, p: ProjectInput, warnings: Warning[]) {
  if (p.strategy !== 'buy_hold' || !p.rent || p.propertyKind !== 'woning') return;
  const start = addMonths(p.deliveryDate, p.rent.startMonth ?? 1);
  const pts = p.rent.wwsPoints;
  const rent = p.rent.monthlyRent;
  if (pts === undefined) {
    warnings.push({ code: 'wws_onbekend', severity: 'waarschuwing', message: 'WWS-punten ontbreken. Tot en met 186 punten geldt een wettelijke maximale huur; controleer de huur met de Huurprijscheck.' });
    return;
  }
  const max143 = ctx.num('wws.zelfstandig.max_huur_143_punten', start);
  const max186 = ctx.num('wws.zelfstandig.max_huur_186_punten', start);
  if (pts <= 143) {
    if (rent > max143) warnings.push({ code: 'huur_boven_maximum', severity: 'blokkerend', message: `Bij ${pts} punten (sociaal segment) is de maximale huur hooguit ${eur(max143)}; de ingevoerde huur ${eur(rent)} is te hoog.` });
    else warnings.push({ code: 'wws_sociaal', severity: 'info', message: `Sociaal segment (${pts} punten): de exacte maximale huur volgt uit de WWS-tabel en ligt op of onder ${eur(max143)}.` });
  } else if (pts <= 186) {
    if (rent > max186) warnings.push({ code: 'huur_boven_maximum', severity: 'blokkerend', message: `Bij ${pts} punten (middenhuur) is de maximale huur hooguit ${eur(max186)}; de ingevoerde huur ${eur(rent)} is te hoog.` });
    else warnings.push({ code: 'wws_midden', severity: 'info', message: `Gereguleerde middenhuur (${pts} punten): de exacte maximale huur volgt uit de WWS-tabel en ligt tussen ${eur(max143)} en ${eur(max186)}.` });
  } else {
    warnings.push({ code: 'wws_vrij', severity: 'info', message: `Vrije sector (${pts} punten): geen maximale aanvangshuur; jaarlijkse huurverhoging is wel gemaximeerd.` });
  }
}

/** Signalen uit de BAG: gebruiksdoel, status van object en pand, meerdere adressen in het pand. */
export function checkBagAddress(p: ProjectInput, warnings: Warning[]) {
  const a = p.address;
  if (!a) return;
  if (a.usage && !/woonfunctie/i.test(a.usage)) {
    warnings.push({ code: 'bag_gebruiksdoel', severity: 'waarschuwing', message: `Gebruiksdoel volgens de BAG is "${a.usage}", geen woonfunctie. Wonen of verhuren als woning vraagt mogelijk een omgevingsvergunning voor ander gebruik.` });
  }
  if (a.status && !/in gebruik/i.test(a.status)) {
    warnings.push({ code: 'bag_status', severity: 'waarschuwing', message: `Status volgens de BAG: "${a.status}". Controleer of het object bestaat en bewoonbaar is.` });
  }
  if (a.pandStatus && /sloop|niet gerealiseerd|ingetrokken/i.test(a.pandStatus)) {
    warnings.push({ code: 'bag_pand_status', severity: 'blokkerend', message: `Pandstatus volgens de BAG: "${a.pandStatus}".` });
  }
  if (a.unitsInBuilding !== undefined && a.unitsInBuilding > 1) {
    warnings.push({ code: 'bag_meerdere_adressen', severity: 'info', message: `Het pand heeft ${a.unitsInBuilding} adressen volgens de BAG: waarschijnlijk een appartement of gemengd pand. Vraag naar de VvE (bijdrage, reservefonds, onderhoudsplan).` });
  }
}

/** Verhuurde woningen met label E, F of G moeten volgens het voorgestelde Bbl-besluit per 1-1-2029 minimaal label D hebben. */
export function checkEnergyLabel(ctx: ParameterContext, p: ProjectInput, exitDate: string, warnings: Warning[]) {
  if (p.propertyKind === 'niet_woning') return checkCommercialRules(ctx, p, exitDate, warnings);
  if (p.strategy !== 'buy_hold' || !p.energyLabel) return;
  const label = p.energyLabel.toUpperCase();
  if (!['E', 'F', 'G'].includes(label)) return;
  // Aankomende verplichting: ook als het besluit nog een voorstel is, wil de gebruiker de waarschuwing zien.
  const min = String(ctx.get('energielabel.min_huurwoning', '2029-01-01', true));
  if (exitDate > '2029-01-01') {
    const hasInvestment = p.investments.some((c) => /verduurza|label|isolat/i.test(c.name));
    warnings.push({
      code: 'energielabel_2029',
      severity: hasInvestment ? 'info' : 'waarschuwing',
      message: `Label ${label}: verhuurde woningen moeten per 1 januari 2029 minimaal label ${min} hebben. ${hasInvestment ? 'Er is een verduurzamingsinvestering opgenomen; controleer of die label ' + min + ' oplevert.' : 'Neem verduurzamingskosten op in de investeringen.'}`,
    });
  }
}

const LABEL_ORDER = ['A+++++', 'A++++', 'A+++', 'A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];

/** Regels voor commercieel vastgoed: huurregime, labelplicht kantoren, energiebesparingsplicht, contracteinde. */
export function checkCommercialRules(ctx: ParameterContext, p: ProjectInput, exitDate: string, warnings: Warning[]) {
  const regime = leaseRegimeOf(p);
  if (p.strategy === 'buy_hold' && regime) {
    warnings.push({
      code: 'huurregime', severity: 'info',
      message: regime === '290'
        ? 'Huurregime 290-bedrijfsruimte (winkel, horeca): de huurder heeft termijnbescherming van in beginsel 5 + 5 jaar; opzeggen door jou kan alleen op wettelijke gronden. Huuraanpassing alleen volgens het contract of via nadere huurprijsvaststelling (vergelijkbare panden).'
        : 'Huurregime 230a-bedrijfsruimte (kantoor, hal, opslag): geen termijnbescherming, de looptijd volgt uit het contract en de huurder heeft na opzegging 2 maanden ontruimingsbescherming. Huurverhoging is geen wettelijk recht: het moet in het contract staan.',
    });
  }
  if (p.commercialType === 'kantoor') {
    const min = String(ctx.get('energielabel.min_kantoor', p.deliveryDate));
    const label = p.energyLabel?.toUpperCase();
    if (!label) {
      warnings.push({ code: 'kantoor_label_onbekend', severity: 'waarschuwing', message: `Kantoren moeten minimaal energielabel ${min} hebben, anders mogen ze niet als kantoor worden gebruikt. Vul het label in (EP-Online).` });
    } else if (LABEL_ORDER.indexOf(label) > LABEL_ORDER.indexOf(min)) {
      warnings.push({ code: 'kantoor_label', severity: 'blokkerend', message: `Energielabel ${label}: kantoren moeten sinds 1 januari 2023 minimaal label ${min} hebben. Zonder verbetering mag het pand niet als kantoor worden gebruikt. Neem de verduurzaming op als investering. Uitzondering alleen bij o.a. kantoorvloer onder 50% of minder dan 100 m².` });
    }
  }
  const kwh = ctx.num('energiebesparingsplicht.drempel_kwh', p.deliveryDate);
  const m3 = ctx.num('energiebesparingsplicht.drempel_m3', p.deliveryDate);
  warnings.push({ code: 'energiebesparingsplicht', severity: 'info', message: `Energiebesparingsplicht: verbruikt de locatie ${kwh.toLocaleString('nl-NL')} kWh of ${m3.toLocaleString('nl-NL')} m³ gas per jaar of meer, dan moet de eigenaar alle gebouwmaatregelen van de Erkende Maatregelenlijst nemen (terugverdientijd 5 jaar, vanaf 2027 naar verwachting 7 jaar).` });
  const l = p.rent?.lease;
  if (p.strategy === 'buy_hold' && p.rent) {
    const end = monthsUntil(p.deliveryDate, l?.contractEnd);
    if (end === null) {
      warnings.push({ code: 'contract_einde_onbekend', severity: 'waarschuwing', message: 'Einddatum van het huurcontract ontbreekt: de app rekent met huur tot de verkoop. Vul de einddatum (of het eerste opzegmoment van de huurder) in voor WALT en herverhuurrisico.' });
    } else if (end < p.exit.holdingMonths) {
      const voidM = l?.reletVoidMonths ?? 0;
      warnings.push({ code: 'herverhuur', severity: voidM === 0 ? 'waarschuwing' : 'info', message: `Het huurcontract loopt af op ${l!.contractEnd}, vóór de verkoop (${exitDate}). De app rekent daarna met ${voidM} maanden leegstand${l?.reletCostMonths ? ` en ${l.reletCostMonths} maanden huur aan herverhuurkosten` : ''}.${voidM === 0 ? ' Nul maanden leegstand is optimistisch: vul een realistische periode in.' : ''}` });
    }
  }
}

/**
 * Volledige analyse van een project. Puur: dezelfde invoer en parameterbibliotheek geven altijd hetzelfde resultaat.
 */
export function analyze(input: ProjectInput, lib: ParameterLibrary, options: AnalyzeOptions = {}): AnalysisResult {
  const p = normalizeInput(input);
  const ctx = lib.context(options);
  const warnings: Warning[] = [];
  const N = p.exit.holdingMonths;
  if (!(N >= 1)) throw new Error('Looptijd moet minstens 1 maand zijn');

  // --- Verwerving
  // Koop met btw (nieuw pand, levering binnen 2 jaar na ingebruikname): samenloopvrijstelling overdrachtsbelasting.
  const purchaseTaxed = !!p.vat?.purchaseTaxed;
  const ovbRate = purchaseTaxed ? 0 : transferTaxRate(ctx, p);
  const transferTax = p.purchasePrice * ovbRate;
  const principals = p.loans.map((_, i) => loanPrincipal(p, i));
  const loanCosts = p.loans.reduce((s, l) => s + (l.costs ?? 0), 0);
  const schedules: LoanMonth[][] = p.loans.map((l, i) => loanSchedule(principals[i], l, N));
  const { cap, segment } = rentIncreaseCap(ctx, p);
  const wanted = p.rent?.annualIncrease ?? 0;
  const increase = cap !== null ? Math.min(wanted, cap) : wanted;
  if (cap !== null && wanted > cap) {
    warnings.push({ code: 'huurstijging_begrensd', severity: 'info', message: `Huurstijging begrensd op het wettelijke maximum van ${(cap * 100).toLocaleString('nl-NL')}% per jaar (${segment}); ingevoerd was ${(wanted * 100).toLocaleString('nl-NL')}%.` });
  }
  if (segment === 'sociaal' && wanted > 0) {
    warnings.push({ code: 'huurstijging_sociaal', severity: 'info', message: 'Sociale huur: de maximale huurverhoging staat nog niet in de parameterbibliotheek; controleer de ingevoerde huurstijging.' });
  }

  // --- Btw
  const regime = vatRegime(p);
  const ded = regime.deductible;
  const vatGeneral = ctx.get('btw.tarief_algemeen', p.deliveryDate) as number;
  const vatReduced = ctx.get('btw.tarief_verlaagd', p.deliveryDate) as number;
  const allCostItems = [...p.acquisitionCosts, ...p.investments, ...p.operatingCosts];
  const odd = allCostItems.filter((c) => c.vatRate !== undefined && c.vatRate !== 0 && Math.abs(c.vatRate - vatGeneral) > 1e-9 && Math.abs(c.vatRate - vatReduced) > 1e-9);
  if (odd.length) warnings.push({ code: 'btw_tarief_onbekend', severity: 'waarschuwing', message: `Onbekend btw-tarief bij: ${odd.map((c) => c.name).join(', ')}. Geldende tarieven: ${vatGeneral * 100}% en ${vatReduced * 100}%.` });
  if (allCostItems.some((c) => c.vatRate !== undefined && Math.abs(c.vatRate - vatReduced) < 1e-9)) {
    const young = p.buildYear !== undefined && Number(p.deliveryDate.slice(0, 4)) - p.buildYear < 2;
    if (p.propertyKind !== 'woning' || young) {
      warnings.push({ code: 'btw_9_niet_van_toepassing', severity: 'waarschuwing', message: 'Het 9%-tarief voor schilderen, stukadoren, behangen en isoleren geldt alleen voor woningen die ouder zijn dan 2 jaar. Controleer de offerte.' });
    } else {
      warnings.push({ code: 'btw_9_controle', severity: 'info', message: '9% btw geldt bij woningen ouder dan 2 jaar alleen voor schilderen, stukadoren, behangen en de arbeid van isoleren. Isolatiemateriaal, sloop, keuken, badkamer en installaties vallen onder 21%.' });
    }
  }
  if (regime.taxedRent && p.structure === 'prive') {
    warnings.push({ code: 'btw_ondernemer_prive', severity: 'waarschuwing', message: 'Bij verhuur met btw ben je ook privé btw-ondernemer: je moet je aanmelden bij de Belastingdienst en aangifte doen.' });
  }
  if (regime.taxedSale && !p.vat?.newBuildSale) {
    warnings.push({ code: 'btw_optie_levering', severity: 'info', message: 'Verkoop met btw via de optie belaste levering: de koper betaalt btw bovenop de prijs en trekt die af; jij hoeft niets te herzien. Voorwaarde: de koper gebruikt het pand voor minstens 90% (soms 70%) btw-belast. De koper betaalt wel overdrachtsbelasting.' });
  }
  if (regime.taxedSale && p.vat?.newBuildSale) {
    warnings.push({ code: 'btw_nieuwbouw_toetsen', severity: 'waarschuwing', message: 'Je rekent met een btw-belaste verkoop omdat de verbouwing fiscaal nieuwbouw zou opleveren. De Hoge Raad neemt dat zelden aan; laat het vooraf toetsen door een belastingadviseur. Sinds 2026 kan de aftrek bovendien worden herzien als het gebruik later verandert.' });
    if (p.structure === 'prive') warnings.push({ code: 'btw_ondernemer_prive', severity: 'waarschuwing', message: 'Bij een btw-belaste verkoop ben je ook privé btw-ondernemer: je moet je aanmelden bij de Belastingdienst en aangifte doen.' });
  }
  if (ded) warnings.push({ code: 'btw_voorschieten', severity: 'info', message: `De btw op kosten schiet je voor; de rekenkern gaat ervan uit dat je die ${regime.refundLagMonths} maanden na het kwartaal terugkrijgt.` });
  const costItemsAt = (items: typeof p.acquisitionCosts, m: number) => items.filter((c) => (c.month ?? 0) === m);
  const purchaseVat = purchaseTaxed ? p.purchasePrice * vatGeneral : 0;
  if (purchaseTaxed) {
    warnings.push({ code: 'btw_koop_samenloop', severity: 'waarschuwing', message: `Koop met btw: ${Math.round(vatGeneral * 100)}% btw over de koopsom en geen overdrachtsbelasting (samenloopvrijstelling). Voorwaarden: levering binnen 2 jaar na eerste ingebruikname en het pand is niet langer dan 6 maanden gebruikt (2 jaar als jij geen recht op btw-aftrek hebt). Laat de notaris dit bevestigen.` });
  }
  const refunds = new Map<number, number>();
  if (ded && purchaseVat > 0) {
    const rm = Math.min(N, refundMonth(p.deliveryDate, 0, regime.refundLagMonths));
    refunds.set(rm, (refunds.get(rm) ?? 0) + purchaseVat);
  }
  if (ded) {
    for (const c of [...p.acquisitionCosts, ...p.investments]) {
      const v = splitVat(c.amount, c.vatRate, c.exclVat).vat;
      if (v <= 0) continue;
      const rm = Math.min(N, refundMonth(p.deliveryDate, c.month ?? 0, regime.refundLagMonths));
      refunds.set(rm, (refunds.get(rm) ?? 0) + v);
    }
  }

  // --- Herziening: aftrek wordt 10 jaar (pand) en 5 jaar (investeringsdiensten vanaf de drempel) gevolgd.
  const revisionItems: RevisionItem[] = [];
  if (ded) {
    const startYear = Number(p.deliveryDate.slice(0, 4));
    const periodRe = ctx.num('btw.herzieningsperiode_onroerend_jaren', p.deliveryDate);
    const periodDienst = ctx.num('btw.herzieningsperiode_investeringsdiensten_jaren', p.deliveryDate);
    const threshold = ctx.num('btw.drempel_investeringsdienst', p.deliveryDate);
    if (purchaseVat > 0) revisionItems.push({ label: 'Btw op de koopsom', vat: purchaseVat, startYear, periodYears: periodRe });
    for (const c of p.investments) {
      const s = splitVat(c.amount, c.vatRate, c.exclVat);
      if (s.vat > 0 && s.net >= threshold) {
        revisionItems.push({ label: c.name, vat: s.vat, startYear: Number(addMonths(p.deliveryDate, c.month ?? 0).slice(0, 4)), periodYears: periodDienst });
      }
    }
  }
  const exitYear = Number(addMonths(p.deliveryDate, N).slice(0, 4));
  const saleRevision = ded && !regime.taxedSale ? revisionAmount(revisionItems, exitYear, false) : 0;
  if (saleRevision > 0) {
    warnings.push({ code: 'btw_herziening_verkoop', severity: 'waarschuwing', message: `Je verkoopt binnen de herzieningsperiode zonder btw: ongeveer € ${Math.round(saleRevision).toLocaleString('nl-NL')} van de teruggevraagde btw moet terug (indicatief). Met de optie belaste levering (koper gebruikt het pand voor minstens 90% btw-belast) voorkom je dat.` });
  }

  // --- Maandkasstromen voor belasting
  const months: MonthRow[] = [];
  const salePrice = salePriceOf(p);
  // Nieuwbouwverkoop aan particulieren: prijs is meestal inclusief btw (v.o.n.); optie belaste levering: prijs exclusief btw.
  const saleInclVat = p.exit.salePriceInclVat ?? !p.vat?.saleOptTaxed;
  const saleVat = regime.taxedSale ? (saleInclVat ? salePrice - salePrice / (1 + vatGeneral) : salePrice * vatGeneral) : 0;
  const saleReceived = regime.taxedSale && !saleInclVat ? salePrice + saleVat : salePrice;
  const saleNet = saleReceived - saleVat;
  const saleCosts = salePrice * (p.exit.saleCostsPct ?? 0) + (p.exit.saleCostsFixed ?? 0);
  const vacancyRate = p.rent?.vacancyRate ?? 0;

  for (let m = 0; m <= N; m++) {
    const lease = leaseAt(p, m, increase);
    const rent = lease.rent;
    const vacancy = rent * vacancyRate;
    const opex = opexAt(p, m, ded) + lease.reletCost;
    let interest = 0;
    let principalRepaid = 0;
    let balance = 0;
    for (let i = 0; i < schedules.length; i++) {
      if (m >= 1) {
        interest += schedules[i][m - 1].interest;
        principalRepaid += schedules[i][m - 1].principal;
        balance += schedules[i][m - 1].balanceAfter;
      } else balance += principals[i];
    }
    // Betaald wordt altijd inclusief btw; aftrekbare btw komt later terug (vatRefund).
    const acqItems = costItemsAt(p.acquisitionCosts, m).reduce((s, c) => s + splitVat(c.amount, c.vatRate, c.exclVat).gross, 0);
    const acquisition = m === 0 ? p.purchasePrice + purchaseVat + transferTax + loanCosts + acqItems : acqItems;
    const investments = costItemsAt(p.investments, m).reduce((s, c) => s + splitVat(c.amount, c.vatRate, c.exclVat).gross, 0);
    const loanDrawdown = m === 0 ? principals.reduce((a, b) => a + b, 0) : 0;
    const vatRefund = refunds.get(m) ?? 0;
    const vatOnSale = m === N ? saleVat : 0;
    const vatRevision = m === N ? saleRevision : 0;
    const sale = m === N ? saleReceived - saleCosts - balance : 0;
    const equityCashflow = rent - vacancy - opex - interest - principalRepaid - acquisition - investments + loanDrawdown + vatRefund + sale - vatOnSale - vatRevision;
    months.push({
      month: m,
      date: addMonths(p.deliveryDate, m),
      rent,
      vacancy,
      operatingCosts: opex,
      interest,
      principalRepaid,
      loanBalance: balance,
      investments,
      acquisition,
      loanDrawdown,
      tax: 0,
      sale,
      vatRefund,
      vatOnSale,
      vatRevision,
      equityCashflow,
    });
  }

  // --- Belastingen
  const taxByYear: Record<number, Record<string, number>> = {};
  const persons = p.tax.hasFiscalPartner ? 2 : 1;
  const bookTax = (year: number, amount: number, label: string) => {
    let idx = months.findIndex((r) => Number(r.date.slice(0, 4)) === year && r.date.slice(5, 7) === '12');
    if (idx < 0 || idx > N) idx = N;
    months[idx].tax += amount;
    months[idx].equityCashflow -= amount;
    taxByYear[year] = taxByYear[year] ?? {};
    taxByYear[year][label] = (taxByYear[year][label] ?? 0) + amount;
  };

  const exitDate = months[N].date;
  const firstYear = yearOf(p, 0);
  const lastYear = yearOf(p, N);

  if (p.structure === 'prive') {
    const growth = p.exit.annualValueGrowth ?? 0;
    const table = ctx.table('box3.leegwaarderatio', p.deliveryDate);
    const savings = p.tax.box3OtherSavings ?? 0;
    for (let y = firstYear + 1; y <= lastYear; y++) {
      const peildatum = `${y}-01-01`;
      if (!(p.deliveryDate < peildatum && exitDate > peildatum)) continue;
      // laatste maand voor de peildatum
      let mIdx = 0;
      for (let m = 0; m <= N; m++) if (months[m].date < peildatum) mIdx = m;
      const woz = p.wozValue * Math.pow(1 + growth, y - firstYear);
      const rentedAtPeildatum = months[mIdx].rent > 0 || rentAt(p, mIdx + 1, increase) > 0;
      let ratio = 1;
      // Leegwaarderatio geldt alleen voor verhuurde woningen; een bedrijfspand telt voor de volle WOZ-waarde.
      if (rentedAtPeildatum && !p.rent?.relatedPartyBelowMarket && p.propertyKind === 'woning') {
        const annualRent = rentAt(p, mIdx + 1, increase) * 12;
        ratio = leegwaarderatio(table, annualRent, woz);
      }
      const propertyValue = woz * ratio;
      const debts = months[mIdx].loanBalance;
      const without = box3ForfaitTax(ctx, y, { savings, otherAssets: 0, debts: 0 }, persons);
      const withProject = box3ForfaitTax(ctx, y, { savings, otherAssets: propertyValue, debts }, persons);
      ctx.get('box3.stelsel', peildatum);
      bookTax(y, withProject.tax - without.tax, 'box3');
      taxByYear[y].box3_waarde_woning = propertyValue;
      taxByYear[y].box3_leegwaarderatio = ratio;
      taxByYear[y].box3_schulden = debts;
    }
    warnings.push({
      code: 'box3_tegenbewijs',
      severity: 'info',
      message: 'Box 3 is berekend met het forfait. Via de tegenbewijsregeling kan belasting over een lager werkelijk rendement mogelijk zijn; die berekening zit nog niet in de rekenkern.',
    });
    warnings.push({
      code: 'box3_woz_schatting',
      severity: 'info',
      message: 'WOZ-waarden voor latere jaren zijn geschat met de opgegeven waardegroei.',
    });
    if (p.strategy === 'buy_renovate_sell') {
      warnings.push({
        code: 'resultaat_overige_werkzaamheden',
        severity: 'waarschuwing',
        message: 'Kopen, verbouwen en snel verkopen in prive kan door de Belastingdienst worden gezien als resultaat uit overige werkzaamheden of winst uit onderneming (box 1, tot 49,5%), zeker bij herhaling of eigen vakkennis. De rekenkern rekent hier box 3; laat dit toetsen door een fiscalist.',
      });
    }
  } else {
    // BV: vennootschapsbelasting per jaar met verliesverrekening, verkoopwinst bij exit, optioneel dividend in box 2.
    const capitalised =
      p.purchasePrice +
      (ded ? 0 : purchaseVat) +
      transferTax +
      p.acquisitionCosts.filter((c) => c.taxTreatment === 'activeren' || c.taxTreatment === 'afschrijven').reduce((s, c) => s + costOf(c.amount, c, ded), 0) +
      p.investments.filter((c) => c.taxTreatment === 'activeren' || c.taxTreatment === 'afschrijven').reduce((s, c) => s + costOf(c.amount, c, ded), 0);
    const loanCostPerMonth = p.loans.map((l, i) => ({ total: l.costs ?? 0, perMonth: (l.costs ?? 0) / l.termMonths, idx: i }));
    let carryLoss = 0;
    for (let y = firstYear; y <= lastYear; y++) {
      const rows = months.filter((r) => Number(r.date.slice(0, 4)) === y);
      let profit = rows.reduce((s, r) => s + r.rent - r.vacancy - r.operatingCosts - r.interest, 0);
      profit -= p.acquisitionCosts.filter((c) => c.taxTreatment === 'direct_aftrekbaar' && rows.some((r) => r.month === (c.month ?? 0))).reduce((s, c) => s + costOf(c.amount, c, ded), 0);
      profit -= p.investments.filter((c) => c.taxTreatment === 'direct_aftrekbaar' && rows.some((r) => r.month === (c.month ?? 0))).reduce((s, c) => s + costOf(c.amount, c, ded), 0);
      const monthsWithLoan = rows.filter((r) => r.month >= 1).length;
      profit -= loanCostPerMonth.reduce((s, l) => s + l.perMonth * monthsWithLoan, 0);
      if (y === lastYear) {
        const amortised = loanCostPerMonth.reduce((s, l) => s + l.perMonth * N, 0);
        profit -= Math.max(0, loanCosts - amortised); // restant afsluitkosten bij aflossing
        profit += saleNet - saleCosts - capitalised - saleRevision; // boekwinst (verkoop exclusief btw; herzienings-btw is kosten)
      }
      let taxable = profit;
      if (taxable > 0 && carryLoss > 0) {
        const use = Math.min(carryLoss, taxable);
        taxable -= use;
        carryLoss -= use;
      } else if (taxable < 0) {
        carryLoss += -taxable;
        taxable = 0;
      }
      const t = vpb(ctx, y, taxable);
      bookTax(y, t, 'vpb');
      taxByYear[y].vpb_winst = profit;
      taxByYear[y].vpb_belastbaar = taxable;
    }
    warnings.push({
      code: 'bv_afschrijving',
      severity: 'info',
      message: 'Geen afschrijving op het pand gerekend: bij verhuurd vastgoed is de bodemwaarde gelijk aan de WOZ-waarde, waardoor afschrijving meestal niet mogelijk is.',
    });
    // Dividend bij exit
    const equityIn = -months.filter((r) => r.equityCashflow < 0 && r.month === 0).reduce((s, r) => s + r.equityCashflow, 0);
    const profitAfterVpb = months.reduce((s, r) => s + r.equityCashflow, 0);
    if (p.tax.distributeAtExit) {
      const dividend = Math.max(0, profitAfterVpb);
      const t = box2(ctx, lastYear, dividend, persons);
      bookTax(lastYear, t, 'box2');
      taxByYear[lastYear].box2_dividend = dividend;
      taxByYear[lastYear].terugbetaling_kapitaal = equityIn;
    } else {
      warnings.push({
        code: 'bv_latente_box2',
        severity: 'waarschuwing',
        message: 'Winst blijft in de BV. Bij latere uitkering volgt box 2-heffing; de uitkomst is dus het resultaat in de BV, niet privé beschikbaar.',
      });
    }
  }

  // --- Jaaroverzicht
  const years: YearRow[] = [];
  for (let y = firstYear; y <= lastYear; y++) {
    const rows = months.filter((r) => Number(r.date.slice(0, 4)) === y);
    years.push({
      year: y,
      rent: rows.reduce((s, r) => s + r.rent - r.vacancy, 0),
      operatingCosts: rows.reduce((s, r) => s + r.operatingCosts, 0),
      interest: rows.reduce((s, r) => s + r.interest, 0),
      principalRepaid: rows.reduce((s, r) => s + r.principalRepaid, 0),
      tax: rows.reduce((s, r) => s + r.tax, 0),
      equityCashflow: rows.reduce((s, r) => s + r.equityCashflow, 0),
      taxDetail: taxByYear[y] ?? {},
    });
  }

  checkLocalRules(ctx, p, warnings);
  checkRentRegulation(ctx, p, warnings);
  checkBagAddress(p, warnings);
  checkEnergyLabel(ctx, p, exitDate, warnings);

  const metrics = computeMetrics(p, months, transferTax, principals, loanCosts, salePrice, ded, purchaseVat, saleRevision);

  // Break-even verkoopprijs (winst na belasting = 0)
  metrics.breakEvenSalePrice = null;
  if (!options.skipBreakEven) {
    const g = (price: number) => analyze({ ...p, exit: { ...p.exit, salePrice: price, salePriceFactor: 1 } }, lib, { ...options, skipBreakEven: true }).metrics.totalProfitAfterTax;
    const be = bisect(g, 0, Math.max(p.purchasePrice, salePrice) * 3, 1);
    metrics.breakEvenSalePrice = be;
  }
  if (metrics.perM2 && metrics.breakEvenSalePrice !== null) metrics.perM2.breakEvenSale = metrics.breakEvenSalePrice / p.livingAreaM2!;

  return {
    engineVersion: ENGINE_VERSION,
    input: p,
    months,
    years,
    metrics,
    warnings: [...ctx.warnings, ...(ctx.extrapolationWarning() ? [ctx.extrapolationWarning()!] : []), ...warnings],
    usedParameters: [...ctx.used.values()],
    vatRevisionItems: revisionItems,
  };
}

function computeMetrics(p: ProjectInput, months: MonthRow[], transferTax: number, principals: number[], loanCosts: number, salePrice: number, ded: boolean, purchaseVat = 0, vatRevisionOnSale = 0): Metrics {
  const totalLoans = principals.reduce((a, b) => a + b, 0);
  const items = [...p.acquisitionCosts, ...p.investments];
  const acqCosts = p.acquisitionCosts.reduce((s, c) => s + costOf(c.amount, c, ded), 0);
  const inv = p.investments.reduce((s, c) => s + costOf(c.amount, c, ded), 0);
  const vatTotal = items.reduce((s, c) => s + splitVat(c.amount, c.vatRate, c.exclVat).vat, 0) + purchaseVat;
  const vatPrefinanced = ded ? vatTotal : 0;
  const purchaseCost = p.purchasePrice + (ded ? 0 : purchaseVat);
  const totalInvestment = purchaseCost + transferTax + acqCosts + loanCosts + inv;
  // Voorgeschoten btw moet je wel eerst kunnen betalen.
  const requiredEquity = totalInvestment + vatPrefinanced - totalLoans;
  const y1 = months.filter((r) => r.month >= 1 && r.month <= 12);
  const grossAnnualRent = (p.rent && p.strategy === 'buy_hold' ? p.rent.monthlyRent : 0) * 12;
  const effRent = y1.reduce((s, r) => s + r.rent - r.vacancy, 0);
  const opex = y1.reduce((s, r) => s + r.operatingCosts, 0);
  const noi = effRent - opex;
  const ds = y1.reduce((s, r) => s + r.interest + r.principalRepaid, 0);
  const preTax = noi - ds;
  const y1tax = y1.reduce((s, r) => s + r.tax, 0);
  const nMonthsY1 = Math.max(1, y1.length);
  const cashflows = months.map((r) => r.equityCashflow);
  const totalProfit = cashflows.reduce((a, b) => a + b, 0);
  const totalTax = months.reduce((s, r) => s + r.tax, 0);
  const vac = p.rent?.vacancyRate ?? 0;
  const mv = p.marketValue ?? p.purchasePrice;
  return {
    totalInvestment,
    transferTax,
    requiredEquity,
    requiredEquityInclBuffer: requiredEquity + (p.equityBuffer ?? 0),
    grossAnnualRent,
    noiYear1: noi,
    debtServiceYear1: ds,
    bar: grossAnnualRent > 0 ? grossAnnualRent / p.purchasePrice : null,
    nar: grossAnnualRent > 0 ? (grossAnnualRent * (1 - vac) - opex) / (purchaseCost + transferTax + acqCosts) : null,
    narAllIn: grossAnnualRent > 0 ? (grossAnnualRent * (1 - vac) - opex) / (purchaseCost + transferTax + acqCosts + inv) : null,
    walt: p.strategy === 'buy_hold' && p.rent?.lease?.contractEnd ? Math.max(0, (monthsUntil(p.deliveryDate, p.rent.lease.contractEnd) ?? 0) / 12) : null,
    purchaseVat,
    vatRevisionOnSale,
    vatPrefinanced,
    vatNonDeductible: ded ? 0 : vatTotal,
    dscr: ds > 0 && grossAnnualRent > 0 ? noi / ds : null,
    ltv: mv > 0 ? totalLoans / mv : null,
    monthlyCashflowYear1BeforeTax: preTax / nMonthsY1,
    monthlyCashflowYear1AfterTax: (preTax - y1tax) / nMonthsY1,
    cashOnCashYear1: requiredEquity > 0 && y1.length === 12 ? (preTax - y1tax) / requiredEquity : null,
    totalProfitAfterTax: totalProfit,
    roi: requiredEquity > 0 ? totalProfit / requiredEquity : null,
    irr: irrMonthly(cashflows),
    npv: p.discountRate !== undefined ? npvMonthly(cashflows, p.discountRate) : null,
    breakEvenMonthlyRent: p.strategy === 'buy_hold' && vac < 1 ? (opex + ds) / (12 * (1 - vac)) : null,
    breakEvenSalePrice: null,
    salePrice,
    totalTax,
    perM2:
      p.livingAreaM2 && p.livingAreaM2 > 0
        ? {
            purchase: p.purchasePrice / p.livingAreaM2,
            totalInvestment: totalInvestment / p.livingAreaM2,
            investments: inv / p.livingAreaM2,
            sale: salePrice / p.livingAreaM2,
            breakEvenSale: null,
            rentPerMonth: p.rent && p.strategy === 'buy_hold' ? p.rent.monthlyRent / p.livingAreaM2 : null,
          }
        : null,
  };
}
