// Btw in de rekenkern.
// Kern: of je btw terugkrijgt hangt af van wat je met het pand doet, niet van privé of BV.
// - Verhuur van woningen is vrijgesteld (art. 11 lid 1 sub b Wet OB 1968): btw op kosten is kosten, ook in een BV.
// - Levering van een bestaande woning (meer dan 2 jaar na eerste ingebruikname) is vrijgesteld: idem.
// - Levert een verbouwing "in wezen nieuwbouw" op, dan is de verkoop belast met 21% btw en is de btw op kosten aftrekbaar.
//   Dat oordeelt de Hoge Raad zelden; de gebruiker moet dit bewust aanzetten.
// - Niet-woning met optie belaste verhuur (huurder gebruikt het voor btw-belaste prestaties): btw aftrekbaar.
import type { ProjectInput } from './types.ts';

export interface VatAmounts {
  /** Bedrag exclusief btw. */
  net: number;
  vat: number;
  gross: number;
}

export interface VatRegime {
  /** Mag de btw op kosten worden afgetrokken (teruggevraagd)? */
  deductible: boolean;
  /** Is de verkoop belast met btw? */
  taxedSale: boolean;
  /** Is de verhuur belast met btw? */
  taxedRent: boolean;
  /** Korte uitleg voor de gebruiker. */
  reason: string;
  /** Maanden tussen het einde van het kwartaal en de teruggaaf (aanname). */
  refundLagMonths: number;
}

/** Splits een kostenpost in netto, btw en bruto. Zonder tarief is het hele bedrag de kostprijs (geen splitsing bekend). */
export function splitVat(amount: number, rate: number | undefined, exclVat: boolean | undefined): VatAmounts {
  if (!rate) return { net: amount, vat: 0, gross: amount };
  if (exclVat) return { net: amount, vat: amount * rate, gross: amount * (1 + rate) };
  const net = amount / (1 + rate);
  return { net, vat: amount - net, gross: amount };
}

export function vatRegime(p: ProjectInput): VatRegime {
  const v = p.vat ?? {};
  const refundLagMonths = v.refundLagMonths ?? 2;
  if (p.strategy === 'buy_renovate_sell' && v.newBuildSale) {
    return {
      deductible: true, taxedSale: true, taxedRent: false, refundLagMonths,
      reason: 'De verbouwing levert fiscaal nieuwbouw op: de verkoop is belast met 21% btw en de btw op aankoopkosten, verbouwing en onderhoud mag je terugvragen. De koper betaalt dan geen overdrachtsbelasting.',
    };
  }
  if (p.propertyKind === 'niet_woning' && v.optedTaxedRent) {
    const norm = v.reducedNorm70 ? '70%' : '90%';
    return {
      deductible: true, taxedSale: !!v.saleOptTaxed, taxedRent: true, refundLagMonths,
      reason: `Verhuur met btw (optie belaste verhuur): de btw op ${v.purchaseTaxed ? 'de koopsom, ' : ''}kosten en verbouwing mag je terugvragen. Voorwaarden: de huurder gebruikt het pand voor minstens ${norm} voor btw-belaste prestaties, niets ervan als woning, en jullie kiezen er samen voor. Gebruikt een volgende huurder het pand vrijgesteld, dan betaal je een deel terug (herziening: 10 jaar voor het pand, 5 jaar voor verbouwingen vanaf € 30.000).`,
    };
  }
  if (p.strategy === 'buy_hold') {
    return {
      deductible: false, taxedSale: false, taxedRent: false, refundLagMonths: refundLagMonths,
      reason: p.propertyKind === 'woning'
        ? 'Verhuur van een woning is vrijgesteld van btw. De btw op aankoopkosten, verbouwing en onderhoud krijg je niet terug, ook niet in een BV: het is gewoon kosten.'
        : 'Verhuur zonder btw (vrijgesteld). De btw op kosten krijg je niet terug. Bij verhuur aan een btw-plichtige huurder kun je kiezen voor verhuur met btw.',
    };
  }
  return {
    deductible: false, taxedSale: false, taxedRent: false, refundLagMonths,
    reason: 'Verkoop van een bestaande woning is vrijgesteld van btw. De btw op aankoopkosten en verbouwing krijg je niet terug, ook niet in een BV: het is gewoon kosten.',
  };
}

/** Maand (vanaf levering) waarin de btw van maand m wordt teruggegeven: na het kwartaal plus de wachttijd. */
export function refundMonth(deliveryDate: string, m: number, lag: number): number {
  const startMonth = Number(deliveryDate.slice(5, 7)) - 1; // 0-11
  const cal = (startMonth + m) % 12;
  const toQuarterEnd = 2 - (cal % 3);
  return m + toQuarterEnd + lag;
}

/** Herzieningsperiode in jaren (jaar van ingebruikname meegeteld): 10 voor het pand, 5 voor investeringsdiensten vanaf de drempel. */
export interface RevisionItem {
  label: string;
  vat: number;
  /** Kalenderjaar van ingebruikname. */
  startYear: number;
  periodYears: number;
}

/**
 * Wat je terugbetaalt als het gebruik vanaf kalenderjaar `fromYear` vrijgesteld wordt (bijv. huurder zonder btw-aftrek),
 * of wat bij een vrijgestelde verkoop in `fromYear` ineens herzien wordt: per resterend jaar 1/periode van de btw.
 * Indicatief: de echte berekening gebeurt per boekjaar en kent een 10%-drempel.
 */
export function revisionAmount(items: RevisionItem[], fromYear: number, includeFromYear: boolean): number {
  return items.reduce((s, it) => {
    const lastYear = it.startYear + it.periodYears - 1;
    const first = includeFromYear ? fromYear : fromYear + 1;
    const years = Math.max(0, lastYear - Math.max(first, it.startYear) + 1);
    return s + (it.vat * years) / it.periodYears;
  }, 0);
}
