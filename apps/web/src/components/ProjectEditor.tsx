import type { CostItem, LoanInput, OperatingCost, ProjectInput, TaxTreatment } from '../lib/core.ts';
import { CheckField, ListEditor, NumField, Section, SelectField, TextField, VatField } from './Fields.tsx';

const treatments: Array<[TaxTreatment, string]> = [
  ['activeren', 'Activeren (onderdeel kostprijs)'],
  ['direct_aftrekbaar', 'Direct aftrekbaar'],
  ['afschrijven', 'Afschrijven'],
  ['niet_aftrekbaar', 'Niet aftrekbaar'],
];

const quality: Array<[NonNullable<CostItem['quality']>, string]> = [
  ['geschat', 'Geschat'],
  ['geverifieerd', 'Geverifieerd'],
  ['afgeleid', 'Afgeleid'],
  ['ontbrekend', 'Ontbrekend'],
];

function CostRows({ items, onChange, withMonth, addLabel }: { items: CostItem[]; onChange: (c: CostItem[]) => void; withMonth?: boolean; addLabel: string }) {
  return (
    <ListEditor
      items={items}
      onChange={onChange}
      addLabel={addLabel}
      make={() => ({ name: 'Nieuwe post', amount: 0, month: withMonth ? 1 : 0, taxTreatment: 'activeren', quality: 'geschat', ...(withMonth ? { vatRate: 0.21, exclVat: true } : {}) })}
      render={(c, u) => (
        <>
          <TextField label="Omschrijving" value={c.name} onChange={(name) => u({ name })} />
          <NumField label="Bedrag" kind="eur" value={c.amount} onChange={(v) => u({ amount: v ?? 0 })} />
          <VatField value={c} onChange={(v) => u(v)} />
          {!withMonth ? <NumField label="Plus % van koopsom" kind="pct" optional value={c.pctOfPurchase} onChange={(v) => u({ pctOfPurchase: v })} /> : null}
          {withMonth ? <NumField label="Maand na levering" value={c.month ?? 0} onChange={(v) => u({ month: Math.max(0, Math.round(v ?? 0)) })} /> : null}
          <SelectField label="Fiscaal" value={c.taxTreatment} options={treatments} onChange={(taxTreatment) => u({ taxTreatment })} />
          <SelectField label="Zekerheid" value={c.quality ?? 'geschat'} options={quality} onChange={(q) => u({ quality: q })} />
        </>
      )}
    />
  );
}

export function ProjectEditor({ value, onChange }: { value: ProjectInput; onChange: (p: ProjectInput) => void }) {
  const p = value;
  const set = (patch: Partial<ProjectInput>) => onChange({ ...p, ...patch });
  const bh = p.strategy === 'buy_hold';

  return (
    <form className="editor" onSubmit={(e) => e.preventDefault()}>
      <Section title="Project">
        <TextField label="Naam" value={p.name} onChange={(name) => set({ name })} />
        <SelectField
          label="Strategie"
          value={p.strategy}
          options={[
            ['buy_hold', 'Kopen en verhuren'],
            ['buy_renovate_sell', 'Kopen, verbouwen, verkopen'],
          ]}
          onChange={(strategy) =>
            set({ strategy, rent: strategy === 'buy_hold' ? p.rent ?? { monthlyRent: 1000, startMonth: 1, vacancyRate: 0.02, annualIncrease: 0.03 } : p.rent })
          }
        />
        <SelectField
          label="Structuur"
          value={p.structure}
          options={[
            ['prive', 'Prive (box 3)'],
            ['bv', 'BV (Vpb + box 2)'],
          ]}
          onChange={(structure) => set({ structure })}
        />
        <SelectField
          label="Soort pand"
          value={p.propertyKind}
          options={[
            ['woning', 'Woning'],
            ['niet_woning', 'Niet-woning (bedrijf, winkel)'],
          ]}
          onChange={(propertyKind) => set({ propertyKind, commercialType: propertyKind === 'niet_woning' ? p.commercialType ?? 'overig' : undefined })}
        />
        {p.propertyKind === 'niet_woning' ? (
          <>
            <SelectField
              label="Soort bedrijfsvastgoed"
              value={p.commercialType ?? 'overig'}
              options={[
                ['kantoor', 'Kantoor'],
                ['winkel', 'Winkel'],
                ['horeca', 'Horeca'],
                ['bedrijfshal', 'Bedrijfshal / logistiek'],
                ['overig', 'Overig'],
              ]}
              onChange={(commercialType) => set({ commercialType })}
            />
            <SelectField
              label="Huurregime"
              value={p.leaseRegime ?? ''}
              options={[
                ['', 'Automatisch (uit soort vastgoed)'],
                ['290', '290-bedrijfsruimte (winkel, horeca)'],
                ['230a', '230a-bedrijfsruimte (kantoor, hal)'],
              ]}
              onChange={(v) => set({ leaseRegime: (v || undefined) as ProjectInput['leaseRegime'] })}
            />
          </>
        ) : null}
      </Section>

      <Section title="Aankoop" note="Overdrachtsbelasting rekent de app zelf uit op basis van de leveringsdatum; neem die niet op als kostenpost.">
        <NumField label="Koopsom" kind="eur" value={p.purchasePrice} onChange={(v) => set({ purchasePrice: v ?? 0 })} />
        <NumField label="Marktwaarde (taxatie)" kind="eur" optional value={p.marketValue} onChange={(v) => set({ marketValue: v })} hint="Leeg = gelijk aan koopsom" />
        <NumField label="WOZ-waarde" kind="eur" value={p.wozValue} onChange={(v) => set({ wozValue: v ?? 0 })} />
        <TextField label="Leveringsdatum" type="date" value={p.deliveryDate} onChange={(deliveryDate) => set({ deliveryDate })} />
        <TextField label="Energielabel" value={p.energyLabel} onChange={(energyLabel) => set({ energyLabel: energyLabel.toUpperCase() || undefined })} hint="Controleer op ep-online.nl" />
        <SelectField
          label="Gemeente (lokale regels)"
          value={p.municipalityCode ?? ''}
          options={[
            ['', 'Geen lokale regels'],
            ['GM0014', 'Groningen'],
          ]}
          onChange={(c) => set({ municipalityCode: c || undefined })}
        />
        {p.municipalityCode === 'GM0014' ? (
          <>
            <CheckField label="Ligt in voormalig Ten Boer" value={p.outsideBuyToLetArea} onChange={(v) => set({ outsideBuyToLetArea: v })} hint="Daar geldt geen opkoopbescherming" />
            <CheckField label="Vergunning of uitzondering voor verhuur" value={p.buyToLetPermit} onChange={(v) => set({ buyToLetPermit: v })} />
          </>
        ) : null}
      </Section>

      <Section title="Kosten bij aankoop">
        <CostRows items={p.acquisitionCosts} onChange={(acquisitionCosts) => set({ acquisitionCosts })} addLabel="Kostenpost toevoegen" />
      </Section>

      <Section title="Verbouwing en verduurzaming">
        <CostRows items={p.investments} onChange={(investments) => set({ investments })} withMonth addLabel="Investering toevoegen" />
        <NumField label="Waardestijging door investeringen" kind="eur" optional value={p.investmentValueUplift} onChange={(v) => set({ investmentValueUplift: v })} />
      </Section>

      <Section title="Financiering">
        <ListEditor<LoanInput>
          items={p.loans}
          onChange={(loans) => set({ loans })}
          addLabel="Lening toevoegen"
          make={() => ({ name: 'Lening', type: 'verhuurhypotheek', ltv: 0.6, annualRate: 0.05, termMonths: 360, repayment: 'annuitair', costs: 0 })}
          render={(l, u) => (
            <>
              <TextField label="Naam" value={l.name} onChange={(name) => u({ name })} />
              <SelectField
                label="Soort"
                value={l.type}
                options={[
                  ['verhuurhypotheek', 'Verhuurhypotheek'],
                  ['overwaarde_eigen_woning', 'Overwaarde eigen woning'],
                  ['onderhands', 'Onderhandse lening'],
                  ['bv_lening', 'Lening eigen BV'],
                  ['zakelijk', 'Zakelijke financiering'],
                  ['overig', 'Overig'],
                ]}
                onChange={(type) => u({ type })}
              />
              <SelectField
                label="Bedrag op basis van"
                value={l.ltv !== undefined ? 'ltv' : 'bedrag'}
                options={[
                  ['ltv', 'Percentage van marktwaarde (LTV)'],
                  ['bedrag', 'Vast bedrag'],
                ]}
                onChange={(mode) => u(mode === 'ltv' ? { ltv: 0.7, principal: undefined } : { principal: Math.round((l.ltv ?? 0.7) * (p.marketValue ?? p.purchasePrice)), ltv: undefined })}
              />
              {l.ltv !== undefined ? (
                <NumField label="LTV" kind="pct" value={l.ltv} onChange={(v) => u({ ltv: v ?? 0 })} />
              ) : (
                <NumField label="Bedrag" kind="eur" value={l.principal} onChange={(v) => u({ principal: v ?? 0 })} />
              )}
              <NumField label="Rente per jaar" kind="pct" value={l.annualRate} onChange={(v) => u({ annualRate: v ?? 0 })} />
              <NumField label="Looptijd (maanden)" value={l.termMonths} onChange={(v) => u({ termMonths: Math.max(1, Math.round(v ?? 1)) })} />
              <SelectField
                label="Aflossing"
                value={l.repayment}
                options={[
                  ['annuitair', 'Annuitair'],
                  ['lineair', 'Lineair'],
                  ['aflossingsvrij', 'Aflossingsvrij'],
                ]}
                onChange={(repayment) => u({ repayment })}
              />
              <NumField label="Afsluitkosten" kind="eur" value={l.costs ?? 0} onChange={(v) => u({ costs: v ?? 0 })} />
            </>
          )}
        />
      </Section>

      {bh ? (
        <Section title="Verhuur" note="Tot en met 186 WWS-punten geldt een wettelijke maximale huur. Bereken de punten met de Huurprijscheck van de Rijksoverheid.">
          <NumField label="Huur per maand (kaal)" kind="eur" value={p.rent?.monthlyRent} onChange={(v) => set({ rent: { ...p.rent!, monthlyRent: v ?? 0 } })} />
          <NumField label="WWS-punten" optional value={p.rent?.wwsPoints} onChange={(v) => set({ rent: { ...p.rent!, wwsPoints: v === undefined ? undefined : Math.round(v) } })} />
          <NumField label="Leegstand" kind="pct" value={p.rent?.vacancyRate ?? 0} onChange={(v) => set({ rent: { ...p.rent!, vacancyRate: v ?? 0 } })} />
          <NumField label="Huurstijging per jaar" kind="pct" value={p.rent?.annualIncrease ?? 0} onChange={(v) => set({ rent: { ...p.rent!, annualIncrease: v ?? 0 } })} />
          <NumField label="Eerste huurmaand" value={p.rent?.startMonth ?? 1} onChange={(v) => set({ rent: { ...p.rent!, startMonth: Math.max(0, Math.round(v ?? 1)) } })} />
          <CheckField label="Verhuur aan familie onder marktprijs" value={p.rent?.relatedPartyBelowMarket} onChange={(v) => set({ rent: { ...p.rent!, relatedPartyBelowMarket: v } })} />
        </Section>
      ) : null}

      <Section title="Exploitatiekosten per jaar">
        <ListEditor<OperatingCost>
          items={p.operatingCosts}
          onChange={(operatingCosts) => set({ operatingCosts })}
          addLabel="Kostenpost toevoegen"
          make={() => ({ name: 'Nieuwe post', annualAmount: 0, indexation: 0.02 })}
          render={(c, u) => (
            <>
              <TextField label="Omschrijving" value={c.name} onChange={(name) => u({ name })} />
              <NumField label="Bedrag per jaar" kind="eur" value={c.annualAmount} onChange={(v) => u({ annualAmount: v ?? 0 })} />
              <VatField value={c} onChange={(v) => u(v)} />
              <NumField label="Plus % van koopsom" kind="pct" optional value={c.pctOfPurchase} onChange={(v) => u({ pctOfPurchase: v })} />
              <NumField label="Indexatie" kind="pct" value={c.indexation ?? 0} onChange={(v) => u({ indexation: v ?? 0 })} />
            </>
          )}
        />
      </Section>

      <Section title="Verkoop">
        <NumField label="Looptijd (maanden)" value={p.exit.holdingMonths} onChange={(v) => set({ exit: { ...p.exit, holdingMonths: Math.max(1, Math.round(v ?? 1)) } })} />
        <NumField label="Vaste verkoopprijs" kind="eur" optional value={p.exit.salePrice} onChange={(v) => set({ exit: { ...p.exit, salePrice: v } })} hint="Leeg = marktwaarde met waardegroei" />
        <NumField label="Waardegroei per jaar" kind="pct" value={p.exit.annualValueGrowth ?? 0} onChange={(v) => set({ exit: { ...p.exit, annualValueGrowth: v ?? 0 } })} />
        <NumField label="Verkoopkosten" kind="pct" value={p.exit.saleCostsPct ?? 0} onChange={(v) => set({ exit: { ...p.exit, saleCostsPct: v ?? 0 } })} />
        <NumField label="Vaste verkoopkosten" kind="eur" value={p.exit.saleCostsFixed ?? 0} onChange={(v) => set({ exit: { ...p.exit, saleCostsFixed: v ?? 0 } })} />
      </Section>

      <Section title="Fiscaal en rendement">
        <CheckField label="Fiscaal partner" value={p.tax.hasFiscalPartner} onChange={(v) => set({ tax: { ...p.tax, hasFiscalPartner: v } })} hint="Verdubbelt heffingsvrij vermogen en schijfgrens box 2" />
        {p.structure === 'prive' ? (
          <NumField label="Overig spaargeld in box 3" kind="eur" value={p.tax.box3OtherSavings ?? 0} onChange={(v) => set({ tax: { ...p.tax, box3OtherSavings: v ?? 0 } })} />
        ) : (
          <>
            <NumField label="Kosten BV per jaar" kind="eur" value={p.tax.bvAnnualCosts ?? 0} onChange={(v) => set({ tax: { ...p.tax, bvAnnualCosts: v ?? 0 } })} />
            <CheckField label="Winst bij verkoop uitkeren (box 2)" value={p.tax.distributeAtExit} onChange={(v) => set({ tax: { ...p.tax, distributeAtExit: v } })} />
          </>
        )}
        <NumField label="Disconteringsvoet (NPV)" kind="pct" value={p.discountRate ?? 0.06} onChange={(v) => set({ discountRate: v })} />
        <NumField label="Liquiditeitsbuffer" kind="eur" value={p.equityBuffer ?? 0} onChange={(v) => set({ equityBuffer: v ?? 0 })} />
      </Section>
    </form>
  );
}
