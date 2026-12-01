-- ============================================================================
-- APEX APP — Prix d'une séance en duo et intitulé du prélèvement (1er décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Un client à la consommation peut faire des séances seul ou en duo (deux
-- clients avec le même coach à la même heure dans l'agenda), à des tarifs
-- différents. Nouveau prix « duo » (la part de ce client) à côté du prix
-- par séance (individuel). Vide = une séance en duo est comptée au prix
-- individuel, comme avant.
--
-- Intitulé du prélèvement : quand le gérant le modifie dans la fenêtre
-- « Prélever », il est gardé pour ce client et reproposé les mois suivants
-- (le mois et le détail des séances y sont mis à jour automatiquement).
--
-- Table déjà réservée aux gérants (règles RLS existantes). Transaction,
-- relançable sans risque.
-- ============================================================================

begin;

alter table public.facturation_clients
  add column if not exists prix_seance_duo numeric(10,2);

alter table public.facturation_clients
  add column if not exists libelle_prelevement text;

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
comment on column public.facturation_clients.libelle_prelevement is
  'Intitulé personnalisé du prélèvement, avec {mois} et {detail} remplacés à chaque prélèvement. Vide = intitulé par défaut.';

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : deux lignes « libelle_prelevement | text » et « prix_seance_duo | numeric ».
select column_name, data_type
from information_schema.columns
where table_schema = 'public' and table_name = 'facturation_clients'
  and column_name in ('prix_seance_duo', 'libelle_prelevement')
order by column_name;
