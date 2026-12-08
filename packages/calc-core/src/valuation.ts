// Waardering per m² op basis van vergelijkbare woningen.
// Uitgangspunt: alleen woningen die echt lijken tellen mee (zelfde type, zelfde staat, vergelijkbare grootte,
// bouwjaar en ligging, recent). Er worden geen verzonnen correctiepercentages gebruikt: woningen die niet passen,
// worden getoond met de reden waarom ze niet meetellen. De enige correctie is de prijsontwikkeling in de tijd,
// met de officiële prijsindex van CBS/Kadaster.
import type { Comparable, Condition, DwellingType, PriceIndexSeries, ProjectInput } from './types.ts';

export interface ComparableCriteria {
  /** Toegestane afwijking in woonoppervlakte (fractie). */
  areaTolerance: number;
  /** Toegestane afwijking in bouwjaar (jaren). */
  buildYearTolerance: number;
  /** Maximale leeftijd van een verkoop of vraagprijs (maanden). */
  maxAgeMonths: number;
  /** Maximale afstand tot de woning (meter), als beide coördinaten bekend zijn. */
  maxDistanceM: number;
  /** Minimaal aantal bruikbare woningen voor een waarde. */
  minCount: number;
}

export const DEFAULT_COMPARABLE_CRITERIA: ComparableCriteria = {
  areaTolerance: 0.25,
  buildYearTolerance: 15,
  maxAgeMonths: 24,
  maxDistanceM: 2000,
  minCount: 3,
};

export const CONDITION_LABEL: Record<Condition, string> = {
  opknapper: 'opknapper',
  gedateerd: 'gedateerd',
  goed: 'goed onderhouden',
  gerenoveerd: 'gerenoveerd / instapklaar',
};

export const CONDITION_DESCRIPTION: Record<Condition, string> = {
  opknapper: 'Achterstallig onderhoud; keuken en badkamer verouderd of op; vaak slecht energielabel.',
  gedateerd: 'Bewoonbaar en onderhouden, maar keuken, badkamer en isolatie zijn oud (meer dan ca. 15 jaar).',
  goed: 'Goed onderhouden; keuken en badkamer bruikbaar en niet verouderd; geen directe investering nodig.',
  gerenoveerd: 'Recent gerenoveerd of instapklaar: nieuwe keuken en badkamer, geïsoleerd, modern afgewerkt.',
};

export const DWELLING_LABEL: Record<DwellingType, string> = {
  appartement: 'appartement',
  tussenwoning: 'tussenwoning',
  hoekwoning: 'hoekwoning',
  'twee-onder-een-kap': 'twee-onder-een-kap',
  vrijstaand: 'vrijstaand',
};

export interface Subject {
  livingAreaM2?: number;
  buildYear?: number;
  dwellingType?: DwellingType;
  condition?: Condition;
  energyLabel?: string;
  lon?: number;
  lat?: number;
}

export interface ComparableRow {
  comparable: Comparable;
  pricePerM2: number | null;
  /** Factor om de prijs naar de peildatum te brengen (CBS-index); null als niet te bepalen. */
  indexFactor: number | null;
  /** Prijs per m² op de peildatum. */
  adjustedPerM2: number | null;
  distanceM: number | null;
  included: boolean;
  /** Waarom niet meegeteld (of opmerkingen bij een meegetelde woning). */
  reasons: string[];
  notes: string[];
}

export type Reliability = 'onvoldoende' | 'laag' | 'middel' | 'hoog';

export interface GroupValuation {
  group: 'aankoop' | 'verkoop';
  targetCondition: Condition | null;
  rows: ComparableRow[];
  used: number;
  soldUsed: number;
  perM2: { low: number; median: number; high: number } | null;
  /** Waarde van deze woning: oppervlakte x m²-prijs. */
  value: { voorzichtig: number; verwacht: number; optimistisch: number } | null;
  reliability: Reliability;
  /** Uitleg bij de uitkomst (wat ontbreekt, waarom de betrouwbaarheid laag is). */
  notes: string[];
  /** Peilperiode van de index (bijv. 2026KW03), als die gebruikt is. */
  indexPeriod: string | null;
}

export interface ProjectValuation {
  asOf: string;
  aankoop: GroupValuation;
  verkoop: GroupValuation;
  /** Wat de markt per m² meer betaalt voor de staat na verbouwing (mediaan verkoop - mediaan aankoop). */
  renovationPremium: { perM2: number; total: number | null } | null;
  criteria: ComparableCriteria;
}

const LABELS = ['A++++', 'A+++', 'A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G'];
const labelRank = (l?: string) => (l ? LABELS.indexOf(l.trim().toUpperCase()) : -1);

/** Kwartaal van een ISO-datum in CBS-notatie: 2025-08-14 -> 2025KW03. */
export function quarterOf(date: string): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(date);
  if (!m) return null;
  return `${m[1]}KW0${Math.ceil(Number(m[2]) / 3)}`;
}

function monthsBetween(a: string, b: string): number {
  const da = new Date(a + 'T00:00:00Z');
  const db = new Date(b + 'T00:00:00Z');
  return (db.getUTCFullYear() - da.getUTCFullYear()) * 12 + (db.getUTCMonth() - da.getUTCMonth()) + (db.getUTCDate() - da.getUTCDate()) / 31;
}

/** Afstand in meters tussen twee WGS84-punten (haversine). */
export function distanceM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/** Kwantiel met lineaire interpolatie op een gesorteerde lijst. */
function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

const round = (x: number, step: number) => Math.round(x / step) * step;
const eur = (x: number) => '€ ' + Math.round(x).toLocaleString('nl-NL');

/** Indexfactor van de periode van een verkoop naar de laatste periode in de reeks. */
export function indexFactor(index: PriceIndexSeries | undefined, date: string): { factor: number | null; note?: string } {
  if (!index || index.points.length === 0) return { factor: null };
  const latest = index.points[index.points.length - 1];
  const q = quarterOf(date);
  if (!q) return { factor: null };
  if (q >= latest.period) return { factor: 1 };
  const point = index.points.find((p) => p.period === q);
  if (!point) return { factor: null, note: `geen indexcijfer voor ${q}` };
  return { factor: latest.value / point.value };
}

export function valueGroup(
  subject: Subject,
  comparables: Comparable[],
  group: 'aankoop' | 'verkoop',
  opts: { asOf: string; index?: PriceIndexSeries; criteria?: ComparableCriteria },
): GroupValuation {
  const c = opts.criteria ?? DEFAULT_COMPARABLE_CRITERIA;
  const notes: string[] = [];
  const target = subject.condition ?? null;
  const area = subject.livingAreaM2 && subject.livingAreaM2 > 0 ? subject.livingAreaM2 : null;
  if (!area) notes.push('Woonoppervlakte van de woning ontbreekt.');
  if (!subject.dwellingType) notes.push('Type van de woning ontbreekt (appartement, tussenwoning, enz.).');
  if (!target) notes.push(group === 'aankoop' ? 'Staat van de woning nu ontbreekt.' : 'Staat na de verbouwing ontbreekt.');

  const latest = opts.index?.points.at(-1)?.period ?? null;
  const rows: ComparableRow[] = comparables
    .filter((x) => x.group === group)
    .map((comp) => {
      const reasons: string[] = [];
      const rowNotes: string[] = [];
      const ppm = comp.price > 0 && comp.livingAreaM2 && comp.livingAreaM2 > 0 ? comp.price / comp.livingAreaM2 : null;
      if (ppm === null) reasons.push('prijs of oppervlakte ontbreekt');
      if (!comp.condition) reasons.push('staat niet ingevuld');
      else if (target && comp.condition !== target) reasons.push(`andere staat (${CONDITION_LABEL[comp.condition]})`);
      if (!comp.dwellingType) reasons.push('type niet ingevuld');
      else if (subject.dwellingType && comp.dwellingType !== subject.dwellingType) reasons.push(`ander type (${DWELLING_LABEL[comp.dwellingType]})`);
      if (area && comp.livingAreaM2 && Math.abs(comp.livingAreaM2 / area - 1) > c.areaTolerance) {
        reasons.push(`oppervlakte ${comp.livingAreaM2} m² wijkt meer dan ${Math.round(c.areaTolerance * 100)}% af`);
      }
      if (subject.buildYear !== undefined) {
        if (comp.buildYear === undefined) reasons.push('bouwjaar onbekend');
        else if (Math.abs(comp.buildYear - subject.buildYear) > c.buildYearTolerance) reasons.push(`bouwjaar ${comp.buildYear} wijkt meer dan ${c.buildYearTolerance} jaar af`);
      }
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(comp.date);
      if (!validDate) reasons.push('datum ontbreekt');
      else {
        const age = monthsBetween(comp.date, opts.asOf);
        if (age < -0.1) reasons.push('datum ligt in de toekomst');
        else if (age > c.maxAgeMonths) reasons.push(`ouder dan ${c.maxAgeMonths} maanden`);
      }
      const dist = subject.lon !== undefined && subject.lat !== undefined && comp.lon !== undefined && comp.lat !== undefined
        ? distanceM(subject.lon, subject.lat, comp.lon, comp.lat) : null;
      if (dist !== null && dist > c.maxDistanceM) reasons.push(`ligt ${(dist / 1000).toLocaleString('nl-NL', { maximumFractionDigits: 1 })} km verderop`);

      const ix = validDate ? indexFactor(opts.index, comp.date) : { factor: null };
      if (ix.note) rowNotes.push(ix.note);
      const adjusted = ppm !== null ? ppm * (ix.factor ?? 1) : null;
      if (comp.priceType === 'vraagprijs') rowNotes.push('vraagprijs, geen verkoopprijs');
      const lc = labelRank(comp.energyLabel);
      const ls = labelRank(subject.energyLabel);
      if (lc >= 0 && ls >= 0 && Math.abs(lc - ls) > 2) rowNotes.push(`energielabel ${comp.energyLabel} wijkt sterk af`);
      return { comparable: comp, pricePerM2: ppm, indexFactor: ix.factor, adjustedPerM2: adjusted, distanceM: dist, included: reasons.length === 0, reasons, notes: rowNotes };
    });

  const used = rows.filter((r) => r.included && r.adjustedPerM2 !== null);
  const soldUsed = used.filter((r) => r.comparable.priceType === 'verkocht').length;
  const canValue = !!(area && subject.dwellingType && target) && used.length >= c.minCount;
  let perM2: GroupValuation['perM2'] = null;
  let value: GroupValuation['value'] = null;
  let reliability: Reliability = 'onvoldoende';
  if (canValue) {
    const xs = used.map((r) => r.adjustedPerM2!).sort((a, b) => a - b);
    const low = xs.length >= 4 ? quantile(xs, 0.25) : xs[0];
    const high = xs.length >= 4 ? quantile(xs, 0.75) : xs[xs.length - 1];
    perM2 = { low: round(low, 10), median: round(quantile(xs, 0.5), 10), high: round(high, 10) };
    value = { voorzichtig: round(low * area!, 1000), verwacht: round(quantile(xs, 0.5) * area!, 1000), optimistisch: round(high * area!, 1000) };
    reliability = soldUsed >= 5 ? 'hoog' : soldUsed >= c.minCount ? 'middel' : 'laag';
    if (soldUsed < c.minCount) notes.push(`Minder dan ${c.minCount} echte verkoopprijzen; de rest zijn vraagprijzen. Vraagprijzen zeggen wat een verkoper hoopt, niet wat er betaald is.`);
    if (xs.length < 4) notes.push('Bij minder dan 4 woningen is de bandbreedte de laagste en hoogste prijs per m².');
    if (perM2.high / perM2.low > 1.3) notes.push('De prijzen per m² lopen ver uiteen; kijk of de woningen echt vergelijkbaar zijn.');
  } else if (area && subject.dwellingType && target) {
    notes.push(`${used.length} van de minimaal ${c.minCount} vergelijkbare woningen in dezelfde staat; te weinig voor een betrouwbare waarde.`);
  }
  if (opts.index && used.some((r) => r.indexFactor !== null && Math.abs(r.indexFactor - 1) > 0.0001)) {
    notes.push(`Oudere prijzen zijn naar het ${latest ? `${latest.slice(5).replace('KW0', '')}e kwartaal ${latest.slice(0, 4)}` : ''} gebracht met de prijsindex bestaande koopwoningen van ${opts.index.regionName} (CBS/Kadaster).`);
  } else if (!opts.index && used.length) {
    notes.push('Geen prijsindex beschikbaar: prijzen zijn niet gecorrigeerd voor de prijsontwikkeling sinds de verkoopdatum.');
  }
  return { group, targetCondition: target, rows, used: used.length, soldUsed, perM2, value, reliability, notes, indexPeriod: opts.index ? latest : null };
}

/** Waardering van een project: wat is de woning nu waard (aankoop), en na de verbouwing (verkoop). */
export function valueProject(p: ProjectInput, asOf: string, criteria: ComparableCriteria = DEFAULT_COMPARABLE_CRITERIA): ProjectValuation {
  const comps = p.comparables ?? [];
  const base: Subject = { livingAreaM2: p.livingAreaM2, buildYear: p.buildYear, dwellingType: p.dwellingType, lon: p.address?.lon, lat: p.address?.lat };
  const index = p.location?.priceIndex;
  const aankoop = valueGroup({ ...base, condition: p.condition, energyLabel: p.energyLabel }, comps, 'aankoop', { asOf, index, criteria });
  const verkoop = valueGroup({ ...base, condition: p.conditionAfter }, comps, 'verkoop', { asOf, index, criteria });
  const renovationPremium = aankoop.perM2 && verkoop.perM2
    ? { perM2: verkoop.perM2.median - aankoop.perM2.median, total: p.livingAreaM2 ? round((verkoop.perM2.median - aankoop.perM2.median) * p.livingAreaM2, 1000) : null }
    : null;
  return { asOf, aankoop, verkoop, renovationPremium, criteria };
}

/** Korte zin over de onderbouwing, voor in toetsen en adviezen. */
export function describeBasis(g: GroupValuation): string {
  const staat = g.targetCondition ? CONDITION_LABEL[g.targetCondition] : '?';
  return `${g.used} vergelijkbare woning${g.used === 1 ? '' : 'en'} in staat "${staat}" (${g.soldUsed} verkocht), mediaan ${g.perM2 ? eur(g.perM2.median) : '–'}/m²`;
}
