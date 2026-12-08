import type { Assessment, Check } from '../lib/core.ts';
import { euro, pct } from '../lib/format.ts';

const STATUS_LABEL: Record<Check['status'], string> = { goed: 'Goed', let_op: 'Let op', slecht: 'Slecht', onbekend: 'Onbekend', info: 'Info' };
const STATUS_ICON: Record<Check['status'], string> = { goed: '✓', let_op: '!', slecht: '✕', onbekend: '?', info: 'i' };

function CheckRow({ c }: { c: Check }) {
  return (
    <li className={`check check-${c.status}`}>
      <span className="check-icon" aria-hidden="true">{STATUS_ICON[c.status]}</span>
      <div className="check-body">
        <div className="check-head">
          <span className="check-label">{c.label}</span>
          <span className="check-value">{c.value}</span>
        </div>
        <div className="check-text">
          <span className="sr-only">{STATUS_LABEL[c.status]}: </span>
          {c.explanation}
        </div>
        {c.items ? (
          <ul className="check-items">
            {c.items.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        ) : null}
      </div>
      <span className={`check-status status-${c.status}`}>{STATUS_LABEL[c.status]}</span>
    </li>
  );
}

/** Advieskaart en investeringstoets. */
export function Advice({ a }: { a: Assessment }) {
  if (!a.result) {
    return (
      <div className="advice">
        <div className="verdict verdict-onvolledig">
          <div className="verdict-title">{a.verdict.title}</div>
          <p className="verdict-text">Vul eerst in:</p>
          <ul>{a.missing.map((x) => <li key={x}>{x}</li>)}</ul>
          <p className="muted small">Tip: zoek het adres op in het Kadaster; oppervlakte, bouwjaar en gemeente worden dan ingevuld. De WOZ-waarde neem je over uit het WOZ-waardeloket.</p>
        </div>
      </div>
    );
  }
  const m = a.result.metrics;
  const bh = a.result.input.strategy === 'buy_hold';
  const attention = a.checks.filter((c) => c.status === 'slecht' || c.status === 'let_op' || c.status === 'onbekend');
  const order = { slecht: 0, let_op: 1, onbekend: 2, goed: 3, info: 4 } as const;
  attention.sort((x, y) => order[x.status] - order[y.status]);
  const ok = a.checks.filter((c) => c.status === 'goed');
  const info = a.checks.filter((c) => c.status === 'info');
  return (
    <div className="advice">
      <div className={`verdict verdict-${a.verdict.level}`}>
        <div className="verdict-title">{a.verdict.title}</div>
        <p className="verdict-text">{a.verdict.text}</p>
        <div className="verdict-figures">
          <div>
            <span>Maximaal bod</span>
            <strong>{a.bid.maxPrice === null ? '–' : euro(a.bid.maxPrice)}</strong>
            {a.bid.perM2 ? <em>{euro(a.bid.perM2)} per m²</em> : null}
            {a.bid.withoutRenovation ? (
              <em>zonder verbouwing: {a.bid.withoutRenovation.maxPrice !== null ? euro(a.bid.withoutRenovation.maxPrice) : a.bid.withoutRenovation.unavailable ?? 'niet haalbaar'}</em>
            ) : null}
            {a.bid.financeLimit !== null && a.bid.maxPrice !== null && a.bid.financeLimit < a.bid.maxPrice ? <em>bankeis tot {euro(a.bid.financeLimit)}</em> : null}
            {a.bid.marketLimit !== null && a.bid.maxPrice !== null && a.bid.marketLimit < a.bid.maxPrice ? <em>onder de markt tot {euro(a.bid.marketLimit)}</em> : null}
          </div>
          {a.valuation.aankoop.value ? (
            <div>
              <span>Marktwaarde nu</span>
              <strong>{euro(a.valuation.aankoop.value.verwacht)}</strong>
              <em>{euro(a.valuation.aankoop.value.voorzichtig)} – {euro(a.valuation.aankoop.value.optimistisch)}</em>
              <em>{a.valuation.aankoop.used} vergelijkbare woningen</em>
            </div>
          ) : null}
          {!bh && a.valuation.verkoop.value ? (
            <div>
              <span>Waarde na verbouwing</span>
              <strong>{euro(a.valuation.verkoop.value.verwacht)}</strong>
              <em>{euro(a.valuation.verkoop.value.voorzichtig)} – {euro(a.valuation.verkoop.value.optimistisch)}</em>
              <em>{a.valuation.verkoop.used} vergelijkbare woningen</em>
            </div>
          ) : null}
          <div>
            <span>Eigen vermogen</span>
            <strong>{euro(m.requiredEquity)}</strong>
            <em>incl. buffer {euro(m.requiredEquityInclBuffer)}</em>
          </div>
          {bh ? (
            <div>
              <span>Cashflow per maand</span>
              <strong>{euro(m.monthlyCashflowYear1AfterTax)}</strong>
              <em>na belasting, jaar 1</em>
            </div>
          ) : (
            <div>
              <span>Winst na belasting</span>
              <strong>{euro(m.totalProfitAfterTax)}</strong>
              <em>na {a.result.input.exit.holdingMonths} maanden</em>
            </div>
          )}
          <div>
            <span>Rendement (IRR)</span>
            <strong>{pct(m.irr)}</strong>
            <em>per jaar op eigen geld</em>
          </div>
        </div>
        {m.perM2 ? (
          <div className="verdict-m2">
            Per m²: aankoop {euro(m.perM2.purchase)} · all-in {euro(m.perM2.totalInvestment)} · verkoop {euro(m.perM2.sale)}
            {m.perM2.breakEvenSale ? ` · break-even ${euro(m.perM2.breakEvenSale)}` : ''}
            {m.perM2.rentPerMonth ? ` · huur ${m.perM2.rentPerMonth.toLocaleString('nl-NL', { maximumFractionDigits: 2 })} €/maand` : ''}
          </div>
        ) : null}
      </div>

      {attention.length ? (
        <>
          <h3>Aandachtspunten</h3>
          <ul className="checks">{attention.map((c) => <CheckRow key={c.id} c={c} />)}</ul>
        </>
      ) : null}
      {ok.length ? (
        <>
          <h3>In orde</h3>
          <ul className="checks">{ok.map((c) => <CheckRow key={c.id} c={c} />)}</ul>
        </>
      ) : null}
      {info.length ? (
        <>
          <h3>Goed om te weten</h3>
          <ul className="checks">{info.map((c) => <CheckRow key={c.id} c={c} />)}</ul>
        </>
      ) : null}
      <p className="muted small">De grenzen in de toets zijn vuistregels uit de praktijk van beleggers en ontwikkelaars, geen wettelijke normen. Dit is geen fiscaal of juridisch advies.</p>
    </div>
  );
}
