import type { ProjectInput } from './core.ts';
import { getSupabase } from './supabase.ts';

export interface SavedProject {
  id: string;
  input: ProjectInput;
  updatedAt: string;
}

export interface Profile {
  name: string;
  equityAvailable: number;
  maxInvestment: number | null;
  hasFiscalPartner: boolean;
  hasBv: boolean;
  box3OtherSavings: number;
  preferredRegions: string;
  targetIrr: number | null;
  minMonthlyCashflow: number | null;
  riskTolerance: 'laag' | 'gemiddeld' | 'hoog';
}

export const defaultProfile: Profile = {
  name: 'Mijn profiel',
  equityAvailable: 80000,
  maxInvestment: null,
  hasFiscalPartner: false,
  hasBv: false,
  box3OtherSavings: 0,
  preferredRegions: 'Groningen',
  targetIrr: 0.06,
  minMonthlyCashflow: 0,
  riskTolerance: 'gemiddeld',
};

export interface Store {
  kind: 'lokaal' | 'account';
  listProjects(): Promise<SavedProject[]>;
  saveProject(p: SavedProject): Promise<SavedProject>;
  deleteProject(id: string): Promise<void>;
  getProfile(): Promise<Profile>;
  saveProfile(p: Profile): Promise<void>;
}

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* opslag niet beschikbaar: werkt dan alleen in deze sessie */
  }
}

/** Opslag in deze browser. Werkt zonder account. */
export class LocalStore implements Store {
  kind = 'lokaal' as const;
  private mem: SavedProject[] | null = null;
  async listProjects() {
    if (!this.mem) this.mem = read<SavedProject[]>('via.projects', []);
    return [...this.mem].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  }
  async saveProject(p: SavedProject) {
    const all = await this.listProjects();
    const saved = { ...p, id: p.id || newId(), updatedAt: new Date().toISOString() };
    this.mem = [saved, ...all.filter((x) => x.id !== saved.id)];
    write('via.projects', this.mem);
    return saved;
  }
  async deleteProject(id: string) {
    this.mem = (await this.listProjects()).filter((x) => x.id !== id);
    write('via.projects', this.mem);
  }
  async getProfile() {
    return { ...defaultProfile, ...read<Partial<Profile>>('via.profile', {}) };
  }
  async saveProfile(p: Profile) {
    write('via.profile', p);
  }
}

/** Opslag in Supabase, per organisatie, beveiligd met rijbeveiliging. */
export class SupabaseStore implements Store {
  kind = 'account' as const;
  private orgId: string | null = null;

  private async org(): Promise<string> {
    if (this.orgId) return this.orgId;
    const sb = await getSupabase();
    const { data, error } = await sb!.from('members').select('org_id').limit(1).single();
    if (error) throw error;
    this.orgId = data.org_id as string;
    return this.orgId;
  }

  async listProjects() {
    const sb = await getSupabase();
    const { data, error } = await sb!.from('projects').select('id, inputs, updated_at').order('updated_at', { ascending: false });
    if (error) throw error;
    return (data ?? []).map((r: { id: string; inputs: ProjectInput; updated_at: string }) => ({ id: r.id, input: r.inputs, updatedAt: r.updated_at }));
  }

  async saveProject(p: SavedProject) {
    const sb = await getSupabase();
    const row = {
      org_id: await this.org(),
      name: p.input.name,
      strategy: p.input.strategy,
      structure: p.input.structure,
      purchase_price: p.input.purchasePrice,
      delivery_date: p.input.deliveryDate,
      holding_period_months: p.input.exit.holdingMonths,
      inputs: p.input,
      updated_at: new Date().toISOString(),
    };
    const q = p.id ? sb!.from('projects').update(row).eq('id', p.id).select('id, updated_at').single() : sb!.from('projects').insert(row).select('id, updated_at').single();
    const { data, error } = await q;
    if (error) throw error;
    return { id: data.id as string, input: p.input, updatedAt: data.updated_at as string };
  }

  async deleteProject(id: string) {
    const sb = await getSupabase();
    const { error } = await sb!.from('projects').delete().eq('id', id);
    if (error) throw error;
  }

  async getProfile(): Promise<Profile> {
    const sb = await getSupabase();
    const { data } = await sb!.from('investment_profiles').select('*').order('created_at').limit(1).maybeSingle();
    if (!data) return { ...defaultProfile };
    return {
      name: data.name,
      equityAvailable: Number(data.equity_available),
      maxInvestment: data.max_investment === null ? null : Number(data.max_investment),
      hasFiscalPartner: data.has_fiscal_partner,
      hasBv: data.has_bv,
      box3OtherSavings: Number(data.box3_other_savings ?? 0),
      preferredRegions: (data.preferred_regions ?? []).join(', '),
      targetIrr: data.target_irr === null ? null : Number(data.target_irr),
      minMonthlyCashflow: data.min_monthly_cashflow === null ? null : Number(data.min_monthly_cashflow),
      riskTolerance: data.risk_tolerance,
    };
  }

  async saveProfile(p: Profile) {
    const sb = await getSupabase();
    const row = {
      org_id: await this.org(),
      name: p.name,
      equity_available: p.equityAvailable,
      max_investment: p.maxInvestment,
      has_fiscal_partner: p.hasFiscalPartner,
      has_bv: p.hasBv,
      box3_other_savings: p.box3OtherSavings,
      preferred_regions: p.preferredRegions.split(',').map((s) => s.trim()).filter(Boolean),
      target_irr: p.targetIrr,
      min_monthly_cashflow: p.minMonthlyCashflow,
      risk_tolerance: p.riskTolerance,
      updated_at: new Date().toISOString(),
    };
    const { data } = await sb!.from('investment_profiles').select('id').order('created_at').limit(1).maybeSingle();
    const { error } = data ? await sb!.from('investment_profiles').update(row).eq('id', data.id) : await sb!.from('investment_profiles').insert(row);
    if (error) throw error;
  }
}
