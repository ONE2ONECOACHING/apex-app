-- ============================================================================
-- APEX APP — Congés de Noël 2026 dans l'agenda (19 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- La page de réservation en ligne (bilan.html) ne propose que les heures où un
-- gérant est libre dans l'agenda. On pose donc :
--   1. Christophe en indisponibilité (journée entière) chaque jour du mardi
--      23 décembre 2026 au lundi 4 janvier 2027 inclus : les bilans réservés
--      en ligne vont tous à Benjamin, selon son agenda.
--   2. Studio fermé (créneau « formation » journée entière, affiché chez tous
--      les coachs, qui bloque toute réservation) les 24, 25, 31 décembre et
--      1er janvier.
-- Visibles et modifiables dans l'agenda comme des créneaux ordinaires
-- (supprimer un jour = il redevient réservable).
-- N'ajoute que les jours qui manquent. Transaction, relançable sans risque.
-- ============================================================================

begin;

do $$
declare
  v_christophe uuid;
  v_benjamin   uuid;
begin
  select id into v_christophe from public.profiles
  where role = 'coach' and is_gerant and prenom ilike 'christophe%';
  select id into v_benjamin from public.profiles
  where role = 'coach' and is_gerant and prenom ilike 'benjamin%';
  if v_christophe is null or v_benjamin is null then
    raise exception 'Gérant Christophe ou Benjamin introuvable : rien n''est ajouté';
  end if;

  -- 1. Congé de Christophe
  insert into public.agenda_creneaux (type, coach_id, debut, fin, journee_entiere, notes, cree_par)
  select 'indispo', v_christophe,
         j::date::timestamp at time zone 'Europe/Paris',
         (j::date + 1)::timestamp at time zone 'Europe/Paris',
         true, 'Congés', v_benjamin
  from generate_series(date '2026-12-23', date '2027-01-04', interval '1 day') j
  where not exists (
    select 1 from public.agenda_creneaux c
    where c.coach_id = v_christophe and c.type = 'indispo' and c.journee_entiere
      and c.debut = j::date::timestamp at time zone 'Europe/Paris');

  -- 2. Fermeture du studio
  insert into public.agenda_creneaux (type, coach_id, debut, fin, journee_entiere, notes, cree_par)
  select 'formation', v_benjamin,
         j::timestamp at time zone 'Europe/Paris',
         (j + 1)::timestamp at time zone 'Europe/Paris',
         true, 'Studio fermé', v_benjamin
  from unnest(array[date '2026-12-24', date '2026-12-25', date '2026-12-31', date '2027-01-01']) j
  where not exists (
    select 1 from public.agenda_creneaux c
    where c.type = 'formation' and c.journee_entiere
      and c.debut = j::timestamp at time zone 'Europe/Paris');
end $$;

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : « Congés Christophe » = 13 jours et « Studio fermé » = 4 jours.
select 'Congés Christophe' as quoi, count(*) as jours
from public.agenda_creneaux c join public.profiles p on p.id = c.coach_id
where c.type = 'indispo' and c.journee_entiere and p.prenom ilike 'christophe%'
  and c.debut >= timestamptz '2026-12-23 00:00 Europe/Paris' and c.debut < timestamptz '2027-01-05 00:00 Europe/Paris'
union all
select 'Studio fermé', count(*)
from public.agenda_creneaux c
where c.type = 'formation' and c.journee_entiere and c.notes = 'Studio fermé'
  and c.debut >= timestamptz '2026-12-23 00:00 Europe/Paris' and c.debut < timestamptz '2027-01-05 00:00 Europe/Paris';
