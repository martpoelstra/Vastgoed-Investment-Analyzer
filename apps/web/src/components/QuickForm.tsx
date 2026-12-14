import { CONDITION_DESCRIPTION, CONDITION_LABEL, DWELLING_LABEL, leaseRegimeOf, normalizeInput, splitVat, vatRegime, type CommercialType, type Condition, type DwellingType, type LoanInput, type ProjectInput } from '../lib/core.ts';
import { CheckField, NumField, Section, SelectField, TextField, VatField } from './Fields.tsx';
import { euro } from '../lib/format.ts';
import { AddressLookup } from './AddressLookup.tsx';
import { Comparables } from './Comparables.tsx';

const typeOptions: Array<[string, string]> = [['', 'Kies…'], ...(Object.entries(DWELLING_LABEL) as Array<[string, string]>)];
const conditionOptions: Array<[string, string]> = [['', 'Kies…'], ...(Object.entries(CONDITION_LABEL) as Array<[string, string]>)];
const kindOptions: Array<[string, string]> = [
  ['woning', 'Woning'],
  ['kantoor', 'Kantoor'],
  ['winkel', 'Winkel'],
  ['horeca', 'Horeca'],
  ['bedrijfshal', 'Bedrijfshal / logistiek'],
  ['overig', 'Overig bedrijfsvastgoed'],
];
/** BAG-gebruiksdoel naar soort vastgoed (alleen als suggestie). */
const BAG_KIND: Record<string, string> = { kantoorfunctie: 'kantoor', winkelfunctie: 'winkel', industriefunctie: 'bedrijfshal', bijeenkomstfunctie: 'horeca', woonfunctie: 'woning' };

/** Korte invoer: de velden waar een belegger eerst naar kijkt. Al het andere heeft standaardwaarden. */
export function QuickForm({ value, onChange }: { value: ProjectInput; onChange: (p: ProjectInput) => void }) {
  const p = value;
  const n = normalizeInput(p);
  const area = p.livingAreaM2 && p.livingAreaM2 > 0 ? p.livingAreaM2 : null;
  const bh = p.strategy === 'buy_hold';
  const commercial = p.propertyKind === 'niet_woning';
  const kind = commercial ? p.commercialType ?? 'overig' : 'woning';
  const bagKind = p.address?.usage ? BAG_KIND[p.address.usage.split(/[,;]/)[0].trim().toLowerCase()] : undefined;
  const regime = leaseRegimeOf(p);
  const setKind = (k: string) => (k === 'woning' ? set({ propertyKind: 'woning', commercialType: undefined }) : set({ propertyKind: 'niet_woning', commercialType: k as CommercialType }));
  const set = (patch: Partial<ProjectInput>) => {
    // Een veld dat de gebruiker zelf aanpast is geen BAG-gegeven meer.
    const sources = { ...(p.sources ?? {}) };
    for (const k of Object.keys(patch)) for (const s of Object.keys(sources)) if (s === k || s.startsWith(k + '.')) delete sources[s];
    onChange({ ...p, ...patch, sources });
  };
  const src = (k: string) => (p.sources?.[k] ? `Bron: ${p.sources[k].source}, ${p.sources[k].retrievedOn}` : undefined);
  const per = (total: number | undefined) => (area && total !== undefined ? Math.round(total / area) : undefined);

  const loan: LoanInput | undefined = p.loans[0];
  const ltv = loan ? loan.ltv ?? (loan.principal ?? 0) / (p.marketValue ?? n.purchasePrice) : 0;
  const setLoan = (patch: Partial<LoanInput>) => {
    const base: LoanInput = loan ?? (bh
      ? { name: 'Verhuurhypotheek', type: 'verhuurhypotheek', ltv: 0.7, annualRate: 0.05, termMonths: 360, repayment: 'annuitair', costs: 2500 }
      : { name: 'Overbruggingsfinanciering', type: 'onderhands', ltv: 0.8, annualRate: 0.06, termMonths: 24, repayment: 'aflossingsvrij', costs: 1500 });
    const next = { ...base, ...patch };
    if (patch.ltv !== undefined) delete next.principal;
    set({ loans: [next, ...p.loans.slice(1)] });
  };

  return (
    <form className="editor" onSubmit={(e) => e.preventDefault()}>
      <AddressLookup value={p} onChange={onChange} />
      <Section title="Het pand">
        <TextField label="Naam of adres" value={p.name} onChange={(name) => set({ name })} />
        <SelectField
          label="Strategie"
          value={p.strategy}
          options={[
            ['buy_hold', 'Kopen en verhuren'],
            ['buy_renovate_sell', 'Kopen, verbouwen, verkopen'],
          ]}
          onChange={(strategy) => set({ strategy, rent: strategy === 'buy_hold' ? p.rent ?? { monthlyRent: 1000, startMonth: 1, vacancyRate: 0.02, annualIncrease: 0.03 } : p.rent })}
        />
        <label className="field">
          <span className="field-label">Soort vastgoed</span>
          <select value={kind} onChange={(e) => setKind(e.target.value)}>
            {kindOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {bagKind && bagKind !== kind ? (
            <span className="field-hint">
              BAG: {p.address!.usage}.{' '}
              <button type="button" className="link" onClick={() => setKind(bagKind)}>Zet op {kindOptions.find(([k]) => k === bagKind)?.[1].toLowerCase()}</button>
            </span>
          ) : regime ? <span className="field-hint">Huurregime {regime === '290' ? '290-bedrijfsruimte (5 + 5 jaar huurbescherming)' : '230a-bedrijfsruimte (looptijd volgens contract)'}</span> : null}
        </label>
        <NumField label={commercial ? 'Oppervlakte (m², gebruiksoppervlakte)' : 'Woonoppervlakte (m²)'} value={p.livingAreaM2} optional onChange={(v) => set({ livingAreaM2: v })} hint={src('livingAreaM2') ?? 'Gebruiksoppervlakte, zie BAG'} />
        <NumField label="Bouwjaar" value={p.buildYear} optional hint={src('buildYear')} onChange={(v) => set({ buildYear: v === undefined ? undefined : Math.round(v) })} />
        {!commercial ? (<>
        <label className="field">
          <span className="field-label">Type woning</span>
          <select value={p.dwellingType ?? ''} onChange={(e) => set({ dwellingType: (e.target.value || undefined) as DwellingType | undefined })}>
            {typeOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Staat nu</span>
          <select value={p.condition ?? ''} onChange={(e) => set({ condition: (e.target.value || undefined) as Condition | undefined })}>
            {conditionOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          {p.condition ? <span className="field-hint">{CONDITION_DESCRIPTION[p.condition]}</span> : null}
        </label>
        </>) : null}
        <TextField label="Energielabel" value={p.energyLabel} onChange={(energyLabel) => set({ energyLabel: energyLabel.toUpperCase() || undefined })} />
        <NumField label="WOZ-waarde" kind="eur" value={p.wozValue || undefined} optional onChange={(v) => set({ wozValue: v ?? 0 })} hint="Zelf overnemen uit het WOZ-waardeloket" />
        <SelectField
          label="Gemeente"
          value={p.municipalityCode ?? ''}
          options={[
            ['', 'Overig (geen lokale regels)'],
            ['GM0014', 'Groningen'],
          ]}
          onChange={(c) => set({ municipalityCode: c || undefined })}
        />
        {p.municipalityCode === 'GM0014' ? <CheckField label="Ligt in voormalig Ten Boer" value={p.outsideBuyToLetArea} onChange={(v) => set({ outsideBuyToLetArea: v })} /> : null}
      </Section>

      <Section title="Aankoop en verbouwing">
        <NumField label="Koopsom" kind="eur" value={n.purchasePrice || undefined} optional onChange={(v) => { const q = { ...p, purchasePrice: v ?? 0 }; delete q.purchasePricePerM2; onChange(q); }} />
        <NumField label="Koopsom per m²" kind="eur" optional value={per(n.purchasePrice)} onChange={(v) => set({ purchasePricePerM2: v })} hint={area ? undefined : 'Vul eerst de oppervlakte in'} />
        <NumField
          label="Aankoopmakelaar (% van koopsom)"
          kind="pct"
          optional
          value={p.acquisitionCosts.find((c) => c.name === 'Aankoopmakelaar')?.pctOfPurchase}
          onChange={(v) => {
            const rest = p.acquisitionCosts.filter((c) => c.name !== 'Aankoopmakelaar');
            set({ acquisitionCosts: v ? [...rest, { name: 'Aankoopmakelaar', amount: 0, pctOfPurchase: v, taxTreatment: 'activeren', quality: 'geschat', vatRate: 0.21, exclVat: true }] : rest });
          }}
        />
        <NumField label="Verbouwing per m²" kind="eur" optional value={p.investmentPerM2} onChange={(v) => set({ investmentPerM2: v })} />
        <VatField
          label="Btw bij verbouwing per m²"
          value={{ vatRate: p.investmentVat?.rate, exclVat: p.investmentVat?.exclVat }}
          onChange={(v) => set({ investmentVat: v.vatRate === undefined ? undefined : { rate: v.vatRate, exclVat: !!v.exclVat } })}
        />
        <NumField label="Onvoorzien" kind="pct" optional value={p.investmentContingencyPct} onChange={(v) => set({ investmentContingencyPct: v })} hint="Vuistregel: 10% van de verbouwing" />
      </Section>

      {bh && commercial ? <CommercialRent p={p} n={n} area={area} set={set} /> : null}
      {bh && !commercial ? (
        <Section title="Verhuur">
          <NumField label="Huur per maand" kind="eur" value={n.rent?.monthlyRent || undefined} optional onChange={(v) => { const rent = { ...p.rent!, monthlyRent: v ?? 0 }; delete rent.rentPerM2PerMonth; set({ rent }); }} />
          <NumField label="Huur per m² per maand" kind="eur" optional value={area && n.rent ? Math.round((n.rent.monthlyRent / area) * 100) / 100 : undefined} onChange={(v) => set({ rent: { ...p.rent!, rentPerM2PerMonth: v } })} />
          <NumField label="WWS-punten" optional value={p.rent?.wwsPoints} onChange={(v) => set({ rent: { ...p.rent!, wwsPoints: v === undefined ? undefined : Math.round(v) } })} hint="Huurprijscheck Rijksoverheid" />
        </Section>
      ) : null}

      <Section title="Verkoop">
        {bh ? (
          <>
            <NumField label="Aanhouden (jaren)" value={Math.round((p.exit.holdingMonths / 12) * 10) / 10} onChange={(v) => set({ exit: { ...p.exit, holdingMonths: Math.max(1, Math.round((v ?? 1) * 12)) } })} />
            <NumField label="Waardegroei per jaar" kind="pct" value={p.exit.annualValueGrowth ?? 0} onChange={(v) => set({ exit: { ...p.exit, annualValueGrowth: v ?? 0 } })} />
          </>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Staat na verbouwing</span>
              <select value={p.conditionAfter ?? ''} onChange={(e) => set({ conditionAfter: (e.target.value || undefined) as Condition | undefined })}>
                {conditionOptions.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <NumField label="Verkoopprijs" kind="eur" optional hint={src('exit.salePrice')} value={n.exit.salePrice} onChange={(v) => { const exit = { ...p.exit, salePrice: v }; delete exit.salePricePerM2; set({ exit }); }} />
            <NumField label="Verkoopprijs per m²" kind="eur" optional value={per(n.exit.salePrice)} onChange={(v) => set({ exit: { ...p.exit, salePricePerM2: v } })} />
            <NumField label="Verkoopwaarde zonder verbouwing" kind="eur" optional value={n.exit.salePriceWithoutRenovation} onChange={(v) => { const exit = { ...p.exit, salePriceWithoutRenovation: v }; delete exit.salePriceWithoutRenovationPerM2; set({ exit }); }} hint={src('exit.salePriceWithoutRenovation') ?? 'Voor het bod zonder verbouwing'} />
            <NumField label="Doorlooptijd tot verkoop (maanden)" value={p.exit.holdingMonths} onChange={(v) => set({ exit: { ...p.exit, holdingMonths: Math.max(1, Math.round(v ?? 1)) } })} />
          </>
        )}
      </Section>

      <Section title="Financiering">
        <NumField label="Lening (% van waarde)" kind="pct" value={ltv} onChange={(v) => setLoan({ ltv: v ?? 0 })} />
        <NumField label="Rente per jaar" kind="pct" value={loan?.annualRate ?? 0} onChange={(v) => setLoan({ annualRate: v ?? 0 })} />
        <SelectField
          label="Structuur"
          value={p.structure}
          options={[
            ['prive', 'Prive (box 3)'],
            ['bv', 'BV (Vpb + box 2)'],
          ]}
          onChange={(structure) => set({ structure, tax: structure === 'bv' ? { ...p.tax, bvAnnualCosts: p.tax.bvAnnualCosts ?? 1500, distributeAtExit: p.tax.distributeAtExit ?? true } : p.tax })}
        />
      </Section>

      <VatSection p={p} n={n} set={set} />

      {commercial ? (
        <Section title="Waardering" note="Commercieel vastgoed wordt gewaardeerd op huur en marktrendement (BAR), niet op m²-prijzen van verkochte woningen. Die waardering volgt in een volgende stap; vul zo lang de markthuur per m² in bij Verhuur.">
          <NumField label="Eigen marktprijs per m² (optioneel)" kind="eur" optional value={p.market?.salePricePerM2} onChange={(v) => set({ market: { ...(p.market ?? {}), salePricePerM2: v } })} hint="Wordt getoond als eigen invoer" />
        </Section>
      ) : (
        <Comparables value={p} onChange={onChange} />
      )}

      {!commercial ? (
      <Section title="Eigen marktinschatting" note="Alleen nodig als je (nog) geen vergelijkbare woningen hebt ingevoerd; vergelijkbare woningen gaan voor. Wordt getoond als eigen invoer.">
        <NumField label="Verkoopprijs per m²" kind="eur" optional value={p.market?.salePricePerM2} onChange={(v) => set({ market: { ...p.market, salePricePerM2: v } })} />
        {bh ? <NumField label="Huur per m² per maand" kind="eur" optional value={p.market?.rentPerM2PerMonth} onChange={(v) => set({ market: { ...p.market, rentPerM2PerMonth: v } })} /> : null}
      </Section>
      ) : null}
    </form>
  );
}

/** Btw-situatie: wat de app aanneemt en hoeveel btw er in de kosten zit. */
function VatSection({ p, n, set }: { p: ProjectInput; n: ProjectInput; set: (patch: Partial<ProjectInput>) => void }) {
  const regime = vatRegime(p);
  const items = [...n.acquisitionCosts, ...n.investments];
  const vat = items.reduce((s, c) => s + splitVat(c.amount, c.vatRate, c.exclVat).vat, 0) + (p.vat?.purchaseTaxed ? n.purchasePrice * 0.21 : 0);
  const unsplit = items.filter((c) => c.vatRate === undefined && c.amount > 0).map((c) => c.name);
  const setVat = (patch: NonNullable<ProjectInput['vat']>) => set({ vat: { ...(p.vat ?? {}), ...patch } });
  return (
    <Section title="Btw" note="Of je btw terugkrijgt hangt af van wat je met het pand doet, niet van privé of BV.">
      <p className="vat-reason">{regime.reason}</p>
      {p.strategy === 'buy_renovate_sell' ? (
        <>
          <CheckField
            label="De verbouwing levert fiscaal nieuwbouw op (verkoop met 21% btw)"
            hint="Alleen bij een verbouwing die 'in wezen nieuwbouw' is; de Hoge Raad neemt dat zelden aan. Laat het vooraf toetsen."
            value={p.vat?.newBuildSale}
            onChange={(v) => setVat({ newBuildSale: v })}
          />
          {p.vat?.newBuildSale ? (
            <CheckField
              label="Verkoopprijs is inclusief btw (v.o.n.)"
              value={p.exit.salePriceInclVat !== false}
              onChange={(v) => set({ exit: { ...p.exit, salePriceInclVat: v } })}
            />
          ) : null}
        </>
      ) : null}
      {p.propertyKind === 'niet_woning' ? (
        <>
          <CheckField
            label="Pand gekocht met btw (nieuw pand, levering binnen 2 jaar na eerste ingebruikname)"
            hint="Koopsom is dan exclusief btw en er is geen overdrachtsbelasting (samenloopvrijstelling). Laat de notaris de voorwaarden bevestigen."
            value={p.vat?.purchaseTaxed}
            onChange={(v) => setVat({ purchaseTaxed: v })}
          />
          {p.strategy === 'buy_hold' ? (
            <>
              <CheckField label="Verhuur met btw (optie belaste verhuur)" hint="Huurder gebruikt het pand voor minstens 90% voor btw-belaste prestaties en niets als woning; jullie kiezen er samen voor." value={p.vat?.optedTaxedRent} onChange={(v) => setVat({ optedTaxedRent: v })} />
              {p.vat?.optedTaxedRent ? (
                <>
                  <CheckField label="Huurder valt onder de 70%-norm" hint="Bijvoorbeeld makelaar, reisbureau, arbodienst of werkgeversorganisatie." value={p.vat?.reducedNorm70} onChange={(v) => setVat({ reducedNorm70: v })} />
                  <CheckField label="Bij verkoop: optie belaste levering" hint="Koper gebruikt het pand voor minstens 90% btw-belast. Voorkomt dat je btw moet terugbetalen (herziening)." value={p.vat?.saleOptTaxed} onChange={(v) => setVat({ saleOptTaxed: v })} />
                </>
              ) : null}
            </>
          ) : null}
        </>
      ) : null}
      <p className="muted small">
        Btw in aankoop- en verbouwingskosten: <strong>{euro(vat)}</strong>, {regime.deductible ? 'die schiet je voor en krijg je terug' : 'die krijg je niet terug en zit dus in je investering'}.
        {unsplit.length ? ` Zonder btw-uitsplitsing: ${unsplit.join(', ')}.` : ''}
      </p>
    </Section>
  );
}

/** Commerciële verhuur: huur per jaar, contract en herverhuur. */
function CommercialRent({ p, n, area, set }: { p: ProjectInput; n: ProjectInput; area: number | null; set: (patch: Partial<ProjectInput>) => void }) {
  const rent = p.rent ?? { monthlyRent: 0, startMonth: 1, vacancyRate: 0, annualIncrease: 0.025 };
  const lease = rent.lease ?? {};
  const setRent = (patch: Partial<NonNullable<ProjectInput['rent']>>) => set({ rent: { ...rent, ...patch } });
  const setLease = (patch: Partial<NonNullable<NonNullable<ProjectInput['rent']>['lease']>>) => setRent({ lease: { ...lease, ...patch } });
  const yearRent = n.rent?.monthlyRent ? n.rent.monthlyRent * 12 : undefined;
  return (
    <Section title="Verhuur (bedrijfsruimte)" note="Bedragen exclusief btw. Herverhuur: na het einde van het contract rekent de app met leegstand, herverhuurkosten en een nieuw contract.">
      <NumField label="Huur per jaar" kind="eur" optional value={yearRent} onChange={(v) => { const r = { ...rent, monthlyRent: (v ?? 0) / 12 }; delete r.rentPerM2PerMonth; set({ rent: r }); }} />
      <NumField label="Huur per m² per jaar" kind="eur" optional value={area && yearRent ? Math.round((yearRent / area) * 100) / 100 : undefined} onChange={(v) => setRent({ rentPerM2PerMonth: v === undefined ? undefined : v / 12 })} hint={area ? undefined : 'Vul eerst de oppervlakte in'} />
      <NumField label="Indexatie per jaar" kind="pct" value={rent.annualIncrease ?? 0} onChange={(v) => setRent({ annualIncrease: v ?? 0 })} hint="Volgens contract, meestal CPI (aanname)" />
      <label className="field">
        <span className="field-label">Contract loopt tot</span>
        <input type="date" value={lease.contractEnd ?? ''} onChange={(e) => setLease({ contractEnd: e.target.value || undefined })} />
        <span className="field-hint">Einddatum of eerste moment waarop de huurder kan opzeggen</span>
      </label>
      <NumField label="Huurvrije periode (maanden)" optional value={lease.rentFreeMonths} onChange={(v) => setLease({ rentFreeMonths: v === undefined ? undefined : Math.round(v) })} />
      <NumField label="Leegstand bij herverhuur (maanden)" optional value={lease.reletVoidMonths} onChange={(v) => setLease({ reletVoidMonths: v === undefined ? undefined : Math.round(v) })} hint="Vuistregel 6; pas aan op het pand" />
      <NumField label="Herverhuurkosten (maanden huur)" optional value={lease.reletCostMonths} onChange={(v) => setLease({ reletCostMonths: v })} hint="Makelaar en incentives; vuistregel 3" />
      <NumField label="Huur per jaar na herverhuur" kind="eur" optional value={lease.reletMonthlyRent !== undefined ? lease.reletMonthlyRent * 12 : undefined} onChange={(v) => setLease({ reletMonthlyRent: v === undefined ? undefined : v / 12 })} hint="Leeg = huidige huur, geïndexeerd" />
      <NumField label="Markthuur per m² per jaar" kind="eur" optional value={p.market?.rentPerM2PerMonth !== undefined ? Math.round(p.market.rentPerM2PerMonth * 12 * 100) / 100 : undefined} onChange={(v) => set({ market: { ...(p.market ?? {}), rentPerM2PerMonth: v === undefined ? undefined : v / 12 } })} hint="Vergelijkbare panden of makelaar; eigen invoer" />
    </Section>
  );
}
