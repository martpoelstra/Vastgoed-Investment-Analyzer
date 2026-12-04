// Testcasussen regio Groningen (zie docs/fase-1/testcasussen.md). Bedragen zijn fictieve aannames.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ParameterLibrary, type LibraryData, type LocalRuleSet } from '../src/params.ts';
import type { ProjectInput } from '../src/types.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');

export function loadLibrary(): ParameterLibrary {
  const data = JSON.parse(readFileSync(join(root, 'parameters/nl.json'), 'utf8')) as LibraryData;
  const groningen = JSON.parse(readFileSync(join(root, 'parameters/local/groningen.json'), 'utf8')) as LocalRuleSet;
  return new ParameterLibrary(data, [groningen]);
}

export const G1: ProjectInput = {
  name: 'G1 Tussenwoning Ten Boer, label C, Buy & Hold prive',
  strategy: 'buy_hold',
  structure: 'prive',
  propertyKind: 'woning',
  deliveryDate: '2026-06-01',
  purchasePrice: 265000,
  wozValue: 255000,
  municipalityCode: 'GM0014',
  outsideBuyToLetArea: true,
  acquisitionCosts: [
    { name: 'Notaris levering en kadaster', amount: 1500, taxTreatment: 'activeren' },
    { name: 'Bouwkundige keuring', amount: 450, taxTreatment: 'activeren' },
    { name: 'Taxatie', amount: 750, taxTreatment: 'activeren' },
  ],
  investments: [],
  loans: [
    { name: 'Verhuurhypotheek', type: 'verhuurhypotheek', ltv: 0.7, annualRate: 0.05, termMonths: 360, repayment: 'annuitair', costs: 2500 },
  ],
  energyLabel: 'C',
  rent: { monthlyRent: 1150, startMonth: 1, vacancyRate: 0.02, annualIncrease: 0.03, wwsPoints: 170 },
  operatingCosts: [
    { name: 'Onderhoud (1% koopsom)', annualAmount: 2650, indexation: 0.02 },
    { name: 'Verzekering', annualAmount: 450, indexation: 0.02 },
    { name: 'OZB eigenaar, riool, waterschap', annualAmount: 650, indexation: 0.02 },
  ],
  exit: { holdingMonths: 120, annualValueGrowth: 0.02, saleCostsPct: 0.015, saleCostsFixed: 500 },
  tax: { hasFiscalPartner: false, box3OtherSavings: 20000 },
  discountRate: 0.06,
  equityBuffer: 5000,
};

export const G2: ProjectInput = {
  ...G1,
  name: 'G2 = G1 in een BV, uitkering bij verkoop',
  structure: 'bv',
  tax: { hasFiscalPartner: false, bvAnnualCosts: 1500, distributeAtExit: true },
};

export const G3: ProjectInput = { ...G1, name: 'G3 = G1 met levering januari 2027', deliveryDate: '2027-01-15' };

export const G4: ProjectInput = {
  ...G1,
  name: 'G4 = G1 met label F en verduurzaming naar D',
  energyLabel: 'F',
  investments: [{ name: 'Verduurzaming naar label D', amount: 18000, month: 6, taxTreatment: 'activeren' }],
  investmentValueUplift: 5000,
};

export const G5: ProjectInput = {
  ...G1,
  name: 'G5 Appartement Groningen-stad, WOZ 450.000, label B',
  purchasePrice: 460000,
  wozValue: 450000,
  outsideBuyToLetArea: false,
  rent: { monthlyRent: 1350, startMonth: 1, vacancyRate: 0.02, annualIncrease: 0.03 },
  operatingCosts: [
    { name: 'Onderhoud', annualAmount: 2300, indexation: 0.02 },
    { name: 'VvE-bijdrage', annualAmount: 2400, indexation: 0.02 },
    { name: 'Verzekering', annualAmount: 300, indexation: 0.02 },
    { name: 'OZB eigenaar, riool, waterschap', annualAmount: 900, indexation: 0.02 },
  ],
};

export const G6: ProjectInput = {
  name: 'G6 Tussenwoning Groningen-stad, label F, Buy Renovate & Sell',
  strategy: 'buy_renovate_sell',
  structure: 'prive',
  propertyKind: 'woning',
  deliveryDate: '2026-06-01',
  purchasePrice: 300000,
  wozValue: 310000,
  municipalityCode: 'GM0014',
  acquisitionCosts: [
    { name: 'Notaris levering en kadaster', amount: 1500, taxTreatment: 'activeren' },
    { name: 'Bouwkundige keuring', amount: 450, taxTreatment: 'activeren' },
    { name: 'Taxatie', amount: 750, taxTreatment: 'activeren' },
  ],
  investments: [
    { name: 'Renovatie fase 1', amount: 15000, month: 1, taxTreatment: 'activeren' },
    { name: 'Renovatie fase 2', amount: 15000, month: 2, taxTreatment: 'activeren' },
    { name: 'Renovatie fase 3 en verduurzaming', amount: 15000, month: 3, taxTreatment: 'activeren' },
  ],
  loans: [
    { name: 'Overbruggingsfinanciering', type: 'onderhands', ltv: 0.8, annualRate: 0.06, termMonths: 24, repayment: 'aflossingsvrij', costs: 1500 },
  ],
  operatingCosts: [
    { name: 'Verzekering', annualAmount: 450 },
    { name: 'OZB eigenaar, riool, waterschap', annualAmount: 700 },
    { name: 'Energie en vaste lasten leegstand', annualAmount: 1200 },
  ],
  exit: { holdingMonths: 12, salePrice: 375000, saleCostsPct: 0.015, saleCostsFixed: 500 },
  tax: { hasFiscalPartner: false, box3OtherSavings: 20000 },
  discountRate: 0.06,
};

export const G7_below: ProjectInput = { ...G5, name: 'G7a WOZ 429.000', wozValue: 429000, purchasePrice: 435000 };
export const G7_above: ProjectInput = { ...G5, name: 'G7b WOZ 431.000', wozValue: 431000, purchasePrice: 435000 };
