import { useMemo, useState } from 'react';
import { analyze, assess, library, parameterRecords, localRuleSets, type AnalysisResult, type Assessment } from '../lib/core.ts';
import type { Profile, SavedProject } from '../lib/store.ts';
import type { NewProjectKind } from '../lib/templates.ts';
import { euro, pct, ratio } from '../lib/format.ts';
import { CheckField, NumField, Section, SelectField, TextField } from './Fields.tsx';

interface Row {
  p: SavedProject;
  r: AnalysisResult | null;
  a: Assessment | null;
  error?: string;
  fits: boolean;
  reasons: string[];
}

function evaluate(projects: SavedProject[], profile: Profile, includeProposals: boolean): Row[] {
  return projects.map((p) => {
    try {
      const a = assess(p.input, library, { equityAvailable: profile.equityAvailable, minMonthlyCashflow: profile.minMonthlyCashflow, targetIrr: profile.targetIrr }, undefined, { includeProposals });
      const r = a.result;
      if (!r) return { p, r: null, a, fits: false, reasons: [`ontbreekt: ${a.missing.join(', ')}`] };
      const m = r.metrics;
      const reasons: string[] = [];
      if (m.requiredEquityInclBuffer > profile.equityAvailable) reasons.push(`eigen vermogen ${euro(m.requiredEquityInclBuffer)} boven ${euro(profile.equityAvailable)}`);
      if (profile.maxInvestment !== null && m.totalInvestment > profile.maxInvestment) reasons.push(`investering boven ${euro(profile.maxInvestment)}`);
      if (p.input.strategy === 'buy_hold' && profile.minMonthlyCashflow !== null && m.monthlyCashflowYear1AfterTax < profile.minMonthlyCashflow) reasons.push(`cashflow ${euro(m.monthlyCashflowYear1AfterTax)} per maand`);
      if (profile.targetIrr !== null && (m.irr ?? -1) < profile.targetIrr) reasons.push(`IRR ${pct(m.irr)} onder doel ${pct(profile.targetIrr)}`);
      const block = r.warnings.find((w) => w.severity === 'blokkerend');
      if (block) reasons.unshift(block.code === 'opkoopbescherming' ? 'opkoopbescherming' : block.code === 'huur_boven_maximum' ? 'huur boven WWS-maximum' : 'blokkerende regel');
      return { p, r, a, fits: a.verdict.level === 'interessant', reasons };
    } catch (e) {
      return { p, r: null, a: null, error: (e as Error).message, fits: false, reasons: ['berekening mislukt'] };
    }
  });
}

export function Dashboard({ projects, profile, includeProposals, open, create }: { projects: SavedProject[]; profile: Profile; includeProposals: boolean; open: (id: string) => void; create: (kind: NewProjectKind) => void }) {
  const rows = useMemo(() => evaluate(projects, profile, includeProposals), [projects, profile, includeProposals]);
  const rank = { interessant: 0, voorwaardelijk: 1, niet_doen: 2, onvolledig: 3 } as const;
  rows.sort((x, y) => (x.a ? rank[x.a.verdict.level] : 3) - (y.a ? rank[y.a.verdict.level] : 3) || (y.r?.metrics.irr ?? -9) - (x.r?.metrics.irr ?? -9));
  const fitting = rows.filter((r) => r.fits).length;
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="muted">
            {projects.length === 0
              ? 'Nog geen projecten. Begin met een nieuw project.'
              : `${fitting} van ${projects.length} projecten zijn interessant om verder te onderzoeken, getoetst aan je profiel (eigen vermogen ${euro(profile.equityAvailable)}, doel-IRR ${pct(profile.targetIrr)}).`}
          </p>
        </div>
        <div className="row-actions">
          <button onClick={() => create('buy_hold')}>Nieuw verhuurproject</button>
          <button className="secondary" onClick={() => create('buy_renovate_sell')}>
            Nieuw verbouw-en-verkoopproject
          </button>
          <button className="secondary" onClick={() => create('commercial')}>
            Nieuw commercieel project
          </button>
        </div>
      </div>
      {rows.length > 0 ? (
        <table className="table clickable">
          <thead>
            <tr>
              <th>Project</th>
              <th>Oordeel</th>
              <th>Vraagprijs</th>
              <th>Maximaal bod</th>
              <th>Eigen vermogen</th>
              <th>Cashflow p/m</th>
              <th>IRR</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, r, a, error }) => (
              <tr key={p.id} onClick={() => open(p.id)}>
                <td>
                  <strong>{p.input.name}</strong>
                  <div className="small muted">{p.input.strategy === 'buy_hold' ? 'Verhuren' : 'Verbouwen en verkopen'} · {p.input.structure === 'bv' ? 'BV' : 'Prive'}{r?.metrics.perM2 ? ` · ${Math.round(r.input.livingAreaM2!)} m²` : ''}</div>
                  {error ? <div className="small danger">{error}</div> : null}
                </td>
                <td>{a ? <span className={`badge verdict-badge-${a.verdict.level}`}>{a.verdict.title}</span> : '–'}</td>
                <td>{euro(r?.input.purchasePrice)}{r?.metrics.perM2 ? <div className="small muted">{euro(r.metrics.perM2.purchase)}/m²</div> : null}</td>
                <td>{euro(a?.bid.maxPrice)}{a?.bid.perM2 ? <div className="small muted">{euro(a.bid.perM2)}/m²</div> : null}</td>
                <td>{euro(r?.metrics.requiredEquity)}</td>
                <td>{p.input.strategy === 'buy_hold' ? euro(r?.metrics.monthlyCashflowYear1AfterTax) : '–'}</td>
                <td>{pct(r?.metrics.irr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}

export function Compare({ projects, includeProposals }: { projects: SavedProject[]; includeProposals: boolean }) {
  const [ids, setIds] = useState<string[]>(projects.slice(0, 3).map((p) => p.id));
  const chosen = ids.map((id) => projects.find((p) => p.id === id)).filter(Boolean) as SavedProject[];
  const results = useMemo(() => chosen.map((p) => analyze(p.input, library, { includeProposals })), [chosen.map((p) => p.id + p.updatedAt).join(), includeProposals]);
  const lines: Array<[string, (r: AnalysisResult) => string]> = [
    ['Koopsom', (r) => euro(r.input.purchasePrice)],
    ['Totale investering', (r) => euro(r.metrics.totalInvestment)],
    ['Eigen vermogen', (r) => euro(r.metrics.requiredEquity)],
    ['Cashflow p/m jaar 1 (na belasting)', (r) => euro(r.metrics.monthlyCashflowYear1AfterTax)],
    ['BAR / NAR', (r) => `${pct(r.metrics.bar)} / ${pct(r.metrics.nar)}`],
    ['DSCR', (r) => ratio(r.metrics.dscr)],
    ['LTV', (r) => pct(r.metrics.ltv)],
    ['IRR', (r) => pct(r.metrics.irr)],
    ['Winst na belasting', (r) => euro(r.metrics.totalProfitAfterTax)],
    ['ROI', (r) => pct(r.metrics.roi)],
    ['Break-even huur', (r) => euro(r.metrics.breakEvenMonthlyRent)],
    ['Break-even verkoopprijs', (r) => euro(r.metrics.breakEvenSalePrice)],
    ['Blokkerende regels', (r) => String(r.warnings.filter((w) => w.severity === 'blokkerend').length)],
  ];
  return (
    <div className="page">
      <h1>Vergelijken</h1>
      <div className="grid">
        {[0, 1, 2].map((i) => (
          <SelectField
            key={i}
            label={`Project ${i + 1}`}
            value={ids[i] ?? ''}
            options={[['', '–'], ...projects.map((p) => [p.id, p.input.name] as [string, string])]}
            onChange={(v) => {
              const next = [...ids];
              next[i] = v;
              setIds(next.filter((x, j) => x || j < i));
            }}
          />
        ))}
      </div>
      {results.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th></th>
              {results.map((r, i) => (
                <th key={i}>{r.input.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(([label, f]) => (
              <tr key={label}>
                <td>{label}</td>
                {results.map((r, i) => (
                  <td key={i}>{f(r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">Kies projecten om te vergelijken.</p>
      )}
    </div>
  );
}

export function ProfilePage({ profile, onSave }: { profile: Profile; onSave: (p: Profile) => void }) {
  const [p, setP] = useState(profile);
  const set = (patch: Partial<Profile>) => setP({ ...p, ...patch });
  return (
    <div className="page">
      <h1>Investeringsprofiel</h1>
      <p className="muted">Het dashboard toetst elk project aan dit profiel.</p>
      <Section title="Vermogen en doelen">
        <TextField label="Naam profiel" value={p.name} onChange={(name) => set({ name })} />
        <NumField label="Beschikbaar eigen vermogen" kind="eur" value={p.equityAvailable} onChange={(v) => set({ equityAvailable: v ?? 0 })} />
        <NumField label="Maximale investering" kind="eur" optional value={p.maxInvestment} onChange={(v) => set({ maxInvestment: v ?? null })} />
        <NumField label="Doel-IRR" kind="pct" optional value={p.targetIrr} onChange={(v) => set({ targetIrr: v ?? null })} />
        <NumField label="Minimale cashflow per maand" kind="eur" optional value={p.minMonthlyCashflow} onChange={(v) => set({ minMonthlyCashflow: v ?? null })} />
        <SelectField
          label="Risicobereidheid"
          value={p.riskTolerance}
          options={[
            ['laag', 'Laag'],
            ['gemiddeld', 'Gemiddeld'],
            ['hoog', 'Hoog'],
          ]}
          onChange={(riskTolerance) => set({ riskTolerance })}
        />
        <TextField label="Voorkeursregio's" value={p.preferredRegions} onChange={(preferredRegions) => set({ preferredRegions })} hint="Komma-gescheiden" />
      </Section>
      <Section title="Fiscale situatie" note="Nieuwe projecten nemen deze instellingen over.">
        <CheckField label="Fiscaal partner" value={p.hasFiscalPartner} onChange={(v) => set({ hasFiscalPartner: v })} />
        <CheckField label="Heeft een BV of holding" value={p.hasBv} onChange={(v) => set({ hasBv: v })} />
        <NumField label="Overig spaargeld in box 3" kind="eur" value={p.box3OtherSavings} onChange={(v) => set({ box3OtherSavings: v ?? 0 })} />
      </Section>
      <button onClick={() => onSave(p)}>Profiel opslaan</button>
    </div>
  );
}

export function ParametersPage() {
  return (
    <div className="page">
      <h1>Parameters en regels</h1>
      <p className="muted">Alle tarieven en grenzen waarmee de app rekent, met status en bron. Wijzigingen lopen via de parameterbibliotheek in de repository.</p>
      <table className="table">
        <thead>
          <tr>
            <th>Parameter</th>
            <th>Waarde</th>
            <th>Geldig</th>
            <th>Status</th>
            <th>Gecontroleerd</th>
            <th>Bron</th>
          </tr>
        </thead>
        <tbody>
          {parameterRecords.map((p) => (
            <tr key={p.key + p.valid_from}>
              <td>
                <div>{p.label}</div>
                <div className="small muted mono">{p.key}</div>
              </td>
              <td className="mono">{p.unit === 'fractie' && typeof p.value === 'number' ? pct(p.value) : p.unit === 'EUR' || p.unit === 'EUR/maand' ? euro(Number(p.value)) : String(p.value).slice(0, 40)}</td>
              <td>
                {p.valid_from}
                {p.valid_to ? ` t/m ${p.valid_to}` : ''}
              </td>
              <td>
                <span className={`badge status-${p.status}`}>{p.status}</span>
              </td>
              <td>{p.checked_on}</td>
              <td>
                <a href={p.source_url} target="_blank" rel="noreferrer">
                  {p.source_title.slice(0, 40)}
                </a>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Lokale regels</h2>
      {localRuleSets.map((s) => (
        <div key={s.cbs_code}>
          <h3>{s.gemeente}</h3>
          <ul>
            {s.rules.map((r) => (
              <li key={r.key}>
                <strong>{r.key.replace(/_/g, ' ')}</strong>: {String(r.summary ?? '')}{' '}
                <a href={r.source_url} target="_blank" rel="noreferrer">
                  bron
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
