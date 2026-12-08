-- ============================================================================
-- APEX APP — Doublons de la bibliothèque de mouvements : APERÇU (8 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run. LECTURE SEULE : ne change rien.
--
-- Montre ce que fera sql/2026-12-08_doublons_mouvements.sql (« SERA FUSIONNÉ »)
-- et ce qu'il laissera (« À DÉCIDER », « À VÉRIFIER »).
--
-- Doublon = même nom sans tenir compte des majuscules, accents, espaces et
-- ponctuation. Dans chaque groupe :
--   - on garde le mouvement avec vidéo ; les autres (sans vidéo, ou avec la
--     même vidéo) partent ;
--   - aucun n'a de vidéo : on garde le plus complet / le plus utilisé ;
--   - deux vidéos DIFFÉRENTES pour le même nom : on ne touche pas au groupe
--     (sauf deux fois la même vidéo), à décider.
-- ============================================================================

with m as (
  select e.*,
         btrim(regexp_replace(replace(regexp_replace(lower(normalize(e.nom, NFD)), '[\u0300-\u036f]', '', 'g'), 'œ', 'oe'), '[^a-z0-9]+', ' ', 'g')) as cle,
         coalesce(substring(e.youtube_url from '(?:v=|youtu\.be/|shorts/)([A-Za-z0-9_-]{11})'),
                  nullif(btrim(e.youtube_url), '')) as video,
         (select count(*) from public.client_prog_exercices x where x.exercice_id = e.id) as nb_clients,
         (select count(*) from public.prog_template_exercices x where x.exercice_id = e.id) as nb_modeles
  from public.exercices_bdd e
), g as (
  -- Le plus complet d'abord : vidéo, puis description, puis le plus utilisé, puis le plus ancien
  select m.*,
         case when video is null and min(video) over (partition by cle) <> max(video) over (partition by cle)
              then id   -- plusieurs vidéos possibles : on ne devine pas
              when video is null
              then first_value(id) over (partition by cle order by (video is not null) desc,
                     (nullif(btrim(description), '') is not null) desc, nb_clients + nb_modeles desc, created_at, id)
              else first_value(id) over (partition by cle, video order by
                     (nullif(btrim(description), '') is not null) desc, nb_clients + nb_modeles desc, created_at, id)
         end as garde_id
  from m where cle <> ''
), k as (
  select g.*, (select string_agg(distinct regexp_replace(w, '(.{2,})s$', '\1'), ' ' order by regexp_replace(w, '(.{2,})s$', '\1'))
          from regexp_split_to_table(cle, ' ') w
          where w not in ('a','la','le','les','l','au','aux','de','du','des','d','avec','en','un','une','et')) as mots from g where id = garde_id
), reste as (
  select case when count(distinct cle) = 1 then 'À DÉCIDER : même nom, vidéos différentes'
              else 'À VÉRIFIER : noms très proches' end as action,
         string_agg(nom || ' [' || coalesce(equipement, '?') || case when video is null then ', sans vidéo]' else ', vidéo ' || video || ']' end,
                    '  |  ' order by nom, id) as mouvements
  from k where mots is not null group by mots having count(*) > 1
)
select 'SERA FUSIONNÉ' as action,
       'Garde : ' || k.nom || ' [' || coalesce(k.equipement, '?') || case when k.video is null then ', sans vidéo]' else ', avec vidéo]' end
       || '  ←  Supprime : ' || string_agg(d.nom || ' [' || coalesce(d.equipement, '?') || case when d.video is null then ', sans vidéo' else ', même vidéo' end
            || ', ' || d.nb_clients || ' fois chez des clients, ' || d.nb_modeles || ' fois dans des modèles]', '  |  ' order by d.nom, d.id) as mouvements
from g d join g k on k.id = d.garde_id
where d.id <> d.garde_id
group by k.id, k.nom, k.equipement, k.video
union all
select action, mouvements from reste
order by 1 desc, 2;
