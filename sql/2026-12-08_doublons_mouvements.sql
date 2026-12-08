-- ============================================================================
-- APEX APP — Doublons de la bibliothèque de mouvements (8 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
-- À lancer après l'aperçu (sql/2026-12-08_doublons_mouvements_apercu.sql).
--
-- Doublon = même nom sans tenir compte des majuscules, accents, espaces et
-- ponctuation. Dans chaque groupe :
--   - on garde le mouvement avec vidéo ; les autres (sans vidéo, ou avec la
--     même vidéo) partent ;
--   - « Fentes arrières aux haltères » rejoint « Fentes arrières avec haltères »
--     et « Triceps extension corde » rejoint « Triceps extension à la corde » ;
--   - aucun n'a de vidéo : on garde le plus complet / le plus utilisé ;
--   - deux vidéos DIFFÉRENTES pour le même nom : on ne touche pas au groupe
--     (sauf deux fois la même vidéo), à décider.
--
-- Avant de supprimer un doublon, tout ce qui l'utilise passe sur le mouvement
-- gardé : programmes des clients (en cours et archivés), modèles, historique
-- des séances. Séries, reps, charges, notes et saisies de la grille du studio
-- ne bougent pas : seul le mouvement (nom, vidéo) change.
--
-- Trace : chaque doublon supprimé est copié dans exercices_fusions avec les
-- lignes modifiées, pour pouvoir revenir en arrière (table fermée à l'app).
-- Transaction : en cas d'erreur, rien n'est modifié. Relançable sans risque.
-- ============================================================================

begin;

create table if not exists public.exercices_fusions (
  ancien_id   uuid primary key,
  garde_id    uuid not null,
  ancien      jsonb not null,
  liens       jsonb not null default '{}',
  fusionne_le timestamptz not null default now()
);
alter table public.exercices_fusions enable row level security;   -- aucune règle : SQL Editor seulement
revoke all on public.exercices_fusions from anon, authenticated;

-- Personne ne modifie la bibliothèque pendant la fusion
lock table public.exercices_bdd in share row exclusive mode;

do $$
declare
  d record;
  f record;
  ids jsonb;
  traces jsonb;
begin
  for d in
    with m as (
  select e.*,
         coalesce((select a.vers from (values   -- même mouvement écrit autrement (aperçu du 8 décembre 2026)
                     ('fentes arrieres aux halteres', 'fentes arrieres avec halteres'),
                     ('triceps extension corde',      'triceps extension a la corde')) a(de, vers)
                   where a.de = btrim(regexp_replace(replace(regexp_replace(lower(normalize(e.nom, NFD)), '[\u0300-\u036f]', '', 'g'), 'œ', 'oe'), '[^a-z0-9]+', ' ', 'g'))),
                  btrim(regexp_replace(replace(regexp_replace(lower(normalize(e.nom, NFD)), '[\u0300-\u036f]', '', 'g'), 'œ', 'oe'), '[^a-z0-9]+', ' ', 'g'))) as cle,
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
)
    select g.id, g.garde_id from g where g.id <> g.garde_id
  loop
    traces := '{}';
    -- Toutes les tables reliées à la bibliothèque
    for f in
      select c.conrelid::regclass::text as tbl, a.attname::text as col
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.confrelid = 'public.exercices_bdd'::regclass
    loop
      execute format('with u as (update %s t set %I = $1 where %I = $2 returning to_jsonb(t) ->> ''id'' as id)
                      select jsonb_agg(id) from u', f.tbl, f.col, f.col)
        into ids using d.garde_id, d.id;
      if ids is not null then traces := traces || jsonb_build_object(f.tbl || '.' || f.col, ids); end if;
    end loop;

    insert into public.exercices_fusions (ancien_id, garde_id, ancien, liens)
    select e.id, d.garde_id, to_jsonb(e), traces from public.exercices_bdd e where e.id = d.id;

    -- La description du doublon n'est pas perdue si le mouvement gardé n'en a pas
    update public.exercices_bdd k set description = e.description
    from public.exercices_bdd e
    where k.id = d.garde_id and e.id = d.id
      and nullif(btrim(k.description), '') is null and nullif(btrim(e.description), '') is not null;

    delete from public.exercices_bdd where id = d.id;
  end loop;
end $$;

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : 1re ligne = nombre de doublons supprimés, 2e = 0. Les lignes
-- suivantes (« À DÉCIDER », « À VÉRIFIER ») n'ont pas été touchées.
with m as (
  select e.*,
         coalesce((select a.vers from (values   -- même mouvement écrit autrement (aperçu du 8 décembre 2026)
                     ('fentes arrieres aux halteres', 'fentes arrieres avec halteres'),
                     ('triceps extension corde',      'triceps extension a la corde')) a(de, vers)
                   where a.de = btrim(regexp_replace(replace(regexp_replace(lower(normalize(e.nom, NFD)), '[\u0300-\u036f]', '', 'g'), 'œ', 'oe'), '[^a-z0-9]+', ' ', 'g'))),
                  btrim(regexp_replace(replace(regexp_replace(lower(normalize(e.nom, NFD)), '[\u0300-\u036f]', '', 'g'), 'œ', 'oe'), '[^a-z0-9]+', ' ', 'g'))) as cle,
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
select '1. Doublons supprimés' as action, count(*)::text as mouvements from public.exercices_fusions
union all
select '2. Doublons restants', count(*)::text from g where id <> garde_id
union all
select action, mouvements from reste
order by 1, 2;
