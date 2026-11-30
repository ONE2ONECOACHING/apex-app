-- ============================================================================
-- APEX APP — Phases cardio « actives » (30 novembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Certains clients font deux séances cardio par semaine, sur deux phases du
-- plan en même temps. Le coach coche les phases « actives » d'un plan
-- (écran du plan cardio du client) : fiche › Infos et le résumé de la fiche
-- affichent alors une ligne de cases par phase active.
-- Aucune phase cochée = comme avant (la phase de la prochaine séance).
--
-- Seulement une colonne sur les phases des plans des clients (pas sur les
-- modèles) ; les règles RLS existantes s'appliquent (coachs seulement).
-- Transaction, relançable sans risque.
-- ============================================================================

begin;

alter table public.cardio_phases
  add column if not exists active boolean not null default false;

comment on column public.cardio_phases.active is
  'Phase suivie en ce moment (cochée par le coach). Aucune cochée = phase de la prochaine séance.';

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : une ligne « active | boolean | false », et 0 phase active.
select column_name, data_type, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'cardio_phases' and column_name = 'active'
union all
select 'phases actives', count(*)::text, null
from public.cardio_phases where active;
