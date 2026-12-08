import { useState } from 'react';
import {
  CONDITION_DESCRIPTION, CONDITION_LABEL, DEFAULT_COMPARABLE_CRITERIA, DWELLING_LABEL, normalizeInput, valueProject,
  type Comparable, type Condition, type DwellingType, type GroupValuation, type ProjectInput,
} from '../lib/core.ts';
import { fetchPand, formatAddress, searchAddress, type BagCandidate } from '../lib/bag.ts';
import { euro } from '../lib/format.ts';

const CONDITIONS = Object.keys(CONDITION_LABEL) as Condition[];
const TYPES = Object.keys(DWELLING_LABEL) as DwellingType[];
const today = () => new Date().toISOString().slice(0, 10);
const RELIABILITY: Record<GroupValuation['reliability'], string> = {
  onvoldoende: 'onvoldoende gegevens',
  laag: 'laag (vooral vraagprijzen)',
  middel: 'redelijk',
  hoog: 'goed',
};

type Draft = Partial<Comparable> & { postcodeText?: string; numberText?: string };

/** Vergelijkbare woningen: een aankoopgroep (staat nu) en een verkoopgroep (staat na verbouwing). */
export function Comparables({ value, onChange }: { value: ProjectInput; onChange: (p: ProjectInput) => void }) {
  const bh = value.strategy === 'buy_hold';
  const v = valueProject(normalizeInput(value), today());
  const comps = value.comparables ?? [];
  const setComps = (next: Comparable[]) => onChange({ ...value, comparables: next });

  const useAsSale = (amount: number, field: 'salePrice' | 'salePriceWithoutRenovation', basis: string) => {
    const exit = { ...value.exit, [field]: amount };
    if (field === 'salePrice') delete exit.salePricePerM2;
    else delete exit.salePriceWithoutRenovationPerM2;
    onChange({ ...value, exit, sources: { ...(value.sources ?? {}), [`exit.${field}`]: { source: basis, retrievedOn: today() } } });
  };

  return (
    <fieldset className="section comps">
      <legend>Vergelijkbare woningen</legend>
      <p className="section-note">
        De waarde per m² komt alleen uit woningen die echt lijken: zelfde type, zelfde staat, oppervlakte binnen {Math.round(DEFAULT_COMPARABLE_CRITERIA.areaTolerance * 100)}%, bouwjaar binnen{' '}
        {DEFAULT_COMPARABLE_CRITERIA.buildYearTolerance} jaar, binnen {DEFAULT_COMPARABLE_CRITERIA.maxDistanceM / 1000} km en niet ouder dan {DEFAULT_COMPARABLE_CRITERIA.maxAgeMonths} maanden. Vul per woning
        adres, prijs, datum en staat in; oppervlakte en bouwjaar komen uit de BAG. Minimaal {DEFAULT_COMPARABLE_CRITERIA.minCount} per groep.
      </p>
      <Group
        title="Aankoop: woningen in de staat waarin je koopt"
        group={v.aankoop}
        groupKey="aankoop"
        defaultCondition={value.condition}
        comps={comps}
        setComps={setComps}
        action={!bh && v.aankoop.value ? { label: 'Gebruik als verkoopwaarde zonder verbouwing', run: () => useAsSale(v.aankoop.value!.verwacht, 'salePriceWithoutRenovation', `Vergelijkbare woningen (${v.aankoop.used})`) } : undefined}
      />
      {!bh ? (
        <>
          <Group
            title="Verkoop: woningen in de staat waarin je verkoopt (na verbouwing)"
            group={v.verkoop}
            groupKey="verkoop"
            defaultCondition={value.conditionAfter}
            comps={comps}
            setComps={setComps}
            action={v.verkoop.value ? { label: 'Gebruik als verkoopprijs', run: () => useAsSale(v.verkoop.value!.verwacht, 'salePrice', `Vergelijkbare woningen (${v.verkoop.used})`) } : undefined}
          />
          {v.renovationPremium ? (
            <p className="comps-premium">
              De markt betaalt voor de staat na verbouwing <strong>{euro(v.renovationPremium.perM2)}/m²</strong> meer
              {v.renovationPremium.total !== null ? <> (<strong>{euro(v.renovationPremium.total)}</strong> voor deze woning)</> : null}. Zet dat naast je verbouwingskosten.
            </p>
          ) : null}
        </>
      ) : null}
    </fieldset>
  );
}

function Group({ title, group, groupKey, defaultCondition, comps, setComps, action }: {
  title: string;
  group: GroupValuation;
  groupKey: 'aankoop' | 'verkoop';
  defaultCondition?: Condition;
  comps: Comparable[];
  setComps: (c: Comparable[]) => void;
  action?: { label: string; run: () => void };
}) {
  const [adding, setAdding] = useState(false);
  const remove = (id: string) => setComps(comps.filter((c) => c.id !== id));
  return (
    <div className="comps-group">
      <h4>{title}</h4>
      <div className={`comps-result rel-${group.reliability}`}>
        {group.value && group.perM2 ? (
          <>
            <div className="comps-scen">
              <div><span className="muted small">Voorzichtig</span><strong>{euro(group.value.voorzichtig)}</strong><span className="muted small">{euro(group.perM2.low)}/m²</span></div>
              <div><span className="muted small">Verwacht</span><strong>{euro(group.value.verwacht)}</strong><span className="muted small">{euro(group.perM2.median)}/m²</span></div>
              <div><span className="muted small">Optimistisch</span><strong>{euro(group.value.optimistisch)}</strong><span className="muted small">{euro(group.perM2.high)}/m²</span></div>
            </div>
            <div className="muted small">
              Op basis van {group.used} woning{group.used === 1 ? '' : 'en'} ({group.soldUsed} verkocht) · betrouwbaarheid: <strong>{RELIABILITY[group.reliability]}</strong> · schatting uit vergelijkbare woningen
            </div>
          </>
        ) : (
          <div className="muted small"><strong>Nog geen waarde.</strong></div>
        )}
        {group.notes.length ? <ul className="comps-notes">{group.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
        {action ? <button type="button" className="secondary" onClick={action.run}>{action.label}</button> : null}
      </div>

      {group.rows.length ? (
        <table className="comps-table">
          <thead>
            <tr><th>Adres</th><th>Prijs</th><th>m²</th><th>€/m²</th><th>Bouwjaar</th><th>Type / staat</th><th>Telt mee?</th><th /></tr>
          </thead>
          <tbody>
            {group.rows.map((r) => {
              const c = r.comparable;
              return (
                <tr key={c.id} className={r.included ? 'in' : 'out'}>
                  <td>
                    {c.street ? `${c.street} ${c.houseNumber ?? ''}${c.houseLetter ?? ''}${c.addition ? '-' + c.addition : ''}` : c.postcode ?? '–'}
                    <div className="muted small">{c.priceType === 'verkocht' ? 'verkocht' : 'vraagprijs'} <span className="nowrap">{c.date.split('-').reverse().join('-')}</span>{c.priceSource ? ` · ${c.priceSource}` : ''}{c.energyLabel ? ` · label ${c.energyLabel}` : ''}</div>
                  </td>
                  <td>{euro(c.price)}</td>
                  <td>{c.livingAreaM2 ?? '–'}{c.sources?.livingAreaM2 ? <span className="muted small"> BAG</span> : null}</td>
                  <td>
                    {euro(r.pricePerM2)}
                    {r.indexFactor !== null && Math.abs(r.indexFactor - 1) > 0.0001 ? <div className="muted small">nu {euro(r.adjustedPerM2)}</div> : null}
                  </td>
                  <td>{c.buildYear ?? '–'}</td>
                  <td>{c.dwellingType ? DWELLING_LABEL[c.dwellingType] : '–'} · {c.condition ? CONDITION_LABEL[c.condition] : '–'}</td>
                  <td>
                    {r.included ? 'ja' : <span className="bad-text">nee: {r.reasons.join('; ')}</span>}
                    {r.notes.length ? <div className="muted small">{r.notes.join('; ')}</div> : null}
                  </td>
                  <td><button type="button" className="link danger" onClick={() => remove(c.id)}>verwijder</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}

      {adding ? (
        <AddComparable
          groupKey={groupKey}
          defaultCondition={defaultCondition}
          onCancel={() => setAdding(false)}
          onAdd={(c) => { setComps([...comps, c]); setAdding(false); }}
        />
      ) : (
        <button type="button" className="secondary" onClick={() => setAdding(true)}>+ Vergelijkbare woning toevoegen</button>
      )}
    </div>
  );
}

function AddComparable({ groupKey, defaultCondition, onAdd, onCancel }: { groupKey: 'aankoop' | 'verkoop'; defaultCondition?: Condition; onAdd: (c: Comparable) => void; onCancel: () => void }) {
  const [d, setD] = useState<Draft>({ group: groupKey, priceType: 'verkocht', condition: defaultCondition, date: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [choices, setChoices] = useState<BagCandidate[] | null>(null);
  const set = (patch: Draft) => setD((x) => ({ ...x, ...patch }));
  const numVal = (s: string) => {
    const n = Number(s.replace(/\./g, '').replace(',', '.'));
    return s.trim() === '' || !Number.isFinite(n) ? undefined : n;
  };

  async function lookup() {
    setMsg(null);
    setChoices(null);
    setBusy(true);
    try {
      const list = await searchAddress(d.postcodeText ?? '', Number(d.numberText));
      if (!list.length) setMsg('Niet gevonden in de BAG. Vul oppervlakte en bouwjaar zelf in.');
      else if (list.length === 1) await pick(list[0]);
      else setChoices(list);
    } catch (e) {
      setMsg((e as Error).message === 'Failed to fetch' ? 'De BAG is nu niet bereikbaar. Vul oppervlakte en bouwjaar zelf in.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function pick(c: BagCandidate) {
    setChoices(null);
    const pand = c.pandHref ? await fetchPand(c.pandHref).catch(() => null) : null;
    const src = { source: 'BAG (Kadaster)', retrievedOn: today() };
    set({
      street: c.street, houseNumber: c.houseNumber, houseLetter: c.houseLetter, addition: c.addition, postcode: c.postcode, city: c.city,
      livingAreaM2: c.livingAreaM2 ?? undefined, buildYear: pand?.bouwjaar ?? undefined, unitsInBuilding: pand?.aantalVerblijfsobjecten ?? undefined,
      lon: c.lon, lat: c.lat,
      sources: { ...(c.livingAreaM2 ? { livingAreaM2: src } : {}), ...(pand?.bouwjaar ? { buildYear: src } : {}) },
    });
    setMsg(`${formatAddress(c)} · ${c.livingAreaM2 ?? '?'} m² · bouwjaar ${pand?.bouwjaar ?? '?'}${pand?.aantalVerblijfsobjecten ? ` · pand met ${pand.aantalVerblijfsobjecten} adres${pand.aantalVerblijfsobjecten === 1 ? '' : 'sen'}` : ''}`);
  }

  const missing: string[] = [];
  if (!(d.price && d.price > 0)) missing.push('prijs');
  if (!d.date) missing.push('datum');
  if (!d.livingAreaM2) missing.push('oppervlakte');
  if (!d.condition) missing.push('staat');
  if (!d.dwellingType) missing.push('type');

  const add = () => {
    const c: Comparable = { ...(d as Comparable), id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
    delete (c as Draft).postcodeText;
    delete (c as Draft).numberText;
    onAdd(c);
  };

  return (
    <div className="comps-add">
      <div className="lookup-row">
        <label className="field"><span className="field-label">Postcode</span><input value={d.postcodeText ?? ''} onChange={(e) => set({ postcodeText: e.target.value })} placeholder="9711 AA" /></label>
        <label className="field"><span className="field-label">Huisnummer</span><input value={d.numberText ?? ''} inputMode="numeric" onChange={(e) => set({ numberText: e.target.value.replace(/\D/g, '') })} /></label>
        <button type="button" onClick={lookup} disabled={busy || !d.postcodeText || !d.numberText}>{busy ? 'Zoeken…' : 'Zoek in BAG'}</button>
      </div>
      {choices ? (
        <div className="lookup-choices">
          {choices.map((c) => <button type="button" key={c.verblijfsobjectId} className="secondary choice" onClick={() => pick(c)}>{formatAddress(c)} · {c.livingAreaM2 ?? '?'} m²</button>)}
        </div>
      ) : null}
      {msg ? <p className="muted small">{msg}</p> : null}
      <div className="grid">
        <label className="field"><span className="field-label">Prijs (€)</span><input inputMode="numeric" value={d.price ?? ''} onChange={(e) => set({ price: numVal(e.target.value) })} /></label>
        <label className="field">
          <span className="field-label">Soort prijs</span>
          <select value={d.priceType} onChange={(e) => set({ priceType: e.target.value as Comparable['priceType'] })}>
            <option value="verkocht">Verkocht (transactie)</option>
            <option value="vraagprijs">Vraagprijs</option>
          </select>
        </label>
        <label className="field"><span className="field-label">{d.priceType === 'verkocht' ? 'Verkoopdatum' : 'Datum vraagprijs'}</span><input type="date" value={d.date ?? ''} onChange={(e) => set({ date: e.target.value })} /></label>
        <label className="field">
          <span className="field-label">Woonoppervlakte (m²)</span>
          <input inputMode="numeric" value={d.livingAreaM2 ?? ''} onChange={(e) => { const s = { ...(d.sources ?? {}) }; delete s.livingAreaM2; set({ livingAreaM2: numVal(e.target.value), sources: s }); }} />
          {d.sources?.livingAreaM2 ? <span className="field-hint">Bron: BAG</span> : null}
        </label>
        <label className="field">
          <span className="field-label">Bouwjaar</span>
          <input inputMode="numeric" value={d.buildYear ?? ''} onChange={(e) => { const s = { ...(d.sources ?? {}) }; delete s.buildYear; set({ buildYear: numVal(e.target.value), sources: s }); }} />
          {d.sources?.buildYear ? <span className="field-hint">Bron: BAG</span> : null}
        </label>
        <label className="field">
          <span className="field-label">Type woning</span>
          <select value={d.dwellingType ?? ''} onChange={(e) => set({ dwellingType: (e.target.value || undefined) as DwellingType | undefined })}>
            <option value="">Kies…</option>
            {TYPES.map((t) => <option key={t} value={t}>{DWELLING_LABEL[t]}</option>)}
          </select>
          {d.unitsInBuilding && d.unitsInBuilding > 1 ? <span className="field-hint">BAG: pand met {d.unitsInBuilding} adressen</span> : null}
        </label>
        <label className="field">
          <span className="field-label">Staat</span>
          <select value={d.condition ?? ''} onChange={(e) => set({ condition: (e.target.value || undefined) as Condition | undefined })}>
            <option value="">Kies…</option>
            {CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
          </select>
          {d.condition ? <span className="field-hint">{CONDITION_DESCRIPTION[d.condition]}</span> : null}
        </label>
        <label className="field"><span className="field-label">Energielabel</span><input value={d.energyLabel ?? ''} onChange={(e) => set({ energyLabel: e.target.value.toUpperCase() || undefined })} placeholder="EP-Online" /></label>
        <label className="field"><span className="field-label">Bron van de prijs</span><input value={d.priceSource ?? ''} onChange={(e) => set({ priceSource: e.target.value || undefined })} placeholder="bijv. makelaar, Funda verkocht" /></label>
      </div>
      <div className="comps-add-actions">
        <button type="button" onClick={add} disabled={missing.length > 0}>Toevoegen</button>
        <button type="button" className="link" onClick={onCancel}>Annuleren</button>
        {missing.length ? <span className="muted small">Nog nodig: {missing.join(', ')}</span> : null}
      </div>
    </div>
  );
}
