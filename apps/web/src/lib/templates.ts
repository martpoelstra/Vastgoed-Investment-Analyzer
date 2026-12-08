import type { ProjectInput } from './core.ts';

const today = () => new Date().toISOString().slice(0, 10);

/** Startpunt voor een nieuw project. Alle bedragen zijn voorbeeldwaarden die de gebruiker overschrijft. */
export function newProject(kind: 'buy_hold' | 'buy_renovate_sell' = 'buy_hold'): ProjectInput {
  if (kind === 'buy_renovate_sell') {
    return {
      name: 'Nieuw project (kopen, verbouwen, verkopen)',
      strategy: 'buy_renovate_sell',
      structure: 'prive',
      propertyKind: 'woning',
      deliveryDate: today(),
      purchasePrice: 300000,
      livingAreaM2: 100,
      buildYear: 1965,
      energyLabel: 'F',
      wozValue: 300000,
      acquisitionCosts: [
        { name: 'Notaris levering en kadaster', amount: 1500, taxTreatment: 'activeren', quality: 'geschat' },
        { name: 'Bouwkundige keuring', amount: 450, taxTreatment: 'activeren', quality: 'geschat' },
      ],
      investments: [],
      investmentPerM2: 400,
      investmentContingencyPct: 0.1,
      loans: [{ name: 'Overbruggingsfinanciering', type: 'onderhands', ltv: 0.8, annualRate: 0.06, termMonths: 24, repayment: 'aflossingsvrij', costs: 1500 }],
      operatingCosts: [
        { name: 'Verzekering', annualAmount: 450 },
        { name: 'OZB, riool, waterschap', annualAmount: 700 },
        { name: 'Energie en vaste lasten', annualAmount: 1200 },
      ],
      exit: { holdingMonths: 9, salePricePerM2: 3900, saleCostsPct: 0.015, saleCostsFixed: 500 },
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
    purchasePrice: 265000,
    livingAreaM2: 95,
    buildYear: 1975,
    wozValue: 255000,
    energyLabel: 'C',
    acquisitionCosts: [
      { name: 'Notaris levering en kadaster', amount: 1500, taxTreatment: 'activeren', quality: 'geschat' },
      { name: 'Bouwkundige keuring', amount: 450, taxTreatment: 'activeren', quality: 'geschat' },
      { name: 'Taxatie', amount: 750, taxTreatment: 'activeren', quality: 'geschat' },
    ],
    investments: [],
    loans: [{ name: 'Verhuurhypotheek', type: 'verhuurhypotheek', ltv: 0.7, annualRate: 0.05, termMonths: 360, repayment: 'annuitair', costs: 2500 }],
    rent: { monthlyRent: 1150, startMonth: 1, vacancyRate: 0.02, annualIncrease: 0.03 },
    operatingCosts: [
      { name: 'Onderhoud', annualAmount: 2650, indexation: 0.02 },
      { name: 'Verzekering', annualAmount: 450, indexation: 0.02 },
      { name: 'OZB, riool, waterschap', annualAmount: 650, indexation: 0.02 },
    ],
    exit: { holdingMonths: 120, annualValueGrowth: 0.02, saleCostsPct: 0.015, saleCostsFixed: 500 },
    tax: { hasFiscalPartner: false, box3OtherSavings: 0 },
    discountRate: 0.06,
    equityBuffer: 5000,
  };
}
