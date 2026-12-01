-- ============================================================================
-- APEX APP — Plusieurs abonnements pour un client (1er décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Un client peut avoir plusieurs abonnements Stripe à la fois (ex.
-- entraînement en individuel + entraînement en duo). Le premier abonnement
-- reste dans facturation_clients (formule, montant, début, fin
-- d'engagement) ; les suivants vont dans cette nouvelle table, une ligne
-- par abonnement en plus.
--
-- Réservée aux gérants, comme facturation_clients. Transaction, relançable
-- sans risque.
-- ============================================================================

begin;

create table if not exists public.facturation_abonnements (
  id              uuid primary key default gen_random_uuid(),
  client_id       uuid not null references public.profiles(id) on delete cascade,
  formule_id      uuid references public.formules(id) on delete set null,
  montant         numeric(10,2) check (montant is null or montant >= 0),
  debut           date,
  fin_engagement  date,
  cree_le         timestamptz not null default now(),
  maj_le          timestamptz not null default now(),
  maj_par         uuid references public.profiles(id) on delete set null
);

create index if not exists facturation_abonnements_client_idx
  on public.facturation_abonnements (client_id);

alter table public.facturation_abonnements enable row level security;

drop policy if exists facturation_abonnements_gerants on public.facturation_abonnements;
create policy facturation_abonnements_gerants on public.facturation_abonnements
  for all to authenticated
  using (public.is_gerant())
  with check (public.is_gerant());

drop trigger if exists maj_le on public.facturation_abonnements;
create trigger maj_le before insert or update on public.facturation_abonnements
  for each row execute function public.facturation_maj_le();
drop trigger if exists imposer_auteur on public.facturation_abonnements;
create trigger imposer_auteur before insert or update on public.facturation_abonnements
  for each row execute function public.imposer_auteur('maj_par');

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : « facturation_abonnements | RLS oui » et une seule règle,
-- réservée aux gérants (is_gerant()).
select 'table' as quoi, c.relname::text as nom,
       case when c.relrowsecurity then 'RLS oui' else 'RLS NON' end as detail
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname = 'facturation_abonnements'
union all
select 'regle', tablename::text, policyname || ' | ' || cmd || ' | ' || coalesce(qual, '-')
from pg_policies
where schemaname = 'public' and tablename = 'facturation_abonnements';
