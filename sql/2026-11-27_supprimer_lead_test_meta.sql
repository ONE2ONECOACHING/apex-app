-- ============================================================================
-- APEX APP — Suppression du lead de test Meta (27 novembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Efface le lead créé par l'outil de test de Meta (« lead-ads-testing ») en
-- vérifiant le nouveau formulaire « Présentiel / 23/03/26-copy ». Meta remplit
-- ces leads avec des valeurs factices (« test lead: dummy data for … »,
-- email en @fb.com). Seulement les leads Meta du jour, jamais devenus clients.
-- Son questionnaire et son audit éventuels partent avec (cascade).
-- Relançable sans risque.
--
-- AVANT, tu peux voir ce qui sera effacé en sélectionnant seulement cette
-- requête puis Run :
--
--   select prenom, nom, email, telephone, cree_le from public.leads
--   where source = 'meta' and client_id is null
--     and cree_le >= '2026-11-27'
--     and (concat_ws(' ', prenom, nom, email) ilike '%dummy data%'
--          or concat_ws(' ', prenom, nom) ilike '%test lead%'
--          or email ilike '%@fb.com');
-- ============================================================================

begin;

delete from public.leads
where source = 'meta' and client_id is null
  and cree_le >= '2026-11-27'
  and (concat_ws(' ', prenom, nom, email) ilike '%dummy data%'
       or concat_ws(' ', prenom, nom) ilike '%test lead%'
       or email ilike '%@fb.com');

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : 0.
select count(*) as leads_de_test_restants
from public.leads
where source = 'meta' and client_id is null
  and cree_le >= '2026-11-27'
  and (concat_ws(' ', prenom, nom, email) ilike '%dummy data%'
       or concat_ws(' ', prenom, nom) ilike '%test lead%'
       or email ilike '%@fb.com');
