// Invoer- en uitvoertypen van de rekenkern.
// Bedragen in euro's; percentages als fractie (0.05 = 5%); maanden geteld vanaf levering (maand 0).

export type Strategy = 'buy_hold' | 'buy_renovate_sell';
export type Structure = 'prive' | 'bv';
export type PropertyKind = 'woning' | 'niet_woning';
/** Soort commercieel vastgoed; bepaalt het huurregime en een aantal wettelijke eisen. */
export type CommercialType = 'kantoor' | 'winkel' | 'horeca' | 'bedrijfshal' | 'overig';
/** Huurregime bedrijfsruimte: 290 (winkel, horeca, ambacht met publiek) of 230a (kantoor, hal, opslag). */
export type LeaseRegime = '290' | '230a';
export type TaxTreatment = 'direct_aftrekbaar' | 'activeren' | 'afschrijven' | 'niet_aftrekbaar';
export type Repayment = 'annuitair' | 'lineair' | 'aflossingsvrij';
export type DataQuality = 'geverifieerd' | 'afgeleid' | 'geschat' | 'ontbrekend';

/** Adres en gebouwgegevens uit de BAG (Kadaster). */
export interface BagAddress {
  verblijfsobjectId: string;
  street: string;
  houseNumber: number;
  houseLetter?: string;
  addition?: string;
  postcode: string;
  city: string;
  /** Gebruiksdoel(en), bijv. "woonfunctie". */
  usage: string;
  /** Status van het verblijfsobject, bijv. "Verblijfsobject in gebruik". */
  status: string;
  pandId?: string;
  pandStatus?: string;
  /** Aantal verblijfsobjecten (adressen) in het pand; meer dan 1 wijst op appartementen of gemengd gebruik. */
  unitsInBuilding?: number;
  /** Datum waarop de gegevens zijn opgehaald (ISO). */
  retrievedOn: string;
  /** Ligging (WGS84). */
  lon?: number;
  lat?: number;
}

/** Soort gegeven: bepaalt hoe zwaar het mag wegen. */
export type DataKind = 'geregistreerd' | 'statistiek' | 'woz' | 'gerealiseerd' | 'vraagprijs' | 'schatting' | 'eigen invoer';

/** Herkomst van een gegeven uit een externe bron. */
export interface SourceMeta {
  id: string;
  name: string;
  url: string;
  license: string;
  kind: DataKind;
  /** Peiljaar of periode waar de cijfers over gaan. */
  period?: string;
  retrievedOn: string;
  reliability: 'hoog' | 'middel' | 'laag';
  note?: string;
}

export type DwellingType = 'appartement' | 'tussenwoning' | 'hoekwoning' | 'twee-onder-een-kap' | 'vrijstaand';
/** Staat van een woning, in vaste niveaus zodat woningen eerlijk te vergelijken zijn. */
export type Condition = 'opknapper' | 'gedateerd' | 'goed' | 'gerenoveerd';

/** Een vergelijkbare woning die de gebruiker invoert; oppervlakte, bouwjaar en ligging komen bij voorkeur uit de BAG. */
export interface Comparable {
  id: string;
  /** aankoop: in de staat waarin je koopt; verkoop: in de staat waarin je verkoopt (na verbouwing). */
  group: 'aankoop' | 'verkoop';
  street?: string;
  houseNumber?: number;
  houseLetter?: string;
  addition?: string;
  postcode?: string;
  city?: string;
  price: number;
  priceType: 'verkocht' | 'vraagprijs';
  /** Verkoopdatum (verkocht) of datum van de vraagprijs, ISO. */
  date: string;
  livingAreaM2?: number;
  buildYear?: number;
  dwellingType?: DwellingType;
  condition?: Condition;
  energyLabel?: string;
  unitsInBuilding?: number;
  lon?: number;
  lat?: number;
  /** Herkomst per veld (bijv. BAG voor oppervlakte). */
  sources?: Record<string, FieldSource>;
  /** Waar de prijs vandaan komt, bijv. "Funda verkocht" of "makelaar". */
  priceSource?: string;
  note?: string;
}

/** Prijsindex bestaande koopwoningen per kwartaal (CBS), om oudere verkopen naar nu te brengen. */
export interface PriceIndexSeries {
  regionCode: string;
  regionName: string;
  /** Perioden als "2025KW03". */
  points: Array<{ period: string; value: number }>;
  source: SourceMeta;
}

/** Locatie- en buurtgegevens uit open bronnen (CBS, Kadaster). */
export interface LocationData {
  lon: number;
  lat: number;
  buurt?: { code: string; name: string; wijkCode?: string; municipalityCode: string; municipalityName: string };
  buurtStats?: {
    avgWoz: number | null;
    housingStock: number | null;
    pctSingleFamily: number | null;
    pctMultiFamily: number | null;
    pctOwnerOccupied: number | null;
    year: string;
  };
  municipalityStats?: {
    avgWoz: number | null;
    /** Gemiddelde verkoopprijs bestaande koopwoningen per jaar (gerealiseerd, gemiddelde). */
    avgSalePrice: Array<{ year: number; value: number }>;
  };
  parcel?: { designation: string; sizeM2: number | null; sizeType: string | null };
  province?: { code: string; name: string };
  priceIndex?: PriceIndexSeries;
  sources: SourceMeta[];
}

/** Waar een veld vandaan komt; ontbreekt het, dan is het eigen invoer. */
export interface FieldSource {
  source: string;
  retrievedOn: string;
}

export interface CostItem {
  name: string;
  amount: number;
  /** Deel dat meebeweegt met de koopsom (0,01 = 1%); komt bovenop amount. */
  pctOfPurchase?: number;
  /** Maand waarin de kosten vallen; 0 = levering. */
  month?: number;
  taxTreatment: TaxTreatment;
  quality?: DataQuality;
  /** Btw-tarief (0,21 / 0,09 / 0). Ontbreekt het, dan is het bedrag de totale kostprijs zonder uitsplitsing. */
  vatRate?: number;
  /** Bedrag is exclusief btw (zoals in een offerte). Standaard inclusief. */
  exclVat?: boolean;
}

export interface LoanInput {
  name: string;
  type: 'verhuurhypotheek' | 'overwaarde_eigen_woning' | 'onderhands' | 'bv_lening' | 'zakelijk' | 'overig';
  /** Vast bedrag, of ltv x marktwaarde bij aankoop. Precies een van beide. */
  principal?: number;
  ltv?: number;
  annualRate: number;
  termMonths: number;
  repayment: Repayment;
  /** Afsluitkosten (akte, advies, taxatie voor de bank). */
  costs?: number;
}

export interface OperatingCost {
  name: string;
  annualAmount: number;
  /** Jaarbedrag als fractie van de koopsom (bijv. onderhoud 1%); komt bovenop annualAmount. */
  pctOfPurchase?: number;
  quality?: DataQuality;
  /** Jaarlijkse indexatie, standaard 0. */
  indexation?: number;
  /** Btw-tarief; ontbreekt het, dan zit er geen (bekende) btw in. */
  vatRate?: number;
  /** Bedrag is exclusief btw. Standaard inclusief. */
  exclVat?: boolean;
}

export interface ProjectInput {
  name: string;
  strategy: Strategy;
  structure: Structure;
  propertyKind: PropertyKind;
  /** Bij een niet-woning: soort commercieel vastgoed. */
  commercialType?: CommercialType;
  /** Huurregime; standaard afgeleid uit het soort vastgoed. */
  leaseRegime?: LeaseRegime;
  /** ISO-datum van notariele levering. */
  deliveryDate: string;
  purchasePrice: number;
  /** Marktwaarde (taxatie) bij aankoop. Standaard gelijk aan koopsom. */
  marketValue?: number;
  /** WOZ-waarde (meest recente beschikking). */
  wozValue: number;
  /** Adres uit de BAG, als het project via de adreszoeker is aangemaakt. */
  address?: BagAddress;
  /** Type en staat van deze woning, nu en na de verbouwing. */
  dwellingType?: DwellingType;
  condition?: Condition;
  conditionAfter?: Condition;
  /** Vergelijkbare woningen voor de waardering per m². */
  comparables?: Comparable[];
  /** Buurt-, gemeente- en perceelgegevens bij het adres. */
  location?: LocationData;
  /** Herkomst per veld, bijv. { livingAreaM2: { source: 'BAG (Kadaster)', retrievedOn: '2026-12-08' } }. */
  sources?: Record<string, FieldSource>;
  /** Gebruiksoppervlakte wonen in m² (BAG). Nodig voor alle bedragen per m². */
  livingAreaM2?: number;
  /** Bouwjaar (voor de onderzoekslijst: asbest, fundering). */
  buildYear?: number;
  /** Koopsom per m²; met livingAreaM2 vervangt dit purchasePrice. */
  purchasePricePerM2?: number;
  /** Verbouwing per m²; wordt een investeringspost in maand 1. */
  investmentPerM2?: number;
  /** Reservering onvoorzien als fractie van de verbouwing (0,10 = 10%). */
  investmentContingencyPct?: number;
  /** Btw bij de verbouwing per m²: tarief en of het bedrag exclusief btw is. */
  investmentVat?: { rate: number; exclVat: boolean };
  /** Btw-situatie van het project. */
  vat?: {
    /** Verbouwing levert fiscaal nieuwbouw op ("in wezen nieuwbouw"): verkoop belast met btw. */
    newBuildSale?: boolean;
    /** Niet-woning: gekozen voor verhuur met btw. */
    optedTaxedRent?: boolean;
    /** Huurder valt onder de verlaagde 70%-norm (bijv. makelaar, reisbureau, arbodienst). */
    reducedNorm70?: boolean;
    /** Pand gekocht met btw (levering binnen 2 jaar na eerste ingebruikname): koopsom is exclusief btw, geen overdrachtsbelasting (samenloopvrijstelling). */
    purchaseTaxed?: boolean;
    /** Verkoop met btw via de optie belaste levering (koper gebruikt het pand voor minstens 90% btw-belast). Voorkomt herziening. */
    saleOptTaxed?: boolean;
    /** Maanden na het kwartaal tot de teruggaaf binnen is (aanname, standaard 2). */
    refundLagMonths?: number;
  };
  /** Referenties uit de buurt (optioneel), per m². */
  market?: { salePricePerM2?: number; rentPerM2PerMonth?: number };
  /** Geregistreerd energielabel (A++++ t/m G). */
  energyLabel?: string;
  /** CBS-gemeentecode, bijv. GM0014 voor Groningen. */
  municipalityCode?: string;
  /** Pand ligt in een gebied dat buiten lokale opkoopbescherming valt (bijv. voormalig Ten Boer). */
  outsideBuyToLetArea?: boolean;
  /** Er is een vergunning of uitzondering voor verhuur onder opkoopbescherming. */
  buyToLetPermit?: boolean;
  /** Kosten bij aankoop naast koopsom en overdrachtsbelasting (die rekent de kern zelf). */
  acquisitionCosts: CostItem[];
  /** Verbouwing, verduurzaming, vergunningen. */
  investments: CostItem[];
  /** Waardestijging door investeringen (bij verkoop), standaard 0. */
  investmentValueUplift?: number;
  loans: LoanInput[];
  rent?: {
    monthlyRent: number;
    startMonth?: number;
    vacancyRate?: number;
    annualIncrease?: number;
    /** Huur per m² per maand; met livingAreaM2 vervangt dit monthlyRent. */
    rentPerM2PerMonth?: number;
    /** WWS-punten (bijv. uit de Huurprijscheck); bepaalt segment en huurgrens. */
    wwsPoints?: number;
    /** Verhuur aan gelieerde partij tegen niet-marktconforme huur (geen leegwaarderatio). */
    relatedPartyBelowMarket?: boolean;
    /** Commercieel huurcontract: looptijd, huurvrije periode en herverhuur. */
    lease?: {
      /** Einddatum van het contract of het eerste moment waarop de huurder kan opzeggen (ISO). */
      contractEnd?: string;
      /** Huurvrije maanden aan het begin van het contract. */
      rentFreeMonths?: number;
      /** Maanden leegstand na het einde van het contract voordat een nieuwe huurder betaalt. */
      reletVoidMonths?: number;
      /** Herverhuurkosten (makelaar, incentives) in maanden van de nieuwe huur. */
      reletCostMonths?: number;
      /** Huur per maand na herverhuur; standaard de geïndexeerde huur. */
      reletMonthlyRent?: number;
      /** Looptijd van een nieuw contract in maanden; standaard 60. */
      reletTermMonths?: number;
    };
  };
  operatingCosts: OperatingCost[];
  exit: {
    holdingMonths: number;
    /** Vaste verkoopprijs; anders marktwaarde x groei + uplift. */
    salePrice?: number;
    annualValueGrowth?: number;
    /** Verkoopprijs per m²; met livingAreaM2 vervangt dit salePrice. */
    salePricePerM2?: number;
    /** Verkoopwaarde zonder verbouwing (voor het bod zonder verbouwing). */
    salePriceWithoutRenovation?: number;
    salePriceWithoutRenovationPerM2?: number;
    /** Factor op de verkoopprijs (scenario's), standaard 1. */
    salePriceFactor?: number;
    saleCostsPct?: number;
    saleCostsFixed?: number;
    /** Bij een met btw belaste verkoop: verkoopprijs is inclusief btw (v.o.n.). Standaard ja. */
    salePriceInclVat?: boolean;
  };
  tax: {
    hasFiscalPartner?: boolean;
    /** Aandeel van de gebruiker in gezamenlijk box 3-vermogen bij fiscaal partner (0-1). */
    box3Share?: number;
    /** Overig box 3-vermogen (spaargeld) van de gebruiker, bepaalt welk deel van het heffingsvrij vermogen al gebruikt is. */
    box3OtherSavings?: number;
    /** Jaarlijkse kosten BV (administratie, jaarrekening). */
    bvAnnualCosts?: number;
    /** Bij BV: winst bij verkoop uitkeren als dividend (box 2). */
    distributeAtExit?: boolean;
  };
  /** Disconteringsvoet voor NPV, jaarbasis. */
  discountRate?: number;
  /** Liquiditeitsbuffer bovenop benodigd eigen vermogen. */
  equityBuffer?: number;
}

export interface Warning {
  code: string;
  severity: 'info' | 'waarschuwing' | 'blokkerend';
  message: string;
}

export interface UsedParameter {
  key: string;
  value: unknown;
  status: string;
  validFrom: string;
  sourceUrl: string;
  checkedOn: string;
  forDate: string;
  note?: string;
}

export interface MonthRow {
  month: number;
  date: string;
  rent: number;
  vacancy: number;
  operatingCosts: number;
  interest: number;
  principalRepaid: number;
  loanBalance: number;
  investments: number;
  acquisition: number;
  loanDrawdown: number;
  tax: number;
  sale: number;
  /** Btw die je terugkrijgt (alleen als btw aftrekbaar is). */
  vatRefund: number;
  /** Btw op de verkoop die je afdraagt (alleen bij belaste verkoop). */
  vatOnSale: number;
  /** Herziening: btw die je terugbetaalt omdat het pand binnen de herzieningsperiode zonder btw wordt verkocht. */
  vatRevision: number;
  /** Kasstroom voor de investeerder (eigen vermogen). */
  equityCashflow: number;
}

export interface YearRow {
  year: number;
  rent: number;
  operatingCosts: number;
  interest: number;
  principalRepaid: number;
  tax: number;
  equityCashflow: number;
  taxDetail: Record<string, number>;
}

export interface Metrics {
  totalInvestment: number;
  transferTax: number;
  requiredEquity: number;
  requiredEquityInclBuffer: number;
  grossAnnualRent: number;
  /** Resterende looptijd huurcontract bij aankoop in jaren (WALT bij één huurder); null als onbekend. */
  walt: number | null;
  /** Btw op de koopsom (alleen bij koop met btw). */
  purchaseVat: number;
  /** Btw die bij verkoop zonder btw binnen de herzieningsperiode terugbetaald moet worden. */
  vatRevisionOnSale: number;
  noiYear1: number;
  debtServiceYear1: number;
  /** Bruto aanvangsrendement: jaarhuur / koopsom (kosten koper). */
  bar: number | null;
  /** Netto aanvangsrendement op aankoop: (huur - leegstand - exploitatiekosten) / (koopsom + overdrachtsbelasting + aankoopkosten). */
  nar: number | null;
  /** Netto aanvangsrendement op de totale investering, inclusief verbouwing (zonder financieringskosten). */
  narAllIn: number | null;
  /** Btw die je voorschiet en terugkrijgt (alleen bij aftrekbare btw). */
  vatPrefinanced: number;
  /** Btw in de kosten die je niet terugkrijgt (zit in de investering). */
  vatNonDeductible: number;
  dscr: number | null;
  ltv: number | null;
  monthlyCashflowYear1BeforeTax: number;
  monthlyCashflowYear1AfterTax: number;
  cashOnCashYear1: number | null;
  totalProfitAfterTax: number;
  roi: number | null;
  irr: number | null;
  npv: number | null;
  breakEvenMonthlyRent: number | null;
  breakEvenSalePrice: number | null;
  salePrice: number;
  totalTax: number;
  /** Bedragen per m² woonoppervlakte; null zonder oppervlakte. */
  perM2: {
    purchase: number;
    totalInvestment: number;
    investments: number;
    sale: number;
    breakEvenSale: number | null;
    rentPerMonth: number | null;
  } | null;
}

export interface AnalysisResult {
  engineVersion: string;
  input: ProjectInput;
  months: MonthRow[];
  years: YearRow[];
  metrics: Metrics;
  warnings: Warning[];
  usedParameters: UsedParameter[];
  /** Btw-aftrek die gevolgd wordt (herziening): per post het bedrag, startjaar en de periode. */
  vatRevisionItems: Array<{ label: string; vat: number; startYear: number; periodYears: number }>;
}
