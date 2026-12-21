-- ============================================================================
-- APEX APP — Liste des aliments actifs (21 décembre 2026)
-- LECTURE SEULE : ne modifie rien. Résultat : une case JSON à copier (Export ›
-- Copy as JSON). Sert à relier les ingrédients des recettes à la base d'aliments.
-- ============================================================================

select jsonb_agg(jsonb_build_array(nom, categorie, mode, calories, proteines, glucides, lipides) order by categorie, nom) as aliments
from public.aliments_bdd
where actif;
