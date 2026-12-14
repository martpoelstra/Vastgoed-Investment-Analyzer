import { useCallback, useEffect, useMemo, useState } from 'react';
import { assess, library, type ProjectInput } from './lib/core.ts';
import { QuickForm } from './components/QuickForm.tsx';
import { Overview } from './components/Overview.tsx';
import { Advice } from './components/Advice.tsx';
import { LocalStore, SupabaseStore, defaultProfile, type Profile, type SavedProject, type Store } from './lib/store.ts';
import { getSupabase, supabaseConfigured } from './lib/supabase.ts';
import { newProject, type NewProjectKind } from './lib/templates.ts';
import { ProjectEditor } from './components/ProjectEditor.tsx';
import { Results } from './components/Results.tsx';
import { Compare, Dashboard, ParametersPage, ProfilePage } from './components/Pages.tsx';

type Route = { page: 'dashboard' } | { page: 'project'; id: string } | { page: 'vergelijken' } | { page: 'profiel' } | { page: 'parameters' };

function parseHash(): Route {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('project/')) return { page: 'project', id: h.slice(8) };
  if (h === 'vergelijken' || h === 'profiel' || h === 'parameters') return { page: h };
  return { page: 'dashboard' };
}
const go = (path: string) => (location.hash = '/' + path);

export function App() {
  const [route, setRoute] = useState<Route>(parseHash());
  const [email, setEmail] = useState<string | null>(null);
  const [store, setStore] = useState<Store>(() => new LocalStore());
  const [projects, setProjects] = useState<SavedProject[]>([]);
  const [profile, setProfile] = useState<Profile>(defaultProfile);
  const [includeProposals, setIncludeProposals] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const on = () => setRoute(parseHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Inloggen via Supabase (optioneel)
  useEffect(() => {
    if (!supabaseConfigured) return;
    let unsub: (() => void) | undefined;
    getSupabase().then((sb) => {
      if (!sb) return;
      sb.auth.getSession().then(({ data }) => {
        const e = data.session?.user.email ?? null;
        setEmail(e);
        setStore(e ? new SupabaseStore() : new LocalStore());
      });
      const { data } = sb.auth.onAuthStateChange((_ev, session) => {
        const e = session?.user.email ?? null;
        setEmail(e);
        setStore(e ? new SupabaseStore() : new LocalStore());
      });
      unsub = () => data.subscription.unsubscribe();
    });
    return () => unsub?.();
  }, []);

  const reload = useCallback(async () => {
    try {
      setProjects(await store.listProjects());
      setProfile(await store.getProfile());
    } catch (e) {
      setMessage(`Laden mislukt: ${(e as Error).message}`);
    }
  }, [store]);
  useEffect(() => {
    reload();
  }, [reload]);

  async function create(kind: NewProjectKind) {
    const input = newProject(kind);
    input.tax = { ...input.tax, hasFiscalPartner: profile.hasFiscalPartner, box3OtherSavings: profile.box3OtherSavings };
    if (profile.preferredRegions.toLowerCase().includes('groningen')) input.municipalityCode = 'GM0014';
    try {
      const saved = await store.saveProject({ id: '', input, updatedAt: '' });
      await reload();
      go(`project/${saved.id}`);
    } catch (e) {
      setMessage(`Opslaan mislukt: ${(e as Error).message}`);
    }
  }

  async function login() {
    const sb = await getSupabase();
    if (!sb) return;
    const address = window.prompt('E-mailadres voor de inloglink:');
    if (!address) return;
    const { error } = await sb.auth.signInWithOtp({ email: address, options: { emailRedirectTo: location.origin } });
    setMessage(error ? `Inloggen mislukt: ${error.message}` : `Inloglink verstuurd naar ${address}.`);
  }
  async function logout() {
    const sb = await getSupabase();
    await sb?.auth.signOut();
  }

  return (
    <div className="app">
      <nav className="nav no-print">
        <div className="brand">Vastgoed Investment Analyzer</div>
        <a className={route.page === 'dashboard' ? 'active' : ''} href="#/">Dashboard</a>
        <a className={route.page === 'vergelijken' ? 'active' : ''} href="#/vergelijken">Vergelijken</a>
        <a className={route.page === 'profiel' ? 'active' : ''} href="#/profiel">Profiel</a>
        <a className={route.page === 'parameters' ? 'active' : ''} href="#/parameters">Parameters</a>
        <div className="nav-spacer" />
        <label className="toggle" title="Reken met wetsvoorstellen, zoals 7% overdrachtsbelasting vanaf 2027">
          <input type="checkbox" checked={includeProposals} onChange={(e) => setIncludeProposals(e.target.checked)} /> Wetsvoorstellen meenemen
        </label>
        <div className="account">
          {store.kind === 'lokaal' ? <span className="muted small">Opgeslagen in deze browser</span> : <span className="muted small">{email}</span>}
          {supabaseConfigured ? (
            email ? (
              <button className="link" onClick={logout}>
                Uitloggen
              </button>
            ) : (
              <button className="link" onClick={login}>
                Inloggen
              </button>
            )
          ) : null}
        </div>
      </nav>
      <main>
        {message ? (
          <div className="message" onClick={() => setMessage(null)}>
            {message}
          </div>
        ) : null}
        {route.page === 'dashboard' ? <Dashboard projects={projects} profile={profile} includeProposals={includeProposals} open={(id) => go(`project/${id}`)} create={create} /> : null}
        {route.page === 'project' ? (
          <ProjectPage key={route.id} project={projects.find((p) => p.id === route.id)} store={store} includeProposals={includeProposals} profile={profile} onSaved={reload} />
        ) : null}
        {route.page === 'vergelijken' ? <Compare projects={projects} includeProposals={includeProposals} /> : null}
        {route.page === 'profiel' ? (
          <ProfilePage
            key={JSON.stringify(profile)}
            profile={profile}
            onSave={async (p) => {
              try {
                await store.saveProfile(p);
                setProfile(p);
                setMessage('Profiel opgeslagen.');
              } catch (e) {
                setMessage(`Opslaan mislukt: ${(e as Error).message}`);
              }
            }}
          />
        ) : null}
        {route.page === 'parameters' ? <ParametersPage /> : null}
      </main>
    </div>
  );
}

function ProjectPage({ project, store, includeProposals, profile, onSaved }: { project: SavedProject | undefined; store: Store; includeProposals: boolean; profile: Profile; onSaved: () => void }) {
  const [input, setInput] = useState<ProjectInput | null>(project?.input ?? null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  useEffect(() => {
    if (project && !input) setInput(project.input);
  }, [project, input]);
  // Debounce: rekenen op de laatste invoer na een korte pauze
  const [calcInput, setCalcInput] = useState<ProjectInput | null>(input);
  useEffect(() => {
    const t = setTimeout(() => setCalcInput(input), 250);
    return () => clearTimeout(t);
  }, [input]);
  const title = useMemo(() => input?.name ?? 'Project', [input]);
  const assessment = useMemo(() => {
    if (!calcInput) return null;
    try {
      return { ok: assess(calcInput, library, { equityAvailable: profile.equityAvailable, minMonthlyCashflow: profile.minMonthlyCashflow, targetIrr: profile.targetIrr }, undefined, { includeProposals }) } as const;
    } catch (e) {
      return { error: (e as Error).message } as const;
    }
  }, [calcInput, profile, includeProposals]);

  if (!project || !input) return <div className="page"><p className="muted">Project niet gevonden. <a href="#/">Terug naar dashboard</a></p></div>;

  async function save() {
    try {
      await store.saveProject({ ...project!, input: input! });
      setDirty(false);
      setStatus('Opgeslagen.');
      onSaved();
    } catch (e) {
      setStatus(`Opslaan mislukt: ${(e as Error).message}`);
    }
  }
  async function remove() {
    if (!window.confirm(`Project "${title}" verwijderen?`)) return;
    await store.deleteProject(project!.id);
    onSaved();
    go('');
  }
  async function duplicate() {
    const saved = await store.saveProject({ id: '', input: { ...structuredClone(input!), name: `${title} (kopie)` }, updatedAt: '' });
    onSaved();
    go(`project/${saved.id}`);
  }

  return (
    <div className="page project">
      <div className="page-head">
        <div>
          <h1>{title}</h1>
          <p className="muted">{dirty ? 'Niet opgeslagen wijzigingen' : status ?? 'Alle wijzigingen opgeslagen'}</p>
        </div>
        <div className="row-actions no-print">
          <button onClick={save} disabled={!dirty}>
            Opslaan
          </button>
          <button className="secondary" onClick={duplicate}>
            Dupliceren
          </button>
          <button className="link danger" onClick={remove}>
            Verwijderen
          </button>
        </div>
      </div>
      <div className="split">
        <div className="no-print">
          <QuickForm
            value={input}
            onChange={(p) => {
              setInput(p);
              setDirty(true);
            }}
          />
          <details className="more">
            <summary>Alle details aanpassen (kosten, leningen, fiscaal)</summary>
            <ProjectEditor
              value={input}
              onChange={(p) => {
                setInput(p);
                setDirty(true);
              }}
            />
          </details>
        </div>
        <div className="sticky">
          {assessment && 'ok' in assessment ? <Advice a={assessment.ok} /> : assessment ? <div className="warn warn-blokkerend">Berekening niet mogelijk: {assessment.error}</div> : null}
          {calcInput && assessment && 'ok' in assessment && assessment.ok.result ? (
            <details className="more">
              <summary>Alle cijfers: kasstromen, scenario's, gevoeligheid, rekenrapport</summary>
              <Results input={calcInput} includeProposals={includeProposals} />
            </details>
          ) : null}
        </div>
      </div>
      {assessment && 'ok' in assessment && assessment.ok.result ? <Overview r={assessment.ok.result} /> : null}
    </div>
  );
}
