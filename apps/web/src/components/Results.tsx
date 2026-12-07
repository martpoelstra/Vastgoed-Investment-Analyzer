import { useMemo, useState } from 'react';
import { analyze, library, maxPurchasePrice, runScenarios, sensitivity, type AnalysisResult, type ProjectInput, type PriceConstraints } from '../lib/core.ts';
import { euro, euroCent, pct, ratio } from '../lib/format.ts';
import { TornadoChart, YearlyCashflowChart } from './Charts.tsx';
import { NumField } from './Fields.tsx';

type Tab = 'overzicht' | 'kasstromen' | 'scenarios' | 'gevoeligheid' | 'maxprijs' | 'rapport';

export function Warnings({ result }: { result: AnalysisResult }) {
  const order = { blokkerend: 0, waarschuwing: 1, info: 2 } as const;
  const ws = [...result.warnings].sort((a, b) => order[a.severity] - order[b.severity]);
  if (ws.length === 0) return null;
  return (
    <ul className="warnings">
      {ws.map((w) => (
        <li key={w.code} className={`warn warn-${w.severity}`}>
          <strong>{w.severity === 'blokkerend' ? 'Blokkerend' : w.severity === 'waarschuwing' ? 'Let op' : 'Info'}:</strong> {w.message}
        </li>
      ))}
    </ul>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub ? <div className="kpi-sub">{sub}</div> : null}
    </div>
  );
}

function downloadCsv(result: AnalysisResult) {
  const head = ['maand', 'datum', 'huur', 'leegstand', 'kosten', 'rente', 'aflossing', 'restschuld', 'investering', 'aankoop', 'lening', 'belasting', 'verkoop', 'kasstroom_eigen_vermogen'];
  const rows = result.months.map((m) =>
    [m.month, m.date, m.rent, m.vacancy, m.operatingCosts, m.interest, m.principalRepaid, m.loanBalance, m.investments, m.acquisition, m.loanDrawdown, m.tax, m.sale, m.equityCashflow]
      .map((v) => (typeof v === 'number' ? v.toFixed(2).replace('.', ',') : v))
      .join(';'),
  );
  const blob = new Blob(['﻿' + [head.join(';'), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${result.input.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'project'} kasstromen.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function Results({ input, includeProposals }: { input: ProjectInput; includeProposals: boolean }) {
  const [tab, setTab] = useState<Tab>('overzicht');
  const [constraints, setConstraints] = useState<PriceConstraints>({ maxEquity: 80000, minMonthlyCashflow: 0, minDscr: 1.2 });
  const opts = { includeProposals };
  const result = useMemo(() => {
    try {
      return { ok: analyze(input, library, opts) } as const;
    } catch (e) {
      return { error: (e as Error).message } as const;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, includeProposals]);

  const scenarios = useMemo(() => (tab === 'scenarios' && 'ok' in result ? runScenarios(input, library, undefined, { ...opts, skipBreakEven: true }) : null), [tab, input, includeProposals, result]);
  const sens = useMemo(() => (tab === 'gevoeligheid' && 'ok' in result ? sensitivity(input, library, opts) : null), [tab, input, includeProposals, result]);
  const maxp = useMemo(() => (tab === 'maxprijs' && 'ok' in result ? maxPurchasePrice(input, library, constraints, opts) : null), [tab, input, includeProposals, constraints, result]);

  if ('error' in result) return <div className="warn warn-blokkerend">Berekening niet mogelijk: {result.error}</div>;
  const r = result.ok;
  const m = r.metrics;
  const bh = input.strategy === 'buy_hold';
  const opYears = r.years.map((y) => {
    const rows = r.months.filter((x) => x.date.startsWith(String(y.year)) && x.month >= 1);
    return { year: y.year, value: rows.reduce((s, x) => s + x.rent - x.vacancy - x.operatingCosts - x.interest - x.principalRepaid - x.tax, 0) };
  });

  return (
    <div className="results">
      <div className="tabs no-print">
        {(
          [
            ['overzicht', 'Overzicht'],
            ['kasstromen', 'Kasstromen'],
            ['scenarios', "Scenario's"],
            ['gevoeligheid', 'Gevoeligheid'],
            ['maxprijs', 'Max. aankoopprijs'],
            ['rapport', 'Rekenrapport'],
          ] as Array<[Tab, string]>
        ).map(([k, l]) => (
          <button key={k} className={tab === k ? 'tab active' : 'tab'} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'overzicht' ? (
        <>
          <Warnings result={r} />
          <div className="kpis">
            <Kpi label="Benodigd eigen vermogen" value={euro(m.requiredEquity)} sub={`incl. buffer ${euro(m.requiredEquityInclBuffer)}`} />
            <Kpi label="Totale investering" value={euro(m.totalInvestment)} sub={`waarvan overdrachtsbelasting ${euro(m.transferTax)}`} />
            {bh ? <Kpi label="Cashflow per maand, jaar 1" value={euro(m.monthlyCashflowYear1AfterTax)} sub={`voor belasting ${euro(m.monthlyCashflowYear1BeforeTax)}`} /> : null}
            <Kpi label="IRR eigen vermogen (na belasting)" value={pct(m.irr)} />
            <Kpi label="Winst na belasting" value={euro(m.totalProfitAfterTax)} sub={`ROI ${pct(m.roi)}`} />
            <Kpi label="NPV" value={euro(m.npv)} sub={`bij ${pct(input.discountRate ?? null)}`} />
            {bh ? <Kpi label="BAR / NAR" value={`${pct(m.bar)} / ${pct(m.nar)}`} /> : null}
            {bh ? <Kpi label="DSCR jaar 1" value={ratio(m.dscr)} /> : null}
            <Kpi label="LTV" value={pct(m.ltv)} />
            {bh ? <Kpi label="Break-even huur" value={euro(m.breakEvenMonthlyRent)} sub="cashflow 0 voor belasting" /> : null}
            <Kpi label="Verkoopprijs" value={euro(m.salePrice)} sub={`break-even ${euro(m.breakEvenSalePrice)}`} />
            <Kpi label="Belasting totaal" value={euro(m.totalTax)} />
          </div>
          <h3>Kasstroom uit exploitatie per jaar</h3>
          <p className="muted">Na rente, aflossing en belasting; zonder aankoop en verkoop.</p>
          <YearlyCashflowChart data={opYears} />
        </>
      ) : null}

      {tab === 'kasstromen' ? (
        <>
          <div className="row-actions no-print">
            <button className="secondary" onClick={() => downloadCsv(r)}>
              Download maandkasstromen (CSV)
            </button>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>Jaar</th>
                <th>Huur netto</th>
                <th>Kosten</th>
                <th>Rente</th>
                <th>Aflossing</th>
                <th>Belasting</th>
                <th>Kasstroom eigen vermogen</th>
              </tr>
            </thead>
            <tbody>
              {r.years.map((y) => (
                <tr key={y.year}>
                  <td>{y.year}</td>
                  <td>{euro(y.rent)}</td>
                  <td>{euro(y.operatingCosts)}</td>
                  <td>{euro(y.interest)}</td>
                  <td>{euro(y.principalRepaid)}</td>
                  <td>{euro(y.tax)}</td>
                  <td>{euro(y.equityCashflow)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Het eerste jaar bevat de aankoop, het laatste jaar de verkoop en aflossing van de lening.</p>
        </>
      ) : null}

      {tab === 'scenarios' && scenarios ? (
        <table className="table">
          <thead>
            <tr>
              <th>Kengetal</th>
              <th>Conservatief</th>
              <th>Realistisch</th>
              <th>Optimistisch</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['Eigen vermogen', (x: AnalysisResult) => euro(x.metrics.requiredEquity)],
                ['Cashflow per maand jaar 1', (x: AnalysisResult) => euro(x.metrics.monthlyCashflowYear1AfterTax)],
                ['IRR', (x: AnalysisResult) => pct(x.metrics.irr)],
                ['Winst na belasting', (x: AnalysisResult) => euro(x.metrics.totalProfitAfterTax)],
                ['Verkoopprijs', (x: AnalysisResult) => euro(x.metrics.salePrice)],
                ['DSCR jaar 1', (x: AnalysisResult) => ratio(x.metrics.dscr)],
              ] as Array<[string, (x: AnalysisResult) => string]>
            ).map(([label, f]) => (
              <tr key={label}>
                <td>{label}</td>
                <td>{f(scenarios.conservatief)}</td>
                <td>{f(scenarios.realistisch)}</td>
                <td>{f(scenarios.optimistisch)}</td>
              </tr>
            ))}
          </tbody>
          <caption className="muted">
            Conservatief: huur -5%, leegstand 5%, rente +1 pp, verbouwing +20%, geen waardegroei, verkoop -5%. Optimistisch: huur +3%, leegstand 1%, rente -0,5 pp, verbouwing -5%, verkoop +5%.
          </caption>
        </table>
      ) : null}

      {tab === 'gevoeligheid' && sens ? (
        <>
          <TornadoChart base={m.irr} rows={sens.map((s) => ({ variable: s.variable, step: s.step, low: s.irrLow, high: s.irrHigh }))} />
          <table className="table">
            <thead>
              <tr>
                <th>Variabele</th>
                <th>Stap</th>
                <th>IRR ongunstig</th>
                <th>IRR gunstig</th>
                <th>Cashflow p/m ongunstig</th>
                <th>Cashflow p/m gunstig</th>
              </tr>
            </thead>
            <tbody>
              {sens.map((s) => (
                <tr key={s.variable}>
                  <td>{s.variable}</td>
                  <td>{s.step}</td>
                  <td>{pct(s.irrLow)}</td>
                  <td>{pct(s.irrHigh)}</td>
                  <td>{euro(s.cashflowLow)}</td>
                  <td>{euro(s.cashflowHigh)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      {tab === 'maxprijs' ? (
        <>
          <p className="muted">Hoogste koopsom die aan al je eisen voldoet. Leningen op basis van LTV schalen mee met de koopsom; de verkoopprijs blijft gelijk aan het basisproject.</p>
          <div className="grid">
            <NumField label="Maximaal eigen vermogen" kind="eur" optional value={constraints.maxEquity} onChange={(v) => setConstraints({ ...constraints, maxEquity: v })} />
            <NumField label="Minimale cashflow per maand" kind="eur" optional value={constraints.minMonthlyCashflow} onChange={(v) => setConstraints({ ...constraints, minMonthlyCashflow: v })} />
            <NumField label="Minimale DSCR" optional value={constraints.minDscr} onChange={(v) => setConstraints({ ...constraints, minDscr: v })} />
            <NumField label="Doel-IRR" kind="pct" optional value={constraints.targetIrr} onChange={(v) => setConstraints({ ...constraints, targetIrr: v })} />
          </div>
          {maxp ? (
            <div className="maxprice">
              <div className="kpi-value">{maxp.maxPrice === null ? 'Niet haalbaar' : euro(maxp.maxPrice)}</div>
              <p>
                {maxp.maxPrice === null
                  ? `Eis "${label(maxp.binding)}" is bij geen enkele koopsom haalbaar.`
                  : `Bindende eis: ${label(maxp.binding)}. Vraagprijs ${euro(input.purchasePrice)}; ${maxp.maxPrice >= input.purchasePrice ? 'de vraagprijs past binnen je eisen.' : `bied hooguit ${euro(maxp.maxPrice)}.`}`}
              </p>
              <ul className="muted">
                {Object.entries(maxp.perConstraint).map(([k, v]) => (
                  <li key={k}>
                    {label(k)}: {v === null ? 'niet haalbaar' : euro(v)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : null}

      {tab === 'rapport' ? (
        <>
          <div className="row-actions no-print">
            <button className="secondary" onClick={() => window.print()}>
              Afdrukken of opslaan als PDF
            </button>
          </div>
          <p className="muted">
            Rekenkern versie {r.engineVersion}. {includeProposals ? 'Wetsvoorstellen zijn meegenomen.' : 'Alleen geldende en aangekondigde regels.'} Dit is een rekenhulpmiddel, geen fiscaal of juridisch advies.
          </p>
          <h3>Gebruikte parameters</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Parameter</th>
                <th>Waarde</th>
                <th>Status</th>
                <th>Geldig vanaf</th>
                <th>Gecontroleerd</th>
                <th>Bron</th>
              </tr>
            </thead>
            <tbody>
              {r.usedParameters.map((u) => (
                <tr key={u.key + u.validFrom}>
                  <td>{u.key}</td>
                  <td className="mono">{typeof u.value === 'object' ? 'regel' : String(u.value)}</td>
                  <td>{u.status}</td>
                  <td>{u.validFrom}</td>
                  <td>{u.checkedOn}</td>
                  <td>
                    <a href={u.sourceUrl} target="_blank" rel="noreferrer">
                      bron
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3>Belasting per jaar</h3>
          <table className="table">
            <thead>
              <tr>
                <th>Jaar</th>
                <th>Onderdelen</th>
                <th>Belasting</th>
              </tr>
            </thead>
            <tbody>
              {r.years
                .filter((y) => Object.keys(y.taxDetail).length > 0)
                .map((y) => (
                  <tr key={y.year}>
                    <td>{y.year}</td>
                    <td className="small">
                      {Object.entries(y.taxDetail)
                        .map(([k, v]) => `${k}: ${k.includes('ratio') ? pct(v) : euroCent(v)}`)
                        .join(' · ')}
                    </td>
                    <td>{euro(y.tax)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
          <Warnings result={r} />
        </>
      ) : null}
    </div>
  );
}

function label(k: string | null): string {
  return (
    { doelrendement: 'doelrendement (IRR)', eigen_vermogen: 'maximaal eigen vermogen', maandcashflow: 'minimale maandcashflow', dscr: 'minimale DSCR' } as Record<string, string>
  )[k ?? ''] ?? String(k);
}
