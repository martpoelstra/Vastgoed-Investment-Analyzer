-- Vastgoed Investment Analyzer - initieel schema (fase 1)
-- Uitvoeren in de Supabase SQL Editor of met `supabase db push`.
-- Principes:
--  * Elke tabel met gebruikersdata heeft org_id en rijbeveiliging (RLS).
--  * Bedragen in numeric(14,2), percentages als fractie in numeric(9,6).
--  * Een berekening bewaart altijd de versie van de rekenkern en de parameterset.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------
-- Organisaties en leden
-- ---------------------------------------------------------------
create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan text not null default 'free',
  created_at timestamptz not null default now()
);

create table public.members (
  org_id uuid not null references public.organisations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner' check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

-- Hulpfunctie voor RLS: is de ingelogde gebruiker lid van deze organisatie?
create or replace function public.is_member(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.org_id = target_org and m.user_id = auth.uid()
  );
$$;

create or replace function public.can_edit(target_org uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members m
    where m.org_id = target_org and m.user_id = auth.uid() and m.role in ('owner', 'editor')
  );
$$;

-- ---------------------------------------------------------------
-- Investeringsprofielen
-- ---------------------------------------------------------------
create table public.investment_profiles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  equity_available numeric(14,2) not null,
  max_investment numeric(14,2),
  has_fiscal_partner boolean not null default false,
  box3_share_user numeric(9,6) not null default 1 check (box3_share_user between 0 and 1),
  has_bv boolean not null default false,
  has_holding boolean not null default false,
  preferred_regions text[] not null default '{}',
  property_types text[] not null default '{}',
  strategies text[] not null default '{}',
  target_irr numeric(9,6),
  min_monthly_cashflow numeric(14,2),
  risk_tolerance text not null default 'gemiddeld' check (risk_tolerance in ('laag', 'gemiddeld', 'hoog')),
  score_weights jsonb not null default '{"rendement":0.3,"cashflow":0.25,"eigen_vermogen":0.15,"risico":0.2,"profiel":0.1}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Instelbare bankprofielen voor financierbaarheid
create table public.lender_profiles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  loan_type text not null check (loan_type in ('verhuurhypotheek', 'overwaarde_eigen_woning', 'onderhands', 'bv_lening', 'zakelijk', 'overig')),
  max_ltv numeric(9,6),
  min_dscr numeric(9,4),
  min_icr numeric(9,4),
  notes text,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Panden, advertenties en herkomst van gegevens
-- ---------------------------------------------------------------
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  bag_verblijfsobject_id text,
  street text,
  house_number text,
  postcode text,
  city text,
  municipality_code text,
  build_year int,
  living_area_m2 numeric(9,2),
  plot_area_m2 numeric(9,2),
  energy_label text,
  property_type text check (property_type in ('appartement', 'eengezinswoning', 'kamerverhuur', 'commercieel', 'gemengd', 'overig')),
  usage_purpose text,
  woz_value numeric(14,2),
  woz_reference_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.properties (org_id);
create index on public.properties (postcode, house_number);

create table public.listings (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  property_id uuid references public.properties(id) on delete set null,
  source text not null check (source in ('handmatig', 'link', 'tekst', 'pdf', 'feed')),
  source_url text,
  raw_text text,
  first_seen_at timestamptz not null default now(),
  status text not null default 'actief' check (status in ('actief', 'onder_bod', 'verkocht', 'ingetrokken', 'onbekend'))
);
create index on public.listings (org_id);

create table public.listing_snapshots (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  asking_price numeric(14,2),
  status text,
  observed_at timestamptz not null default now()
);
create index on public.listing_snapshots (listing_id, observed_at);

create table public.field_provenance (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  entity text not null,
  entity_id uuid not null,
  field text not null,
  value jsonb,
  quality text not null check (quality in ('geverifieerd', 'afgeleid', 'geschat', 'ontbrekend')),
  source text,
  source_fragment text,
  recorded_at timestamptz not null default now()
);
create index on public.field_provenance (entity, entity_id);

-- ---------------------------------------------------------------
-- Projecten, scenario's, kosten, financiering, verhuur
-- ---------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  property_id uuid references public.properties(id) on delete set null,
  listing_id uuid references public.listings(id) on delete set null,
  profile_id uuid references public.investment_profiles(id) on delete set null,
  name text not null,
  strategy text not null check (strategy in ('buy_hold', 'buy_renovate_sell', 'herontwikkeling')),
  structure text not null default 'prive' check (structure in ('prive', 'bv', 'holding_werk_bv')),
  purchase_price numeric(14,2),
  delivery_date date,
  holding_period_months int,
  status text not null default 'concept' check (status in ('concept', 'onderzoek', 'bod', 'gekocht', 'afgewezen', 'gearchiveerd')),
  inputs jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.projects (org_id);

create table public.scenarios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null check (kind in ('conservatief', 'realistisch', 'optimistisch', 'eigen')),
  name text not null,
  overrides jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table public.cost_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  category text not null check (category in ('verwerving', 'financiering', 'investering', 'exploitatie', 'exit')),
  name text not null,
  amount numeric(14,2) not null,
  recurrence text not null default 'eenmalig' check (recurrence in ('eenmalig', 'maandelijks', 'jaarlijks')),
  timing_month int not null default 0,
  vat_rate numeric(9,6) not null default 0,
  vat_recoverable boolean not null default false,
  tax_treatment text not null check (tax_treatment in ('direct_aftrekbaar', 'activeren', 'afschrijven', 'niet_aftrekbaar')),
  quality text not null default 'geschat' check (quality in ('geverifieerd', 'afgeleid', 'geschat', 'ontbrekend')),
  notes text
);
create index on public.cost_items (project_id);

create table public.loans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  lender_profile_id uuid references public.lender_profiles(id) on delete set null,
  loan_type text not null check (loan_type in ('verhuurhypotheek', 'overwaarde_eigen_woning', 'onderhands', 'bv_lening', 'zakelijk', 'overig')),
  principal numeric(14,2) not null,
  interest_rate numeric(9,6) not null,
  fixed_period_months int,
  term_months int not null,
  repayment text not null check (repayment in ('annuitair', 'lineair', 'aflossingsvrij')),
  start_month int not null default 0,
  costs numeric(14,2) not null default 0
);

create table public.rental_units (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  unit_type text not null check (unit_type in ('zelfstandig', 'onzelfstandig', 'bedrijfsruimte')),
  monthly_rent numeric(14,2),
  wws_points int,
  segment text check (segment in ('sociaal', 'middenhuur', 'vrij', 'n.v.t.')),
  vacancy_rate numeric(9,6) not null default 0.02,
  contract_type text check (contract_type in ('onbepaald', 'bepaald', 'n.v.t.'))
);

-- ---------------------------------------------------------------
-- Parameterbibliotheek (gedeeld, alleen lezen voor gebruikers)
-- ---------------------------------------------------------------
create table public.parameter_sets (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  published_at timestamptz not null default now(),
  notes text
);

create table public.parameters (
  id uuid primary key default gen_random_uuid(),
  parameter_set_id uuid not null references public.parameter_sets(id) on delete cascade,
  key text not null,
  label text not null,
  value jsonb not null,
  unit text not null,
  valid_from date not null,
  valid_to date,
  status text not null check (status in ('geldend', 'aangekondigd', 'aangenomen', 'wetsvoorstel', 'voornemen')),
  source_title text not null,
  source_url text not null,
  checked_on date not null,
  checked_by text not null,
  notes text
);
create index on public.parameters (parameter_set_id, key, valid_from);

create table public.local_rules (
  id uuid primary key default gen_random_uuid(),
  parameter_set_id uuid not null references public.parameter_sets(id) on delete cascade,
  municipality_code text not null,
  key text not null,
  rule jsonb not null,
  status text not null,
  source_url text not null,
  checked_on date not null
);

-- ---------------------------------------------------------------
-- Berekeningen, referenties, documenten, due diligence
-- ---------------------------------------------------------------
create table public.calculation_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  scenario_id uuid references public.scenarios(id) on delete set null,
  engine_version text not null,
  parameter_set_id uuid not null references public.parameter_sets(id),
  input_hash text not null,
  inputs jsonb not null,
  outputs jsonb not null,
  created_at timestamptz not null default now()
);
create index on public.calculation_runs (project_id, created_at);

create table public.comparables (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  kind text not null check (kind in ('verkoop', 'huur')),
  address text,
  postcode text,
  price numeric(14,2) not null,
  area_m2 numeric(9,2),
  observed_on date,
  source text,
  notes text
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  storage_path text not null,
  doc_type text,
  uploaded_at timestamptz not null default now()
);

create table public.dd_items (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  item text not null,
  status text not null default 'open' check (status in ('open', 'in_onderzoek', 'ok', 'probleem', 'n.v.t.')),
  notes text
);

-- ---------------------------------------------------------------
-- Rijbeveiliging
-- ---------------------------------------------------------------
alter table public.organisations enable row level security;
alter table public.members enable row level security;

create policy org_select on public.organisations for select using (public.is_member(id));
create policy org_update on public.organisations for update using (public.can_edit(id));
create policy members_select on public.members for select using (public.is_member(org_id));

-- Tabellen met org_id: lezen voor leden, schrijven voor owner/editor
do $$
declare
  t text;
begin
  foreach t in array array[
    'investment_profiles', 'lender_profiles', 'properties', 'listings', 'listing_snapshots',
    'field_provenance', 'projects', 'scenarios', 'cost_items', 'loans', 'rental_units',
    'calculation_runs', 'comparables', 'documents', 'dd_items'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select using (public.is_member(org_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert with check (public.can_edit(org_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update using (public.can_edit(org_id)) with check (public.can_edit(org_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete using (public.can_edit(org_id))', t || '_delete', t);
  end loop;
end $$;

-- Parameterbibliotheek: iedereen die is ingelogd mag lezen; schrijven alleen via service role
alter table public.parameter_sets enable row level security;
alter table public.parameters enable row level security;
alter table public.local_rules enable row level security;
create policy parameter_sets_read on public.parameter_sets for select to authenticated using (true);
create policy parameters_read on public.parameters for select to authenticated using (true);
create policy local_rules_read on public.local_rules for select to authenticated using (true);

-- Nieuwe gebruiker krijgt automatisch een eigen organisatie
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  new_org uuid;
begin
  insert into public.organisations (name) values (coalesce(new.email, 'Mijn organisatie')) returning id into new_org;
  insert into public.members (org_id, user_id, role) values (new_org, new.id, 'owner');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
