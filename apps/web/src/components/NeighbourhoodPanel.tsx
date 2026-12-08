import type { LocationData, SourceMeta } from '../lib/core.ts';
import { euro, pct } from '../lib/format.ts';

const KIND_LABEL: Record<SourceMeta['kind'], string> = {
  geregistreerd: 'registratie',
  statistiek: 'statistiek',
  woz: 'WOZ',
  gerealiseerd: 'gerealiseerde verkopen',
  vraagprijs: 'vraagprijs',
  schatting: 'schatting',
  'eigen invoer': 'eigen invoer',
};

const pctOrDash = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${x}%`);

/** Buurt-, gemeente- en perceelgegevens bij het adres, met bron per regel. Geen waardering: alleen wat de bronnen zeggen. */
export function NeighbourhoodPanel({ location, livingAreaM2 }: { location: LocationData; livingAreaM2?: number }) {
  const { buurt, buurtStats: b, municipalityStats: g, parcel, sources } = location;
  const src = (id: string) => sources.find((s) => s.id === id);
  const tag = (id: string) => {
    const s = src(id);
    return s ? <span className="src-tag" title={`${s.name}${s.note ? ' – ' + s.note : ''}`}>{KIND_LABEL[s.kind]}{s.period ? ` ${s.period}` : ''}</span> : null;
  };
  const prices = g?.avgSalePrice ?? [];
  const last = prices[prices.length - 1];
  const prev = prices[prices.length - 2];
  const change = last && prev ? last.value / prev.value - 1 : null;

  const ix = location.priceIndex?.points ?? [];
  const ixLast = ix[ix.length - 1];
  const ixYearAgo = ixLast ? ix.find((x) => x.period === `${Number(ixLast.period.slice(0, 4)) - 1}${ixLast.period.slice(4)}`) : undefined;
  const trend = ixLast && ixYearAgo ? `${ixLast.value / ixYearAgo.value - 1 >= 0 ? '+' : ''}${pct(ixLast.value / ixYearAgo.value - 1)} in een jaar (t/m ${ixLast.period.replace('KW0', ' kw. ')})` : null;

  if (!buurt && !parcel) return <p className="muted small">Geen buurtgegevens gevonden voor deze locatie.</p>;

  return (
    <div className="nbh">
      {buurt ? (
        <>
          <div className="nbh-title">
            Buurt <strong>{buurt.name}</strong> <span className="muted small">({buurt.code}, gemeente {buurt.municipalityName})</span>
          </div>
          {trend ? (
            <div className="muted small">
              Prijsontwikkeling {location.priceIndex!.regionName}: {trend} {tag('pbk')} · gebruikt om oudere verkoopprijzen van vergelijkbare woningen naar nu te brengen
            </div>
          ) : null}
          <details className="nbh-details">
            <summary>Achtergrond: buurtgemiddelden (niet gebruikt in de waardering)</summary>
          <table className="nbh-table">
            <tbody>
              <tr>
                <th>Gem. WOZ-waarde woningen in de buurt</th>
                <td>{euro(b?.avgWoz)}</td>
                <td>{tag('kwb')}</td>
              </tr>
              <tr>
                <th>Woningen in de buurt</th>
                <td>
                  {b?.housingStock ?? '–'} · {pctOrDash(b?.pctOwnerOccupied)} koop · {pctOrDash(b?.pctSingleFamily)} eengezins / {pctOrDash(b?.pctMultiFamily)} meergezins
                </td>
                <td>{tag('kwb')}</td>
              </tr>
              <tr>
                <th>Gem. WOZ-waarde woningen in de gemeente</th>
                <td>{euro(g?.avgWoz)}</td>
                <td>{tag('kwb-gemeente')}</td>
              </tr>
              <tr>
                <th>Gem. verkoopprijs bestaande koopwoningen, gemeente</th>
                <td>
                  {last ? `${euro(last.value)} (${last.year})` : '–'}
                  {change !== null ? <span className="muted small"> · {change >= 0 ? '+' : ''}{pct(change)} t.o.v. {prev!.year}</span> : null}
                </td>
                <td>{tag('prijzen')}</td>
              </tr>
            </tbody>
          </table>
            <p className="muted small nbh-note">
              Gemiddelden over alle woningen in de buurt of gemeente: koop en huur, alle typen, groottes en staten. Ze zijn niet vergelijkbaar met deze woning en tellen daarom
              niet mee. De waarde komt uit vergelijkbare woningen hieronder.
            </p>
          </details>
        </>
      ) : null}
      {parcel ? (
        <div className="muted small">
          Kadastraal perceel {parcel.designation} · {parcel.sizeM2 ?? '?'} m² {parcel.sizeType ? `(${parcel.sizeType.toLowerCase()})` : ''} {tag('brk')}
          {livingAreaM2 && parcel.sizeM2 && parcel.sizeM2 < livingAreaM2 ? ' · perceel kleiner dan woonoppervlak: waarschijnlijk een appartement of deel van een groter gebouw' : ''}
        </div>
      ) : null}
    </div>
  );
}
