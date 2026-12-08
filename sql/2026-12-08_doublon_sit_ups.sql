-- ============================================================================
-- APEX APP — Doublon « sit ups with band (ou pas) » (8 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Deux mouvements du même nom avec deux vidéos : Benjamin garde la vidéo
-- UndiH1lTKn0. Tout ce qui utilise l'autre (programmes, modèles, historique)
-- passe sur le mouvement gardé, puis l'autre (oORT8JkP9PU) est supprimé.
-- Copie dans exercices_fusions, comme sql/2026-12-08_doublons_mouvements.sql.
-- Transaction, relançable sans risque.
-- ============================================================================

begin;

do $$
declare
  v_garde uuid;
  v_ancien uuid;
  f record;
  ids jsonb;
  traces jsonb := '{}';
begin
  select id into v_garde from public.exercices_bdd
  where lower(btrim(nom)) = 'sit ups with band (ou pas)' and youtube_url like '%UndiH1lTKn0%';
  select id into v_ancien from public.exercices_bdd
  where lower(btrim(nom)) = 'sit ups with band (ou pas)' and youtube_url like '%oORT8JkP9PU%';
  if v_ancien is null then return; end if;   -- déjà fait
  if v_garde is null then raise exception 'Mouvement à garder introuvable : rien n''est modifié'; end if;

  for f in
    select c.conrelid::regclass::text as tbl, a.attname::text as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.exercices_bdd'::regclass
  loop
    execute format('with u as (update %s t set %I = $1 where %I = $2 returning to_jsonb(t) ->> ''id'' as id)
                    select jsonb_agg(id) from u', f.tbl, f.col, f.col)
      into ids using v_garde, v_ancien;
    if ids is not null then traces := traces || jsonb_build_object(f.tbl || '.' || f.col, ids); end if;
  end loop;

  insert into public.exercices_fusions (ancien_id, garde_id, ancien, liens)
  select e.id, v_garde, to_jsonb(e), traces from public.exercices_bdd e where e.id = v_ancien;
  delete from public.exercices_bdd where id = v_ancien;
end $$;

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : une seule ligne, avec la vidéo UndiH1lTKn0.
select nom, youtube_url from public.exercices_bdd
where lower(btrim(nom)) = 'sit ups with band (ou pas)';
