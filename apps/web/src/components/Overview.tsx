import { useMemo, useState } from 'react';
import { cashflowTable, costOverview, type AnalysisResult, type CashflowRow, type CostLine } from '../lib/core.ts';
import { downloadWorkbook } from '../lib/exportXlsx.ts';
import { euro as euroRaw, pct } from '../lib/format.ts';

// Geen "€ -0": kleine bedragen tonen als 0.
const euro = (x: number | null | undefined) => euroRaw(x === null || x === undefined ? x : Math.abs(x) < 0.5 ? 0 : x);

type Tab = 'kosten' | 'jaar' | 'maand';

/** Kostenoverzicht met BAR/NAR en cashflowtabellen, in de vorm van een spreadsheet. */
export function Overview({ r }: { r: AnalysisResult }) {
  const [tab, setTab] = useState<Tab>('kosten');
  const o = useMemo(() => costOverview(r), [r]);
  const yearly = useMemo(() => cashflowTable(r, 'year'), [r]);
  const monthly = useMemo(() => (tab === 'maand' ? cashflowTable(r, 'month') : []), [r, tab]);
  const koopsom = r.input.purchasePrice;

  return (
    <section className="overview">
      <div className="overview-head">
        <h2>Kostenoverzicht en cashflow</h2>
        <div className="tabs no-print">
          {([['kosten', 'Kosten en BAR/NAR'], ['jaar', 'Cashflow per jaar'], ['maand', 'Cashflow per maand']] as Array<[Tab, string]>).map(([k, l]) => (
            <button key={k} className={tab === k ? 'tab active' : 'tab'} onClick={() => setTab(k)}>{l}</button>
          ))}
          <button className="secondary" onClick={() => downloadWorkbook(r)}>Download als Excel</button>
        </div>
      </div>

      {tab === 'kosten' ? (
        <>
          <p className="muted small">Btw: {o.vatReason}</p>
          <div className="sheet-wrap">
            <table className="sheet">
              <thead>
                <tr><th>Post</th><th>Excl. btw</th><th>Btw</th><th>Incl. btw</th><th>Btw terug</th><th>Kosten voor jou</th><th>Per m²</th><th>% koopsom</th></tr>
              </thead>
              <tbody>
                {o.sections.filter((s) => s.id !== 'exploitatie' && s.id !== 'verkoop').map((s) => (
                  <SectionRows key={s.id} title={s.title} lines={s.lines} total={s.total} area={o.area} koopsom={koopsom} />
                ))}
                <tr className="sheet-section"><td colSpan={8}>Totalen</td></tr>
                <TotalRow label="Aankoop + verbouwing" value={o.investmentAllIn} area={o.area} />
                <TotalRow label="Totale investering (incl. financieringskosten)" value={o.totalInvestment} area={o.area} strong />
                {o.vatPrefinanced > 0 ? <TotalRow label="Btw die je voorschiet en terugkrijgt" value={o.vatPrefinanced} area={null} /> : null}
                {r.metrics.vatNonDeductible > 0 ? <TotalRow label="Btw in je kosten die je niet terugkrijgt" value={r.metrics.vatNonDeductible} area={null} /> : null}

                {o.exploitation ? (
                  <>
                    <tr className="sheet-section"><td colSpan={8}>Exploitatie per jaar (jaar 1)</td></tr>
                    <tr><td>Brutohuur per jaar</td><td colSpan={4} /><td className="num">{euro(o.exploitation.grossRent)}</td><td className="num">{o.area ? euro(o.exploitation.grossRent / o.area) : ''}</td><td /></tr>
                    <tr><td>Leegstand en huurderving ({pct(r.input.rent?.vacancyRate ?? 0)})</td><td colSpan={4} /><td className="num">{euro(-o.exploitation.vacancy)}</td><td /><td /></tr>
                    {o.sections.find((s) => s.id === 'exploitatie')!.lines.map((l, i) => <LineRow key={i} l={l} area={o.area} koopsom={koopsom} negative />)}
                    <TotalRow label="Netto huuropbrengst (NOI)" value={o.exploitation.noi} area={o.area} strong />
                  </>
                ) : null}

                {o.returns.length ? (
                  <>
                    <tr className="sheet-section"><td colSpan={8}>Rendement</td></tr>
                    {o.returns.map((x) => (
                      <tr key={x.id} className={x.id === 'bar' || x.id.startsWith('nar') ? 'strong' : ''}>
                        <td>{x.label}</td>
                        <td colSpan={4} className="muted small">{x.formula}</td>
                        <td className="num">{pct(x.value)}</td>
                        <td colSpan={2} className="muted small num">{euro(x.numerator)} / {euro(x.denominator)}</td>
                      </tr>
                    ))}
                  </>
                ) : null}

                {o.sections.filter((s) => s.id === 'verkoop').map((s) => (
                  <SectionRows key={s.id} title={s.title} lines={s.lines} total={s.total} area={o.area} koopsom={koopsom} sale />
                ))}
              </tbody>
            </table>
          </div>
          {o.vatRevisionRisk.length ? (
            <div className="sheet-wrap revision">
              <h3>Btw-herziening: wat je terugbetaalt als het pand vanaf een jaar zonder btw wordt gebruikt</h3>
              <table className="sheet">
                <thead><tr><th>Vanaf jaar</th>{o.vatRevisionRisk.map((x) => <th key={x.year} className="num">{x.year}</th>)}</tr></thead>
                <tbody><tr><td>Terug te betalen (totaal)</td>{o.vatRevisionRisk.map((x) => <td key={x.year} className="num">{euro(x.repay)}</td>)}</tr></tbody>
              </table>
              <p className="muted small">Bijvoorbeeld als een nieuwe huurder geen recht op btw-aftrek heeft (zorg, onderwijs, financiële dienstverlening) of bij verkoop zonder btw. Pand: 10 jaar; verbouwingen vanaf € 30.000: 5 jaar. Indicatief: de Belastingdienst herziet per boekjaar.</p>
            </div>
          ) : null}
          {r.input.strategy === 'buy_hold' ? (
            <p className="muted small">
              BAR en NAR gaan uit van de contracthuur in het eerste jaar. NAR op aankoop is de gangbare maatstaf; NAR op totale investering telt ook de verbouwing mee en is bij een
              verbouwing dus lager. Financieringskosten tellen in geen van beide mee.
            </p>
          ) : null}
        </>
      ) : (
        <CashflowTableView rows={tab === 'jaar' ? yearly : monthly} />
      )}
    </section>
  );
}

function LineRow({ l, area, koopsom, negative, sale }: { l: CostLine; area: number | null; koopsom: number; negative?: boolean; sale?: boolean }) {
  const sign = negative ? -1 : 1;
  return (
    <tr>
      <td>{l.label}{l.note ? <span className="muted small"> · {l.note}</span> : null}</td>
      <td className="num">{euro(l.net)}</td>
      <td className="num">{l.vatRate !== null ? <>{euro(l.vat)} <span className="muted small">({pct(l.vatRate).replace(',0', '')})</span></> : '–'}</td>
      <td className="num">{euro(l.gross)}</td>
      <td>{l.vatRate !== null ? (sale ? 'afdragen' : l.vatDeductible ? 'ja' : 'nee') : ''}</td>
      <td className="num">{euro(sign * l.cost)}</td>
      <td className="num">{area ? euro((sign * l.cost) / area) : ''}</td>
      <td className="num">{koopsom > 0 && !negative ? pct(l.cost / koopsom) : ''}</td>
    </tr>
  );
}

function SectionRows({ title, lines, total, area, koopsom, sale }: { title: string; lines: CostLine[]; total: { net: number; vat: number; gross: number; cost: number }; area: number | null; koopsom: number; sale?: boolean }) {
  return (
    <>
      <tr className="sheet-section"><td colSpan={8}>{title}</td></tr>
      {lines.length ? lines.map((l, i) => <LineRow key={i} l={l} area={area} koopsom={koopsom} sale={sale} />) : <tr><td colSpan={8} className="muted small">Geen posten</td></tr>}
      <tr className="sheet-total">
        <td>{sale ? 'Netto verkoopopbrengst (voor aflossing lening)' : `Subtotaal ${title.toLowerCase()}`}</td>
        <td className="num">{euro(total.net)}</td>
        <td className="num">{euro(total.vat)}</td>
        <td className="num">{euro(total.gross)}</td>
        <td />
        <td className="num">{euro(total.cost)}</td>
        <td className="num">{area ? euro(total.cost / area) : ''}</td>
        <td className="num">{koopsom > 0 && !sale ? pct(total.cost / koopsom) : ''}</td>
      </tr>
    </>
  );
}

function TotalRow({ label, value, area, strong }: { label: string; value: number; area: number | null; strong?: boolean }) {
  return (
    <tr className={strong ? 'sheet-total' : ''}>
      <td>{label}</td><td colSpan={4} /><td className="num">{euro(value)}</td><td className="num">{area ? euro(value / area) : ''}</td><td />
    </tr>
  );
}

const CF_COLS: Array<[keyof CashflowRow, string, 1 | -1]> = [
  ['rent', 'Huur', 1], ['vacancy', 'Leegstand', -1], ['operatingCosts', 'Exploitatie', -1], ['interest', 'Rente', -1], ['principalRepaid', 'Aflossing', -1],
  ['acquisition', 'Aankoop', -1], ['investments', 'Verbouwing', -1], ['loanDrawdown', 'Lening', 1], ['vatRefund', 'Btw terug', 1],
  ['sale', 'Verkoop netto', 1], ['vatOnSale', 'Btw verkoop', -1], ['vatRevision', 'Btw herziening', -1], ['tax', 'Belasting', -1],
];

function CashflowTableView({ rows }: { rows: CashflowRow[] }) {
  // Lege kolommen weglaten maakt de tabel leesbaar.
  const cols = CF_COLS.filter(([k]) => rows.some((r) => Math.abs(r[k] as number) > 0.5));
  const sum = (k: keyof CashflowRow) => rows.reduce((s, r) => s + (r[k] as number), 0);
  return (
    <div className="sheet-wrap">
      <table className="sheet cf">
        <thead>
          <tr><th>Periode</th>{cols.map(([, l]) => <th key={l}>{l}</th>)}<th>Cashflow</th><th>Cumulatief</th><th>Eigen geld erin</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.period}>
              <td>{r.label}</td>
              {cols.map(([k, , s]) => <td key={k} className="num">{euro(s * (r[k] as number))}</td>)}
              <td className={`num strong ${r.cashflow < 0 ? 'neg' : ''}`}>{euro(r.cashflow)}</td>
              <td className={`num ${r.cumulative < 0 ? 'neg' : ''}`}>{euro(r.cumulative)}</td>
              <td className="num">{euro(r.equityInvested)}</td>
            </tr>
          ))}
          <tr className="sheet-total">
            <td>Totaal</td>
            {cols.map(([k, , s]) => <td key={k} className="num">{euro(s * sum(k))}</td>)}
            <td className="num">{euro(sum('cashflow'))}</td>
            <td /><td className="num">{euro(Math.max(...rows.map((r) => r.equityInvested)))}</td>
          </tr>
        </tbody>
      </table>
      <p className="muted small">Uitgaven negatief, inkomsten positief. "Verkoop netto" is de verkoopopbrengst na verkoopkosten en aflossing van de lening. Totaal "eigen geld erin" is het hoogste bedrag dat tegelijk in het project zat.</p>
    </div>
  );
}
