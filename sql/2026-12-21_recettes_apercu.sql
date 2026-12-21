-- ============================================================================
-- APEX APP — Aperçu des recettes actuelles (21 décembre 2026)
-- LECTURE SEULE : ne modifie rien. À coller dans Supabase → SQL Editor → Run.
-- Résultat : une seule case (texte JSON) à copier entièrement et à donner à Claude.
-- Sert à préparer le chantier Recettes (portions, cru / cuit, liste de courses).
-- ============================================================================

select jsonb_build_object(
  'colonnes_recettes', (
    select jsonb_agg(column_name || ' : ' || data_type order by ordinal_position)
    from information_schema.columns
    where table_schema = 'public' and table_name = 'recettes'),
  'colonnes_aliments', (
    select jsonb_agg(column_name || ' : ' || data_type order by ordinal_position)
    from information_schema.columns
    where table_schema = 'public' and table_name = 'aliments_bdd'),
  'regles_recettes', (
    select jsonb_agg(policyname || ' | ' || cmd || ' | ' || coalesce(qual, '') || ' | ' || coalesce(with_check, ''))
    from pg_policies where schemaname = 'public' and tablename = 'recettes'),
  'categories_aliments', (
    select jsonb_agg(distinct categorie) from public.aliments_bdd where actif),
  'recettes', (
    select jsonb_agg(to_jsonb(r) order by r.position) from public.recettes r)
) as apercu;
