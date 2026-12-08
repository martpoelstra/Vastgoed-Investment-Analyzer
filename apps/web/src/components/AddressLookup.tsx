import { useState } from 'react';
import type { ProjectInput } from '../lib/core.ts';
import { fetchPand, formatAddress, searchAddress, type BagCandidate } from '../lib/bag.ts';
import { fetchLocation } from '../lib/sources/index.ts';
import { NeighbourhoodPanel } from './NeighbourhoodPanel.tsx';

const BAG = 'BAG (Kadaster)';

/** Zoekt een adres in de BAG en vult oppervlakte, bouwjaar, gemeente en adres in. */
export function AddressLookup({ value, onChange }: { value: ProjectInput; onChange: (p: ProjectInput) => void }) {
  const [postcode, setPostcode] = useState(value.address?.postcode ?? '');
  const [number, setNumber] = useState(value.address ? String(value.address.houseNumber) : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<BagCandidate[] | null>(null);
  const [failed, setFailed] = useState<string[]>([]);

  async function search() {
    setError(null);
    setCandidates(null);
    setBusy(true);
    try {
      const list = await searchAddress(postcode, Number(number));
      if (list.length === 0) setError('Geen adres gevonden in de BAG. Controleer postcode en huisnummer.');
      else if (list.length === 1) await choose(list[0]);
      else setCandidates(list);
    } catch (e) {
      setError((e as Error).message === 'Failed to fetch' ? 'De BAG is nu niet bereikbaar. Probeer het later opnieuw of vul de gegevens zelf in.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function choose(c: BagCandidate) {
    setBusy(true);
    setError(null);
    try {
      const hasPoint = c.lon !== undefined && c.lat !== undefined;
      const [pand, loc] = await Promise.all([
        c.pandHref ? fetchPand(c.pandHref).catch(() => null) : Promise.resolve(null),
        hasPoint ? fetchLocation(c.lon!, c.lat!).catch(() => null) : Promise.resolve(null),
      ]);
      setFailed(loc ? loc.failed : hasPoint ? ['CBS buurtgegevens', 'Kadastrale kaart'] : []);
      const today = new Date().toISOString().slice(0, 10);
      const src = { source: BAG, retrievedOn: today };
      const sources = { ...(value.sources ?? {}) };
      const next: ProjectInput = { ...value };
      next.address = {
        verblijfsobjectId: c.verblijfsobjectId,
        street: c.street,
        houseNumber: c.houseNumber,
        houseLetter: c.houseLetter,
        addition: c.addition,
        postcode: c.postcode,
        city: c.city,
        usage: c.usage,
        status: c.status,
        pandId: pand?.identificatie ?? undefined,
        pandStatus: pand?.status ?? undefined,
        unitsInBuilding: pand?.aantalVerblijfsobjecten ?? undefined,
        retrievedOn: today,
        lon: c.lon,
        lat: c.lat,
      };
      if (loc) next.location = loc.location;
      else delete next.location;
      if (c.livingAreaM2) {
        next.livingAreaM2 = c.livingAreaM2;
        sources.livingAreaM2 = src;
      }
      if (pand?.bouwjaar) {
        next.buildYear = pand.bouwjaar;
        sources.buildYear = src;
      }
      if (c.municipalityCode) {
        next.municipalityCode = c.municipalityCode;
        sources.municipalityCode = src;
      }
      sources.address = src;
      next.sources = sources;
      if (!value.name || /^Nieuw project/.test(value.name)) next.name = formatAddress(c);
      onChange(next);
      setCandidates(null);
    } finally {
      setBusy(false);
    }
  }

  const a = value.address;
  return (
    <fieldset className="section lookup">
      <legend>Adres opzoeken in het Kadaster</legend>
      <div className="lookup-row">
        <label className="field">
          <span className="field-label">Postcode</span>
          <input value={postcode} onChange={(e) => setPostcode(e.target.value)} placeholder="9711 AA" autoComplete="postal-code" />
        </label>
        <label className="field">
          <span className="field-label">Huisnummer</span>
          <input value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, ''))} inputMode="numeric" placeholder="5" />
        </label>
        <button type="button" onClick={search} disabled={busy || !postcode || !number}>
          {busy ? 'Zoeken…' : 'Zoek in BAG'}
        </button>
      </div>
      {error ? <p className="lookup-error">{error}</p> : null}
      {candidates ? (
        <div className="lookup-choices">
          <p className="muted small">Meerdere adressen op dit huisnummer. Kies het juiste:</p>
          {candidates.map((c) => (
            <button type="button" key={c.verblijfsobjectId} className="secondary choice" onClick={() => choose(c)}>
              {formatAddress(c)} · {c.livingAreaM2 ?? '?'} m² · {c.usage || 'onbekend gebruik'}
            </button>
          ))}
        </div>
      ) : null}
      {a ? (
        <div className="lookup-result">
          <div>
            <strong>{formatAddress(a)}</strong>
          </div>
          <div className="muted small">
            {a.usage || 'gebruiksdoel onbekend'} · {value.livingAreaM2 ?? '?'} m² · bouwjaar {value.buildYear ?? '?'}
            {a.unitsInBuilding ? ` · pand met ${a.unitsInBuilding} ${a.unitsInBuilding === 1 ? 'adres' : 'adressen'}` : ''} · {a.status}
          </div>
          <div className="muted small">
            Bron: BAG (Kadaster), opgehaald {a.retrievedOn}. Nog zelf overnemen:{' '}
            <a href="https://www.wozwaardeloket.nl/" target="_blank" rel="noreferrer">
              WOZ-waarde (WOZ-waardeloket)
            </a>{' '}
            en{' '}
            <a href="https://www.ep-online.nl/Energylabel/Search" target="_blank" rel="noreferrer">
              energielabel (EP-Online)
            </a>
            .
          </div>
          {value.location ? <NeighbourhoodPanel location={value.location} livingAreaM2={value.livingAreaM2} /> : null}
          {failed.length ? <p className="lookup-error small">Niet bereikbaar: {failed.join(', ')}. De rest is wel ingevuld.</p> : null}
        </div>
      ) : (
        <p className="muted small">Vult woonoppervlakte, bouwjaar en gemeente automatisch in uit de Basisregistratie Adressen en Gebouwen, en haalt buurtcijfers (CBS) en het kadastrale perceel op.</p>
      )}
    </fieldset>
  );
}
