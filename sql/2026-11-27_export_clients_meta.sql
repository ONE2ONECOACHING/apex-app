-- ============================================================================
-- APEX APP — Liste des clients depuis avril 2026 pour Meta (27 novembre 2026)
-- À coller dans Supabase → SQL Editor → Run. LECTURE SEULE : ne change rien.
--
-- Sert à créer dans Meta une « audience personnalisée » (liste de clients),
-- puis une « audience similaire » : Meta cherche des gens qui ressemblent à
-- ceux qui ont vraiment signé. Meta chiffre les données à l'import.
--
-- Après le Run : bouton « Export » › « Download CSV » au-dessus du résultat,
-- puis dans Meta : Audiences › Créer une audience › Audience personnalisée ›
-- Liste de clients › importer le fichier.
--
-- Colonnes au format attendu par Meta :
--   email   (en minuscules ; vide pour les clients studio sans vrai email)
--   phone   (format international sans « + » : 33612345678)
--   fn, ln  (prénom, nom en minuscules)
--   country (fr)
-- Téléphone : celui de la fiche client, sinon celui de son lead dans le CRM.
-- Tous les clients arrivés depuis le 1er avril 2026, actifs ou non (ils ont
-- tous signé). Sans les coachs.
-- ============================================================================

with clients as (
  select
    p.id,
    nullif(lower(trim(p.email)), '') as email,
    regexp_replace(coalesce(nullif(p.telephone, ''),
      (select l.telephone from public.leads l
       where l.client_id = p.id and l.telephone is not null
       order by l.cree_le desc limit 1), ''), '[^0-9]', '', 'g') as chiffres,
    lower(trim(p.prenom)) as fn,
    lower(trim(p.nom)) as ln
  from public.profiles p
  where p.role = 'client'
    and p.created_at >= '2026-04-01'
)
select
  case when email like '%@clients.one2onecoaching.fr' then null else email end as email,
  case
    when chiffres ~ '^0[1-9][0-9]{8}$' then '33' || substr(chiffres, 2)   -- 06… → 336…
    when chiffres ~ '^0033[0-9]{9}$'   then substr(chiffres, 3)           -- 0033… → 33…
    when chiffres ~ '^33[0-9]{9}$'     then chiffres                      -- déjà bon
    when length(chiffres) >= 8         then chiffres                      -- étranger : tel quel
    else null
  end as phone,
  fn,
  ln,
  'fr' as country
from clients
where (email is not null and email not like '%@clients.one2onecoaching.fr')
   or length(chiffres) >= 8
order by ln, fn;

-- ── Contrôle (lecture seule) ────────────────────────────────────────────────
-- Pour voir combien de clients sont concernés, sélectionne seulement cette
-- requête puis Run :
--
--   select to_char(created_at, 'YYYY-MM') as mois, count(*)
--   from public.profiles where role = 'client' and created_at >= '2026-04-01'
--   group by 1 order by 1;
