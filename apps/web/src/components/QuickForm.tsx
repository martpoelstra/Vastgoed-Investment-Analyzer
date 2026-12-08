import { normalizeInput, type LoanInput, type ProjectInput } from '../lib/core.ts';
import { CheckField, NumField, Section, SelectField, TextField } from './Fields.tsx';
import { AddressLookup } from './AddressLookup.tsx';

/** Korte invoer: de velden waar een belegger eerst naar kijkt. Al het andere heeft standaardwaarden. */
export function QuickForm({ value, onChange }: { value: ProjectInput; onChange: (p: ProjectInput) => void }) {
  const p = value;
  const n = normalizeInput(p);
  const area = p.livingAreaM2 && p.livingAreaM2 > 0 ? p.livingAreaM2 : null;
  const bh = p.strategy === 'buy_hold';
  const set = (patch: Partial<ProjectInput>) => {
    // Een veld dat de gebruiker zelf aanpast is geen BAG-gegeven meer.
    const sources = { ...(p.sources ?? {}) };
    for (const k of Object.keys(patch)) delete sources[k];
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
            set({ acquisitionCosts: v ? [...rest, { name: 'Aankoopmakelaar', amount: 0, pctOfPurchase: v, taxTreatment: 'activeren', quality: 'geschat' }] : rest });
          }}
        />
        <NumField label="Verbouwing per m²" kind="eur" optional value={p.investmentPerM2} onChange={(v) => set({ investmentPerM2: v })} />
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
            <NumField label="Verkoopprijs" kind="eur" optional value={n.exit.salePrice} onChange={(v) => { const exit = { ...p.exit, salePrice: v }; delete exit.salePricePerM2; set({ exit }); }} />
            <NumField label="Verkoopprijs per m²" kind="eur" optional value={per(n.exit.salePrice)} onChange={(v) => set({ exit: { ...p.exit, salePricePerM2: v } })} />
            <NumField label="Verkoopwaarde zonder verbouwing" kind="eur" optional value={n.exit.salePriceWithoutRenovation} onChange={(v) => { const exit = { ...p.exit, salePriceWithoutRenovation: v }; delete exit.salePriceWithoutRenovationPerM2; set({ exit }); }} hint="Voor het bod zonder verbouwing" />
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

      <Section title="Markt in de buurt" note="Prijzen per m² van vergelijkbare woningen. Hiermee toetst de app of je goed inkoopt en realistisch rekent.">
        <NumField label="Verkoopprijs per m²" kind="eur" optional value={p.market?.salePricePerM2} onChange={(v) => set({ market: { ...p.market, salePricePerM2: v } })} />
        {bh ? <NumField label="Huur per m² per maand" kind="eur" optional value={p.market?.rentPerM2PerMonth} onChange={(v) => set({ market: { ...p.market, rentPerM2PerMonth: v } })} /> : null}
      </Section>
    </form>
  );
}
