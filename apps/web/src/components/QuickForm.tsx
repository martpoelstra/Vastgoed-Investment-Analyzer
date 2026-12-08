import { CONDITION_DESCRIPTION, CONDITION_LABEL, DWELLING_LABEL, normalizeInput, splitVat, vatRegime, type Condition, type DwellingType, type LoanInput, type ProjectInput } from '../lib/core.ts';
import { CheckField, NumField, Section, SelectField, TextField, VatField } from './Fields.tsx';
import { euro } from '../lib/format.ts';
import { AddressLookup } from './AddressLookup.tsx';
import { Comparables } from './Comparables.tsx';

const typeOptions: Array<[string, string]> = [['', 'Kies…'], ...(Object.entries(DWELLING_LABEL) as Array<[string, string]>)];
const conditionOptions: Array<[string, string]> = [['', 'Kies…'], ...(Object.entries(CONDITION_LABEL) as Array<[string, string]>)];

/** Korte invoer: de velden waar een belegger eerst naar kijkt. Al het andere heeft standaardwaarden. */
export function QuickForm({ value, onChange }: { value: ProjectInput; onChange: (p: ProjectInput) => void }) {
  const p = value;
  const n = normalizeInput(p);
  const area = p.livingAreaM2 && p.livingAreaM2 > 0 ? p.livingAreaM2 : null;
  const bh = p.strategy === 'buy_hold';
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
        <NumField label="Woonoppervlakte (m²)" value={p.livingAreaM2} optional onChange={(v) => set({ livingAreaM2: v })} hint={src('livingAreaM2') ?? 'Gebruiksoppervlakte, zie BAG'} />
        <NumField label="Bouwjaar" value={p.buildYear} optional hint={src('buildYear')} onChange={(v) => set({ buildYear: v === undefined ? undefined : Math.round(v) })} />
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

      {bh ? (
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

      <Comparables value={p} onChange={onChange} />

      <Section title="Eigen marktinschatting" note="Alleen nodig als je (nog) geen vergelijkbare woningen hebt ingevoerd; vergelijkbare woningen gaan voor. Wordt getoond als eigen invoer.">
        <NumField label="Verkoopprijs per m²" kind="eur" optional value={p.market?.salePricePerM2} onChange={(v) => set({ market: { ...p.market, salePricePerM2: v } })} />
        {bh ? <NumField label="Huur per m² per maand" kind="eur" optional value={p.market?.rentPerM2PerMonth} onChange={(v) => set({ market: { ...p.market, rentPerM2PerMonth: v } })} /> : null}
      </Section>
    </form>
  );
}

/** Btw-situatie: wat de app aanneemt en hoeveel btw er in de kosten zit. */
function VatSection({ p, n, set }: { p: ProjectInput; n: ProjectInput; set: (patch: Partial<ProjectInput>) => void }) {
  const regime = vatRegime(p);
  const items = [...n.acquisitionCosts, ...n.investments];
  const vat = items.reduce((s, c) => s + splitVat(c.amount, c.vatRate, c.exclVat).vat, 0);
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
      {p.strategy === 'buy_hold' && p.propertyKind === 'niet_woning' ? (
        <CheckField label="Verhuur met btw (optie belaste verhuur)" hint="Huurder gebruikt het pand voor minstens 90% voor btw-belaste prestaties en niets als woning." value={p.vat?.optedTaxedRent} onChange={(v) => setVat({ optedTaxedRent: v })} />
      ) : null}
      <p className="muted small">
        Btw in aankoop- en verbouwingskosten: <strong>{euro(vat)}</strong>, {regime.deductible ? 'die schiet je voor en krijg je terug' : 'die krijg je niet terug en zit dus in je investering'}.
        {unsplit.length ? ` Zonder btw-uitsplitsing: ${unsplit.join(', ')}.` : ''}
      </p>
    </Section>
  );
}
