import type { ProjectInput } from './core.ts';

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Startpunt voor een nieuw project. Objectgegevens (koopsom, WOZ, huur, verkoopprijs, oppervlakte) blijven leeg:
 * de app rekent niet met verzonnen waarden. Alleen vuistregels en gangbare kosten staan ingevuld, gelabeld als geschat.
 */
export function newProject(kind: 'buy_hold' | 'buy_renovate_sell' = 'buy_hold'): ProjectInput {
  const acquisitionCosts: ProjectInput['acquisitionCosts'] = [
    // Notaris: honorarium met btw, kadasterrechten zonder; daarom niet uitgesplitst.
    { name: 'Notaris levering en kadaster', amount: 1500, taxTreatment: 'activeren', quality: 'geschat' },
    { name: 'Bouwkundige keuring', amount: 450, taxTreatment: 'activeren', quality: 'geschat', vatRate: 0.21, exclVat: false },
    { name: 'Taxatie', amount: 750, taxTreatment: 'activeren', quality: 'geschat', vatRate: 0.21, exclVat: false },
  ];
  if (kind === 'buy_renovate_sell') {
    return {
      name: 'Nieuw project (kopen, verbouwen, verkopen)',
      strategy: 'buy_renovate_sell',
      structure: 'prive',
      propertyKind: 'woning',
      deliveryDate: today(),
      purchasePrice: 0,
      wozValue: 0,
      acquisitionCosts,
      investments: [],
      investmentContingencyPct: 0.1,
      investmentVat: { rate: 0.21, exclVat: true },
      loans: [{ name: 'Overbruggingsfinanciering', type: 'onderhands', ltv: 0.8, annualRate: 0.06, termMonths: 24, repayment: 'aflossingsvrij', costs: 1500 }],
      operatingCosts: [
        { name: 'Verzekering', annualAmount: 0, quality: 'ontbrekend' },
        { name: 'OZB, riool, waterschap', annualAmount: 0, quality: 'ontbrekend' },
        { name: 'Energie en vaste lasten', annualAmount: 0, quality: 'ontbrekend', vatRate: 0.21, exclVat: false },
      ],
      exit: { holdingMonths: 9, saleCostsPct: 0.015, saleCostsFixed: 500 },
      tax: { hasFiscalPartner: false, box3OtherSavings: 0 },
      discountRate: 0.06,
    };
  }
  return {
    name: 'Nieuw project (verhuren)',
    strategy: 'buy_hold',
    structure: 'prive',
    propertyKind: 'woning',
    deliveryDate: today(),
    purchasePrice: 0,
    wozValue: 0,
    acquisitionCosts,
    investments: [],
    investmentVat: { rate: 0.21, exclVat: true },
    loans: [{ name: 'Verhuurhypotheek', type: 'verhuurhypotheek', ltv: 0.7, annualRate: 0.05, termMonths: 360, repayment: 'annuitair', costs: 2500 }],
    rent: { monthlyRent: 0, startMonth: 1, vacancyRate: 0.02, annualIncrease: 0.03 },
    operatingCosts: [
      { name: 'Onderhoud (vuistregel 1% van de koopsom)', annualAmount: 0, pctOfPurchase: 0.01, indexation: 0.02, quality: 'geschat', vatRate: 0.21, exclVat: false },
      { name: 'Verzekering', annualAmount: 0, indexation: 0.02, quality: 'ontbrekend' },
      { name: 'OZB, riool, waterschap', annualAmount: 0, indexation: 0.02, quality: 'ontbrekend' },
    ],
    exit: { holdingMonths: 120, annualValueGrowth: 0.02, saleCostsPct: 0.015, saleCostsFixed: 500 },
    tax: { hasFiscalPartner: false, box3OtherSavings: 0 },
    discountRate: 0.06,
    equityBuffer: 5000,
  };
}
