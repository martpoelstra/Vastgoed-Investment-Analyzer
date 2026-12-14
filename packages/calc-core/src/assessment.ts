// Investeringstoets: beoordeelt een project zoals een ontwikkelaar/belegger dat doet voor een bod.
// De grenzen zijn vuistregels uit de praktijk, geen wettelijke normen. Ze zijn aanpasbaar via Thresholds.
import type { AnalysisResult, ProjectInput } from './types.ts';
import type { ParameterLibrary } from './params.ts';
import { analyze, normalizeInput, type AnalyzeOptions } from './analyze.ts';
import { applyOverrides, maxPurchasePrice, profitOnCost, type PriceConstraints } from './scenarios.ts';
import { describeBasis, valueProject, type GroupValuation, type ProjectValuation } from './valuation.ts';

export type CheckStatus = 'goed' | 'let_op' | 'slecht' | 'onbekend' | 'info';

export interface Check {
  id: string;
  label: string;
  status: CheckStatus;
  /** Kort de gemeten waarde, bijv. "92% van markt". */
  value: string;
  /** Een of twee zinnen uitleg in gewone taal. */
  explanation: string;
  /** Telt mee in het eindoordeel als dit slecht is. */
  critical: boolean;
  /** Optionele lijst (onderzoekspunten). */
  items?: string[];
}

export interface Thresholds {
  priceVsMarket: { good: number; warn: number };
  profitOnCost: { good: number; warn: number };
  safetyMargin: { good: number; warn: number };
  rentVsMarketMax: number;
  /** Verkoopwaarde minus alle investeringen, als fractie van de investering. */
  spread: { good: number; warn: number };
  bar: { good: number; warn: number };
  cashflowFloor: number;
  dscr: { good: number; warn: number };
  stressRateDelta: number;
  stressDscr: { good: number; warn: number };
  ltv: { good: number; warn: number };
  irrBelowTarget: number;
  contingency: { good: number; warn: number };
  /** Resterende looptijd huurcontract (jaren), commercieel vastgoed. */
  walt: { good: number; warn: number };
  /** Afwijkende vuistregels voor commercieel vastgoed (bankeisen zijn strenger). */
  commercial?: Partial<Omit<Thresholds, 'commercial'>>;
}

/** Vuistregels; zie docs voor toelichting. Aanpasbaar per gebruiker. */
export const DEFAULT_THRESHOLDS: Thresholds = {
  priceVsMarket: { good: 0.95, warn: 1.05 },
  profitOnCost: { good: 0.15, warn: 0.08 },
  safetyMargin: { good: 0.15, warn: 0.05 },
  rentVsMarketMax: 1.1,
  spread: { good: 0.1, warn: 0 },
  bar: { good: 0.06, warn: 0.045 },
  cashflowFloor: -150,
  dscr: { good: 1.25, warn: 1.0 },
  stressRateDelta: 0.02,
  stressDscr: { good: 1.0, warn: 0.8 },
  ltv: { good: 0.7, warn: 0.8 },
  irrBelowTarget: 0.03,
  contingency: { good: 0.1, warn: 0.05 },
  walt: { good: 5, warn: 2 },
  // Banken financieren commercieel vastgoed doorgaans tot 55-60% van de waarde en eisen een DSCR van 1,2-1,3.
  commercial: { ltv: { good: 0.6, warn: 0.7 }, dscr: { good: 1.3, warn: 1.2 } },
};

export interface AssessmentProfile {
  equityAvailable?: number | null;
  minMonthlyCashflow?: number | null;
  targetIrr?: number | null;
}

export interface BidVariant {
  maxPrice: number | null;
  perM2: number | null;
  binding: string | null;
  /** Reden als deze variant niet te berekenen is. */
  unavailable?: string;
}

export interface Assessment {
  verdict: { level: 'interessant' | 'voorwaardelijk' | 'niet_doen' | 'onvolledig'; title: string; text: string };
  bid: BidVariant & {
    constraints: PriceConstraints;
    /** Hoogste koopsom waarbij de bankeis (DSCR) nog gehaald wordt; los van je rendementseis. */
    financeLimit: number | null;
    /** Bod als je niet verbouwt (alleen als er een verbouwing in het project zit). */
    withoutRenovation: BidVariant | null;
    /** Hoogste koopsom binnen je marge onder de marktwaarde (vergelijkbare woningen in dezelfde staat). */
    marketLimit: number | null;
  };
  /** Waardering op basis van vergelijkbare woningen. */
  valuation: ProjectValuation;
  checks: Check[];
  /** Null als er te weinig gegevens zijn om te rekenen. */
  result: AnalysisResult | null;
  /** Velden die nog ingevuld moeten worden om te kunnen rekenen. */
  missing: string[];
}

const eur = (x: number) => '€ ' + Math.round(x).toLocaleString('nl-NL');
const pct = (x: number) => (x * 100).toLocaleString('nl-NL', { maximumFractionDigits: 1 }) + '%';
const num = (x: number) => x.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const BINDING_LABEL: Record<string, string> = {
  eigen_vermogen: 'je beschikbare eigen vermogen',
  maandcashflow: 'je minimale maandcashflow',
  dscr: 'de bankeis (DSCR van minimaal 1,25)',
  doelrendement: 'je doelrendement',
  winst_op_kosten: 'een winst op kosten van minimaal 15%',
};

function band(value: number, good: number, warn: number, higherIsBetter = true): CheckStatus {
  if (higherIsBetter) return value >= good ? 'goed' : value >= warn ? 'let_op' : 'slecht';
  return value <= good ? 'goed' : value <= warn ? 'let_op' : 'slecht';
}

/** Welke gegevens ontbreken om überhaupt te kunnen rekenen. */
export function missingRequired(input: ProjectInput): string[] {
  const p = normalizeInput(input);
  const out: string[] = [];
  if (!(p.purchasePrice > 0)) out.push('koopsom (of koopsom per m² met oppervlakte)');
  if (!(p.wozValue > 0)) out.push('WOZ-waarde (WOZ-waardeloket)');
  if (p.strategy === 'buy_hold' && !(p.rent && p.rent.monthlyRent > 0)) out.push(p.propertyKind === 'niet_woning' ? 'huur (per jaar of per maand)' : 'huur per maand');
  if (p.strategy === 'buy_renovate_sell' && !(p.exit.salePrice && p.exit.salePrice > 0)) out.push('verkoopprijs (of verkoopprijs per m² met oppervlakte)');
  return out;
}

/** Project zonder verbouwing: investeringen weg, verkoop zonder verbouwing (als die bekend is). */
export function withoutRenovation(input: ProjectInput): { input: ProjectInput | null; reason?: string } {
  const p = normalizeInput(input);
  if (p.investments.reduce((s, c) => s + c.amount, 0) <= 0) return { input: null, reason: 'geen verbouwing in dit project' };
  const q: ProjectInput = structuredClone(p);
  q.investments = [];
  q.investmentValueUplift = 0;
  if (p.strategy === 'buy_renovate_sell') {
    if (!p.exit.salePriceWithoutRenovation) return { input: null, reason: 'vul de verkoopwaarde zonder verbouwing in' };
    q.exit = { ...q.exit, salePrice: p.exit.salePriceWithoutRenovation };
  }
  return { input: q };
}

/** Volledige investeringstoets met eindoordeel en biedadvies. */
export function assess(input: ProjectInput, lib: ParameterLibrary, profile: AssessmentProfile = {}, thresholds: Thresholds = DEFAULT_THRESHOLDS, options: AnalyzeOptions = {}): Assessment {
  const p = normalizeInput(input);
  const commercial = p.propertyKind === 'niet_woning';
  const t: Thresholds = commercial ? { ...thresholds, walt: thresholds.walt ?? DEFAULT_THRESHOLDS.walt, ...(thresholds.commercial ?? DEFAULT_THRESHOLDS.commercial) } : { ...thresholds, walt: thresholds.walt ?? DEFAULT_THRESHOLDS.walt };
  const valuation = valueProject(p, options.asOf ?? new Date().toISOString().slice(0, 10));
  const missing = missingRequired(input);
  if (missing.length) {
    return {
      verdict: { level: 'onvolledig', title: 'Nog niet te beoordelen', text: `Vul eerst in: ${missing.join(', ')}. De app rekent niet met verzonnen waarden.` },
      bid: { maxPrice: null, perM2: null, binding: null, constraints: {}, financeLimit: null, withoutRenovation: null, marketLimit: null },
      valuation,
      checks: [],
      result: null,
      missing,
    };
  }
  const r = analyze(input, lib, options);
  const m = r.metrics;
  const bh = p.strategy === 'buy_hold';
  const area = p.livingAreaM2 && p.livingAreaM2 > 0 ? p.livingAreaM2 : null;
  const checks: Check[] = [];
  const add = (c: Check) => checks.push(c);

  // 1. Aankoopprijs t.o.v. markt: bij voorkeur vergelijkbare woningen in dezelfde staat, anders eigen invoer.
  const buyVal = valuation.aankoop;
  const marketPerM2 = buyVal.perM2?.median ?? p.market?.salePricePerM2 ?? null;
  const marketBasis = buyVal.perM2 ? `Referentie: ${describeBasis(buyVal)}.` : 'Referentie: je eigen invoer van de marktprijs per m².';
  if (area && marketPerM2) {
    const ratio = m.perM2!.purchase / marketPerM2;
    add({
      id: 'prijs_markt', label: 'Aankoopprijs t.o.v. markt', critical: false,
      status: buyVal.reliability === 'laag' && ratio > t.priceVsMarket.good ? 'let_op' : band(ratio, t.priceVsMarket.good, t.priceVsMarket.warn, false),
      value: `${eur(m.perM2!.purchase)}/m² = ${pct(ratio)} van markt`,
      explanation: (ratio <= t.priceVsMarket.good
        ? 'Je koopt onder de marktprijs per m² van vergelijkbare woningen: dat is je eerste buffer.'
        : ratio <= t.priceVsMarket.warn ? 'Je koopt rond de marktprijs: de winst moet uit huur of verbetering komen, niet uit de aankoop.'
        : 'Je betaalt meer dan vergelijkbare woningen per m². Onderbouw waarom, of bied lager.') + ` ${marketBasis}${buyVal.perM2 && buyVal.reliability === 'laag' ? ' Betrouwbaarheid laag: vooral vraagprijzen.' : ''}`,
    });
  } else {
    add({ id: 'prijs_markt', label: 'Aankoopprijs t.o.v. markt', critical: false, status: 'onbekend', value: 'geen referentie',
      explanation: commercial
        ? 'Commercieel vastgoed wordt gewaardeerd op huur en marktrendement; die waardering volgt in een volgende stap. Vul zo lang je eigen marktprijs per m² in.'
        : area
        ? `Voeg vergelijkbare woningen toe in dezelfde staat als deze woning (minimaal ${valuation.criteria.minCount}). ${buyVal.notes.join(' ')}`.trim()
        : 'Vul de woonoppervlakte in en voeg vergelijkbare woningen toe.' });
  }

  // 1b. Verkoopprijs onderbouwd met vergelijkbare woningen in de staat waarin je verkoopt.
  const sellVal: GroupValuation = bh ? valuation.aankoop : valuation.verkoop;
  if (sellVal.value && m.salePrice > 0) {
    const v = sellVal.value;
    const status = m.salePrice <= v.verwacht * 1.005 ? 'goed' : m.salePrice <= v.optimistisch ? 'let_op' : 'slecht';
    add({
      id: 'verkoop_onderbouwd', label: 'Verkoopprijs t.o.v. vergelijkbare woningen', critical: !bh, status,
      value: `${eur(m.salePrice)} vs ${eur(v.voorzichtig)}–${eur(v.optimistisch)}`,
      explanation: (status === 'goed'
        ? 'Je verwachte verkoopprijs ligt niet boven de mediaan van vergelijkbare woningen. Dat is een onderbouwde aanname.'
        : status === 'let_op' ? `Je rekent met een verkoopprijs boven de mediaan (${eur(v.verwacht)}). Dat kan, maar dan moet de woning bij de betere van de vergelijkbare horen.`
        : `Je rekent met meer dan de duurste vergelijkbare woningen (${eur(v.optimistisch)}). Die verkoopprijs is niet onderbouwd.`)
        + ` Basis: ${describeBasis(sellVal)}.${bh ? ' Bij kopen en verhuren vergelijkt de app met woningen in de huidige staat.' : ''}`,
    });
  } else if (!bh && !commercial) {
    add({ id: 'verkoop_onderbouwd', label: 'Verkoopprijs t.o.v. vergelijkbare woningen', critical: false, status: 'onbekend', value: 'niet onderbouwd',
      explanation: `Voeg vergelijkbare woningen toe in de staat waarin je verkoopt (na de verbouwing). ${sellVal.notes.join(' ')}`.trim() });
  }

  // 2. Marge aankoop-verkoop (na alle kosten)
  const spread = m.salePrice - m.totalInvestment;
  add({
    id: 'marge', label: 'Marge aankoop–verkoop', critical: !bh,
    status: band(m.totalInvestment > 0 ? spread / m.totalInvestment : 0, t.spread.good, t.spread.warn),
    value: area ? `${eur(m.perM2!.sale)}/m² verkoop vs ${eur(m.perM2!.totalInvestment)}/m² all-in` : `${eur(m.salePrice)} vs ${eur(m.totalInvestment)} all-in`,
    explanation: spread > 0
      ? `De verwachte verkoopwaarde ligt ${eur(spread)} (${pct(spread / m.totalInvestment)}) boven alles wat je erin stopt (aankoop, kosten, verbouwing). Daar moeten de rente en lasten tijdens het bezit nog vanaf; vuistregel: minstens ${pct(t.spread.good)}.`
      : `De verwachte verkoopwaarde ligt ${eur(-spread)} onder alles wat je erin stopt. Het rendement moet dan volledig uit huur komen.`,
  });

  // 3. Winst op kosten (verbouwen en verkopen)
  if (!bh) {
    const poc = profitOnCost(m);
    add({
      id: 'winst_op_kosten', label: 'Winst op kosten', critical: true,
      status: band(poc, t.profitOnCost.good, t.profitOnCost.warn), value: pct(poc),
      explanation: `Winst voor belasting van ${eur(m.totalProfitAfterTax + m.totalTax)} op een investering van ${eur(m.totalInvestment)}. Ontwikkelaars mikken op minstens ${pct(t.profitOnCost.good)} om tegenvallers en risico te dekken.`,
    });
  }

  // 4. Veiligheidsmarge verkoop
  if (m.breakEvenSalePrice !== null && m.salePrice > 0) {
    const sm = (m.salePrice - m.breakEvenSalePrice) / m.salePrice;
    add({
      id: 'veiligheidsmarge', label: 'Veiligheidsmarge verkoop', critical: true,
      status: band(sm, t.safetyMargin.good, t.safetyMargin.warn), value: pct(sm),
      explanation: sm > 0
        ? `De verkoopprijs mag ${pct(sm)} lager uitvallen (tot ${eur(m.breakEvenSalePrice)}${area ? `, ${eur(m.breakEvenSalePrice / area)}/m²` : ''}) voordat je verlies maakt.`
        : `Al bij de verwachte verkoopprijs maak je verlies; je hebt minstens ${eur(m.breakEvenSalePrice)} nodig om quitte te spelen.`,
    });
  }

  if (bh) {
    // 5. Huur t.o.v. markt (woning: ook WWS)
    if (commercial) {
      if (area && p.market?.rentPerM2PerMonth && m.perM2?.rentPerMonth) {
        const ratio = m.perM2.rentPerMonth / p.market.rentPerM2PerMonth;
        add({ id: 'huur', label: 'Huur t.o.v. markt', critical: false, status: ratio > t.rentVsMarketMax ? 'let_op' : 'goed',
          value: `${num(m.perM2.rentPerMonth * 12)} €/m² per jaar = ${pct(ratio)} van markt`,
          explanation: ratio > t.rentVsMarketMax ? 'De huur ligt ruim boven de markthuur. Bij herverhuur of huurprijsherziening kan die dalen; reken ook met de markthuur.' : 'De huur past bij de markthuur.' });
      } else {
        add({ id: 'huur', label: 'Huur t.o.v. markt', critical: false, status: 'onbekend', value: area && m.perM2?.rentPerMonth ? `${num(m.perM2.rentPerMonth * 12)} €/m² per jaar` : 'geen referentie',
          explanation: 'Vul een markthuur per m² in (vergelijkbare panden, makelaar) om te zien of de huur houdbaar is bij herverhuur.' });
      }
      // 5b. WALT
      if (m.walt === null) {
        add({ id: 'walt', label: 'Looptijd huurcontract (WALT)', critical: false, status: 'onbekend', value: 'onbekend', explanation: 'Vul de einddatum van het huurcontract in (of het eerste moment waarop de huurder kan opzeggen).' });
      } else {
        add({ id: 'walt', label: 'Looptijd huurcontract (WALT)', critical: false, status: band(m.walt, t.walt.good, t.walt.warn), value: `${num(m.walt)} jaar`,
          explanation: m.walt >= t.walt.good ? 'Lang lopend contract: de huur is voor jaren zeker en banken financieren makkelijker.'
            : m.walt >= t.walt.warn ? 'Het contract loopt binnen een paar jaar af. Reken met leegstand en herverhuurkosten en check de opzegmogelijkheden.'
            : 'Het contract loopt binnenkort af: de waarde hangt af van herverhuur. Banken zijn hier terughoudend.' });
      }
    } else {
    const overMax = r.warnings.find((w) => w.code === 'huur_boven_maximum');
    const wwsUnknown = r.warnings.some((w) => w.code === 'wws_onbekend');
    if (overMax) {
      add({ id: 'huur', label: 'Huur t.o.v. markt en WWS', critical: true, status: 'slecht', value: 'boven WWS-maximum', explanation: overMax.message });
    } else if (area && p.market?.rentPerM2PerMonth && m.perM2?.rentPerMonth) {
      const ratio = m.perM2.rentPerMonth / p.market.rentPerM2PerMonth;
      add({
        id: 'huur', label: 'Huur t.o.v. markt en WWS', critical: false,
        status: ratio > t.rentVsMarketMax ? 'let_op' : wwsUnknown ? 'let_op' : 'goed',
        value: `${num(m.perM2.rentPerMonth)} €/m² = ${pct(ratio)} van markt`,
        explanation: ratio > t.rentVsMarketMax ? 'Je rekent met een huur ruim boven vergelijkbare woningen. Reken ook met de marktreferentie.' : wwsUnknown ? 'Huur past bij de markt, maar de WWS-punten ontbreken: controleer of deze huur wettelijk mag.' : 'Huur past bij de markt en binnen de wettelijke grens.',
      });
    } else {
      add({ id: 'huur', label: 'Huur t.o.v. markt en WWS', critical: false, status: wwsUnknown ? 'onbekend' : 'let_op', value: area && m.perM2?.rentPerMonth ? `${num(m.perM2.rentPerMonth)} €/m² per maand` : 'geen referentie',
        explanation: wwsUnknown ? 'Vul de WWS-punten in (Huurprijscheck) en een referentiehuur per m² uit de buurt.' : 'Huur valt binnen de wettelijke grens. Vul een referentiehuur per m² in om te zien of hij realistisch is.' });
    }

    }

    // 6. BAR
    if (m.bar !== null) add({ id: 'bar', label: 'Bruto aanvangsrendement (BAR)', critical: false, status: band(m.bar, t.bar.good, t.bar.warn), value: pct(m.bar),
      explanation: `De jaarhuur is ${pct(m.bar)} van de koopsom. Een snelle eerste maatstaf: onder ${pct(t.bar.warn)} is verhuur zelden rendabel met een lening.` });

    // 7. Maandcashflow
    const minCf = profile.minMonthlyCashflow ?? 0;
    const cf = m.monthlyCashflowYear1AfterTax;
    add({ id: 'cashflow', label: 'Maandcashflow', critical: true, status: cf >= minCf ? 'goed' : cf >= t.cashflowFloor ? 'let_op' : 'slecht', value: `${eur(cf)} per maand`,
      explanation: cf >= minCf ? `Na rente, aflossing, kosten en belasting houd je ${eur(cf)} per maand over.` : `Je moet ${eur(-cf)} per maand bijleggen${minCf > 0 ? ` (je minimum is ${eur(minCf)})` : ''}. Dat drukt op je buffer en maakt je afhankelijk van waardestijging.` });

    // 8. DSCR
    if (m.dscr !== null) add({ id: 'dscr', label: 'DSCR (dekking leninglasten)', critical: true, status: band(m.dscr, t.dscr.good, t.dscr.warn), value: num(m.dscr),
      explanation: m.dscr >= 1 ? `De netto huur dekt de rente en aflossing ${num(m.dscr)} keer. Banken willen meestal minstens 1,2 tot 1,3.` : 'De netto huur dekt de rente en aflossing niet. Een bank financiert dit waarschijnlijk niet zo.' });
  }

  // 9. Stresstest rente
  const stressed = analyze(applyOverrides(input, { rateDelta: t.stressRateDelta }), lib, { ...options, skipBreakEven: true }).metrics;
  if (bh && stressed.dscr !== null) {
    add({ id: 'stress', label: `Stresstest rente +${pct(t.stressRateDelta)}`, critical: false, status: band(stressed.dscr, t.stressDscr.good, t.stressDscr.warn),
      value: `DSCR ${num(stressed.dscr)}, ${eur(stressed.monthlyCashflowYear1AfterTax)}/mnd`,
      explanation: `Als de rente bij herfinanciering ${pct(t.stressRateDelta)} hoger is, wordt je cashflow ${eur(stressed.monthlyCashflowYear1AfterTax)} per maand.` });
  } else if (!bh) {
    add({ id: 'stress', label: `Stresstest rente +${pct(t.stressRateDelta)}`, critical: false, status: stressed.totalProfitAfterTax > 0 ? 'goed' : 'let_op',
      value: `winst ${eur(stressed.totalProfitAfterTax)}`, explanation: `Bij ${pct(t.stressRateDelta)} hogere rente blijft er ${eur(stressed.totalProfitAfterTax)} winst na belasting over.` });
  }

  // 10. LTV
  if (m.ltv !== null && m.ltv > 0) add({ id: 'ltv', label: 'LTV (lening t.o.v. waarde)', critical: false, status: band(m.ltv, t.ltv.good, t.ltv.warn, false), value: pct(m.ltv),
    explanation: m.ltv <= t.ltv.good ? 'Ruime marge tussen lening en waarde: een prijsdaling kun je opvangen.' : 'Hoge financiering: een kleine waardedaling raakt direct je eigen vermogen, en niet elke bank leent zoveel.' });

  // 11. Rendement (IRR)
  const target = profile.targetIrr ?? null;
  if (m.irr !== null) add({ id: 'irr', label: 'Rendement op eigen geld (IRR)', critical: false,
    status: target === null || !bh ? 'info' : band(m.irr, target, target - t.irrBelowTarget), value: pct(m.irr) + (target !== null && bh ? ` (doel ${pct(target)})` : ''),
    explanation: !bh ? 'Bij kort verbouwen en verkopen zegt de jaar-IRR weinig; kijk naar de winst op kosten.' : `Gemiddeld jaarrendement op je eigen inleg na belasting, inclusief verkoop. ${target !== null && m.irr < target ? 'Lager dan je doel: een spaarrekening of aflossen is dan een serieus alternatief.' : ''}`.trim() });

  // 12. Eigen vermogen
  const eq = profile.equityAvailable ?? null;
  add({ id: 'eigen_vermogen', label: 'Eigen vermogen', critical: true,
    status: eq === null ? 'onbekend' : m.requiredEquityInclBuffer <= eq ? 'goed' : m.requiredEquity <= eq ? 'let_op' : 'slecht',
    value: `${eur(m.requiredEquity)} nodig${eq !== null ? ` van ${eur(eq)}` : ''}`,
    explanation: eq === null ? 'Vul in je profiel in hoeveel eigen vermogen je hebt.' : m.requiredEquityInclBuffer <= eq ? `Past, inclusief een buffer van ${eur(m.requiredEquityInclBuffer - m.requiredEquity)}.` : m.requiredEquity <= eq ? 'Past net, maar zonder buffer voor tegenvallers.' : `Je komt ${eur(m.requiredEquity - eq)} tekort.` });

  // 13. Onvoorzien
  const invTotal = p.investments.reduce((s, c) => s + c.amount, 0);
  const contingency = p.investments.filter((c) => /onvoorzien/i.test(c.name)).reduce((s, c) => s + c.amount, 0);
  if (invTotal - contingency > 0) {
    const share = contingency / (invTotal - contingency);
    add({ id: 'onvoorzien', label: 'Onvoorzien', critical: false, status: band(share, t.contingency.good, t.contingency.warn), value: `${pct(share)} van de verbouwing`,
      explanation: share >= t.contingency.good ? 'Er is een reservering voor tegenvallers in de verbouwing.' : `Reserveer minstens ${pct(t.contingency.good)} van de verbouwing voor onvoorzien; bij bestaande bouw komt er bijna altijd iets tevoorschijn.` });
  }

  // 14. Kosten van vertraging
  const y1 = r.months.filter((x) => x.month >= 1 && x.month <= 12);
  const carry = y1.length ? y1.reduce((s, x) => s + x.interest + x.operatingCosts, 0) / y1.length : 0;
  add({ id: 'vertraging', label: 'Kosten van vertraging', critical: false, status: 'info', value: `${eur(carry)} per maand`,
    explanation: bh ? `Rente en vaste lasten lopen door, ook als de woning leeg staat: elke maand zonder huurder kost ongeveer ${eur(carry)}.` : `Elke maand dat verbouwen of verkopen uitloopt kost ongeveer ${eur(carry)} aan rente en vaste lasten.` });

  // 15. Regels
  const block = r.warnings.find((w) => w.severity === 'blokkerend' && w.code !== 'huur_boven_maximum');
  const ruleWarn = r.warnings.filter((w) => ['energielabel_2029', 'wws_onbekend', 'bag_gebruiksdoel', 'bag_status', 'kantoor_label_onbekend', 'btw_herziening_verkoop', 'herverhuur'].includes(w.code) && w.severity === 'waarschuwing');
  add({ id: 'regels', label: 'Regels en vergunningen', critical: true, status: block ? 'slecht' : ruleWarn.length ? 'let_op' : 'goed',
    value: block ? 'blokkade' : ruleWarn.length ? `${ruleWarn.length} aandachtspunt${ruleWarn.length > 1 ? 'en' : ''}` : 'geen blokkade',
    explanation: block ? block.message : ruleWarn.length ? ruleWarn.map((w) => w.message).join(' ') : 'Geen blokkerende regels gevonden in de regels die de app kent. Controleer het omgevingsplan.' });

  // 16. Fiscaal risico
  const row = r.warnings.find((w) => w.code === 'resultaat_overige_werkzaamheden');
  const box2 = r.warnings.find((w) => w.code === 'bv_latente_box2');
  if (row || box2) add({ id: 'fiscaal', label: 'Fiscaal risico', critical: false, status: 'info', value: row ? 'mogelijk box 1' : 'box 2 bij uitkering', explanation: (row ?? box2)!.message });

  // 17a. Volledigheid: wat is geschat of ontbreekt nog
  const gaps: string[] = [];
  if (!area) gaps.push('woonoppervlakte');
  if (p.buildYear === undefined) gaps.push('bouwjaar');
  if (!p.energyLabel) gaps.push('energielabel');
  if (bh && !commercial && p.rent?.wwsPoints === undefined) gaps.push('WWS-punten');
  if (bh && commercial && !p.rent?.lease?.contractEnd) gaps.push('einddatum huurcontract');
  if (bh && commercial && !p.market?.rentPerM2PerMonth) gaps.push('markthuur per m²');
  for (const c of p.operatingCosts) if (!(c.annualAmount > 0)) gaps.push(`${c.name.toLowerCase()} (nu € 0)`);
  if (!marketPerM2) gaps.push(commercial ? 'marktprijs per m²' : 'vergelijkbare woningen (aankoop)');
  if (!bh && !commercial && !valuation.verkoop.value) gaps.push('vergelijkbare woningen (verkoop na verbouwing)');
  add({ id: 'gegevens', label: 'Volledigheid van gegevens', critical: false, status: gaps.length === 0 ? 'goed' : gaps.length <= 2 ? 'let_op' : 'onbekend',
    value: gaps.length ? `${gaps.length} ontbreekt` : 'compleet',
    explanation: gaps.length ? 'Deze gegevens ontbreken of staan op nul; de uitkomst is daardoor minder betrouwbaar.' : 'Alle gegevens die de toets gebruikt zijn ingevuld.', items: gaps.length ? gaps : undefined });

  // 17. Onderzoek voor bod
  const items = ['Bouwkundige keuring (dak, gevel, installaties, vocht)', 'Funderingsonderzoek of -historie'];
  if (p.buildYear !== undefined && p.buildYear < 1994) items.push(`Asbestinventarisatie (bouwjaar ${p.buildYear}, vóór 1994)`);
  if (p.buildYear !== undefined && p.buildYear < 1940) items.push('Houten paalfundering of fundering op staal: extra aandacht');
  if (p.operatingCosts.some((c) => /vve/i.test(c.name)) || (p.address?.unitsInBuilding ?? 1) > 1) items.push('VvE-stukken: meerjarenonderhoudsplan, reservefonds, notulen');
  items.push('Erfpacht en erfdienstbaarheden (kadastraal bericht)');
  if (p.municipalityCode === 'GM0014') items.push('Aardbevingsgebied Groningen: schadehistorie en versterkingsopgave');
  if (p.municipalityCode) items.push('Omgevingsplan: toegestaan gebruik, splitsen, uitbreiden');
  if (bh && !commercial) items.push('Huurprijscheck: WWS-punten en maximale huur');
  if (commercial) {
    items.push('Omgevingsplan: is het huidige en beoogde gebruik (kantoor, winkel, horeca, bedrijf) toegestaan?');
    if (bh) items.push('Huurcontract(en): looptijd, opzegmogelijkheden, indexatie, servicekosten, bankgarantie, btw-optie');
    if (bh) items.push('Huurder: kredietwaardigheid en betalingshistorie');
    if (p.commercialType === 'kantoor') items.push('Energielabel (EP-Online): kantoren minimaal label C');
    items.push('Installaties en energieverbruik (energiebesparingsplicht vanaf 50.000 kWh of 25.000 m³ gas)');
  }
  add({ id: 'onderzoek', label: 'Onderzoek vóór bod', critical: false, status: 'info', value: `${items.length} punten`, explanation: 'Laat dit uitzoeken voordat je een bod doet, of neem een voorbehoud op in de koopovereenkomst.', items });

  // --- Biedadvies: je eigen eisen (rendement, cashflow, eigen vermogen) bepalen het bod; de bankeis staat apart.
  const constraints: PriceConstraints = {};
  if (eq !== null) constraints.maxEquity = eq - (m.requiredEquityInclBuffer - m.requiredEquity);
  if (bh) {
    if (target !== null) constraints.targetIrr = target;
    constraints.minMonthlyCashflow = profile.minMonthlyCashflow ?? 0;
  } else {
    constraints.minProfitOnCost = t.profitOnCost.good;
  }
  const mp = maxPurchasePrice(input, lib, constraints, options);
  const financeLimit = bh && m.dscr !== null ? maxPurchasePrice(input, lib, { minDscr: t.dscr.good }, options).maxPrice : null;
  const variant = withoutRenovation(input);
  let withoutReno: BidVariant | null = null;
  if (variant.input) {
    const v = maxPurchasePrice(variant.input, lib, constraints, options);
    withoutReno = { maxPrice: v.maxPrice, perM2: v.maxPrice !== null && area ? v.maxPrice / area : null, binding: v.binding };
  } else if (variant.reason && variant.reason !== 'geen verbouwing in dit project') {
    withoutReno = { maxPrice: null, perM2: null, binding: null, unavailable: variant.reason };
  }
  const marketLimit = buyVal.value ? Math.floor((buyVal.value.verwacht * t.priceVsMarket.good) / 1000) * 1000 : null;
  const bid = { maxPrice: mp.maxPrice, perM2: mp.maxPrice !== null && area ? mp.maxPrice / area : null, binding: mp.binding, constraints, financeLimit, withoutRenovation: withoutReno, marketLimit };

  // --- Eindoordeel
  const bad = checks.filter((c) => c.status === 'slecht');
  const badCritical = bad.filter((c) => c.critical);
  const warn = checks.filter((c) => c.status === 'let_op');
  const price = p.purchasePrice;
  let verdict: Assessment['verdict'];
  const bidLine = bid.maxPrice !== null ? `${eur(bid.maxPrice)}${bid.perM2 ? ` (${eur(bid.perM2)}/m²)` : ''}` : '';
  if (block) {
    verdict = { level: 'niet_doen', title: 'Niet doen: blokkerende regel', text: `${block.message.replace(/\s*Bron: \S+/, '')} Los dit eerst op: vraag een vergunning aan, kies een andere strategie of zoek een ander pand.` };
  } else if (bid.maxPrice === null) {
    verdict = { level: 'niet_doen', title: 'Niet doen tegen deze uitgangspunten', text: `Bij geen enkele aankoopprijs voldoet dit project aan ${BINDING_LABEL[mp.binding ?? ''] ?? 'je eisen'}. Kijk naar huur, financiering of strategie.` };
  } else if (bid.maxPrice < price * 0.995) {
    const gap = (price - bid.maxPrice) / price;
    verdict = gap > 0.2
      ? { level: 'niet_doen', title: 'Niet doen tegen deze prijs', text: `Om aan ${BINDING_LABEL[bid.binding ?? ''] ?? 'je eisen'} te voldoen mag je maximaal ${bidLine} betalen, ${pct(gap)} onder de vraagprijs van ${eur(price)}. Zo'n korting is zelden haalbaar.` }
      : { level: 'voorwaardelijk', title: `Alleen interessant tot ${eur(bid.maxPrice)}`, text: `Bied niet meer dan ${bidLine}; daarboven voldoe je niet meer aan ${BINDING_LABEL[bid.binding ?? ''] ?? 'je eisen'}. De vraagprijs is ${eur(price)}.` };
  } else if (badCritical.length) {
    verdict = { level: 'voorwaardelijk', title: 'Interessant, maar los eerst op', text: `De prijs past binnen je eisen (maximaal ${bidLine}), maar let op: ${badCritical.map((c) => c.label.toLowerCase()).join(', ')}.` };
  } else {
    verdict = { level: 'interessant', title: 'Interessant om verder te onderzoeken', text: `De cijfers kloppen tegen de vraagprijs van ${eur(price)}; je kunt tot ${bidLine} bieden binnen je eisen.${warn.length ? ` Aandachtspunten: ${warn.map((c) => c.label.toLowerCase()).join(', ')}.` : ''} Volgende stap: het onderzoek vóór bod.` };
  }
  if (financeLimit !== null && bid.maxPrice !== null && financeLimit < Math.min(bid.maxPrice, price)) {
    verdict = { ...verdict, text: `${verdict.text} Let op: met deze lening haal je de bankeis (DSCR ${num(t.dscr.good)}) alleen tot een koopsom van ${eur(financeLimit)}. Daarboven moet je minder lenen en meer eigen geld inbrengen.` };
  }
  if (marketLimit !== null && bid.maxPrice !== null && marketLimit < bid.maxPrice) {
    verdict = { ...verdict, text: `${verdict.text} Je rendementseis laat een hoger bod toe dan de markt: vergelijkbare woningen in dezelfde staat zijn rond ${eur(buyVal.value!.verwacht)} waard. Wil je onder de markt kopen (${pct(t.priceVsMarket.good)}), bied dan niet meer dan ${eur(marketLimit)}. De bank taxeert op marktwaarde.` };
  }
  void bad;
  return { verdict, bid, checks, result: r, missing: [], valuation };
}
