-- Fase 2: overig spaargeld in box 3 bij het investeringsprofiel (bepaalt gebruik heffingsvrij vermogen).
alter table public.investment_profiles add column if not exists box3_other_savings numeric(14,2) not null default 0;
