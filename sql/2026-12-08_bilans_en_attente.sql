-- ============================================================================
-- APEX APP — Plus de bilan assigné = plus de bilans en attente (8 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- 1. Dès qu'un client n'a plus de bilan (« Aucun bilan » dans sa fiche, ou
--    client passé inactif), ses bilans en attente sont supprimés : ils
--    disparaissent du tableau de bord du coach et de l'app du client.
-- 2. Rattrapage : même nettoyage, une fois, pour tous les clients qui n'ont
--    déjà plus de bilan assigné (tous coachs confondus).
--
-- Seuls les bilans jamais remplis (« en_attente ») sont effacés. Les bilans
-- remplis restent dans l'historique. Transaction, relançable sans risque.
--
-- Pour voir AVANT qui est concerné par le rattrapage (lecture seule),
-- exécuter seulement cette requête :
--
--   select p.prenom, p.nom, p.actif, count(*) as bilans_en_attente
--   from public.bilan_instances i join public.profiles p on p.id = i.client_id
--   where i.statut = 'en_attente'
--     and not exists (select 1 from public.bilan_assignations a
--                     where a.client_id = i.client_id and a.actif)
--   group by p.id, p.prenom, p.nom, p.actif order by p.prenom;
-- ============================================================================

begin;

-- security definer : les coachs n'ont pas le droit d'effacer un bilan
-- directement ; ce trigger ne touche que les bilans en attente du client.
create or replace function public.retirer_bilans_en_attente()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.bilan_instances i
  where i.client_id = old.client_id
    and i.statut = 'en_attente'
    and not exists (select 1 from public.bilan_assignations a
                    where a.client_id = old.client_id and a.actif);
  return null;
end;
$$;

revoke all on function public.retirer_bilans_en_attente() from public, anon, authenticated;

drop trigger if exists retirer_bilans_en_attente on public.bilan_assignations;
create trigger retirer_bilans_en_attente
  after delete or update of actif on public.bilan_assignations
  for each row execute function public.retirer_bilans_en_attente();

-- Rattrapage
delete from public.bilan_instances i
where i.statut = 'en_attente'
  and not exists (select 1 from public.bilan_assignations a
                  where a.client_id = i.client_id and a.actif);

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : « trigger en place » = 1 et « bilans en attente sans bilan assigné » = 0.
select 'trigger en place' as controle, count(*) as nombre
from pg_trigger
where tgname = 'retirer_bilans_en_attente' and tgrelid = 'public.bilan_assignations'::regclass
union all
select 'bilans en attente sans bilan assigné', count(*)
from public.bilan_instances i
where i.statut = 'en_attente'
  and not exists (select 1 from public.bilan_assignations a
                  where a.client_id = i.client_id and a.actif);
