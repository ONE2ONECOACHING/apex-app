-- ============================================================================
-- APEX APP — Recettes : une seule unité par aliment (21 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- Règle de Benjamin : liquide = ml, ce qui se compte = pièces / tranches,
-- le reste = g. Sinon la liste de courses affiche deux lignes pour le même
-- produit (« Crème fraîche légère 30 g » et « … 80 ml »).
--   • crème fraîche, béchamel, vinaigrette, sirops, laits, huiles, sauce soja
--     notés en g → ml (le poids d'origine est gardé dans « g » : calories
--     inchangées ; sirops : 1 ml ≈ 1,33 g, huiles : 1 ml ≈ 0,92 g) ;
--   • jambon blanc noté en g → tranches (1 tranche ≈ 40 g, poids gardé).
-- Toutes les recettes (anciennes, lot de 40, et celles modifiées depuis).
-- Transaction, relançable sans risque (ne touche que ce qui reste en g).
-- ============================================================================

begin;

with liquides(nom, densite) as (values
  ('Crème fraîche légère 15%', 1.0), ('Crème fraîche 30%', 1.0), ('Béchamel', 1.0),
  ('Vinaigrette classique', 1.0), ('Lait demi-écrémé', 1.0), ('Lait écrémé', 1.0), ('Lait entier', 1.0),
  ('Lait de coco', 1.0), ('Lait de coco allégé', 1.0), ('Sauce soja', 1.0),
  ('Sirop d''érable', 1.33), ('Sirop d''agave', 1.33),
  ('Huile d''olive', 0.92), ('Huile de colza', 0.92), ('Huile de tournesol', 0.92),
  ('Huile de sésame', 0.92), ('Huile de coco', 0.92)
),
a_corriger as (
  select r.id,
         jsonb_agg(
           case
             when i->>'unite' = 'g' and l.nom is not null then
               i || jsonb_build_object('unite', 'ml',
                                       'quantite', round((i->>'quantite')::numeric / l.densite),
                                       'g', (i->>'quantite')::numeric)
             when i->>'unite' = 'g' and a.nom = 'Jambon blanc cuit' then
               i || jsonb_build_object('unite', 'tranches',
                                       'quantite', greatest(1, round((i->>'quantite')::numeric / 40)),
                                       'g', (i->>'quantite')::numeric)
             else i
           end order by n) as ingredients
  from public.recettes r
  cross join lateral jsonb_array_elements(r.ingredients) with ordinality as e(i, n)
  left join public.aliments_bdd a on a.id::text = i->>'aliment_id'
  left join liquides l on l.nom = a.nom
  group by r.id
  having bool_or(i->>'unite' = 'g' and (l.nom is not null or a.nom = 'Jambon blanc cuit'))
)
update public.recettes r set ingredients = c.ingredients
from a_corriger c where c.id = r.id;

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : aucune ligne (chaque aliment n'a plus qu'une unité dans les recettes,
-- à part pièce / pièces, tranche / tranches, gousse / gousses, qui s'additionnent).
select a.nom as aliment, string_agg(distinct i->>'unite', ' + ') as unites
from public.recettes r
cross join lateral jsonb_array_elements(r.ingredients) i
join public.aliments_bdd a on a.id::text = i->>'aliment_id'
group by a.nom
having count(distinct regexp_replace(i->>'unite', 's$', '')) > 1;
