-- ============================================================================
-- APEX APP — Prix d'une séance en duo (1er décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Un client à la consommation peut faire des séances seul ou en duo (deux
-- clients avec le même coach à la même heure dans l'agenda), à des tarifs
-- différents. Nouveau prix « duo » (la part de ce client) à côté du prix
-- par séance (individuel). Vide = une séance en duo est comptée au prix
-- individuel, comme avant.
--
-- Table déjà réservée aux gérants (règles RLS existantes). Transaction,
-- relançable sans risque.
-- ============================================================================

begin;

alter table public.facturation_clients
  add column if not exists prix_seance_duo numeric(10,2);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'facturation_clients_prix_seance_duo_check') then
    alter table public.facturation_clients
      add constraint facturation_clients_prix_seance_duo_check
      check (prix_seance_duo is null or prix_seance_duo >= 0);
  end if;
end $$;

comment on column public.facturation_clients.prix_seance_duo is
  'Part de ce client pour une séance en duo (même coach, même heure). Vide = prix_seance.';

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : une ligne « prix_seance_duo | numeric ».
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'facturation_clients' and column_name = 'prix_seance_duo';
