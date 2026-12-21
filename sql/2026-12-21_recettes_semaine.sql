-- ============================================================================
-- APEX APP — Recettes : portions, pesée crue / cuite, « Ma semaine » (21 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- 1. aliments_bdd.rendement_cuisson = poids cuit / poids cru (riz blanc cru 2,7 ;
--    blanc de poulet cru 0,7…), tiré des paires cru / cuit de la base. Sert au
--    bouton « pesée cuite » des recettes.
-- 2. 18 aliments ajoutés pour les recettes (câpres, béchamel, croûtons…).
-- 3. recettes : portions_base (nombre de portions que donnent les ingrédients),
--    les coachs lisent toutes les recettes et peuvent les créer / modifier.
-- 4. Les 26 recettes existantes : chaque ingrédient relié à un aliment de la
--    base (aliment_id, rayon, rendement), aliments à cuire en poids CRU, calories
--    et macros recalculées depuis la base. Seulement les recettes pas encore
--    reliées (une recette modifiée ensuite dans l'app n'est jamais écrasée).
-- 5. Table recettes_semaine : recettes choisies par le client pour sa semaine
--    (portions, calories d'une portion). Privée : seul le client la voit et la
--    modifie (choix de Benjamin, ni les coachs ni les gérants).
-- Transaction, relançable sans risque.
-- ============================================================================

begin;

-- ── 1. Rendement à la cuisson ───────────────────────────────────────────────
alter table public.aliments_bdd add column if not exists rendement_cuisson numeric;
alter table public.aliments_bdd drop constraint if exists aliments_bdd_rendement_check;
alter table public.aliments_bdd add constraint aliments_bdd_rendement_check
  check (rendement_cuisson is null or rendement_cuisson between 0.3 and 6);

update public.aliments_bdd a set rendement_cuisson = v.r
from (values
  ('Riz blanc cru', 2.7),
  ('Riz basmati cru', 2.6),
  ('Riz complet cru', 2.9),
  ('Pâtes crues', 2.7),
  ('Pâtes complètes crues', 2.5),
  ('Quinoa cru', 3.1),
  ('Boulgour cru', 4.1),
  ('Semoule crue', 3.0),
  ('Polenta crue (semoule de maïs)', 4.8),
  ('Sarrasin cru', 3.7),
  ('Lentilles vertes crues', 2.8),
  ('Lentilles corail crues', 3.1),
  ('Pois chiches secs crus', 2.1),
  ('Haricots rouges secs crus', 2.9),
  ('Haricots blancs secs crus', 2.8),
  ('Blanc de poulet cru', 0.7),
  ('Escalope de dinde crue', 0.7),
  ('Steak de dinde haché cru', 0.8),
  ('Steak haché 5% MG cru', 0.83),
  ('Steak haché 10% MG cru', 0.8),
  ('Steak haché 15% MG cru', 0.78),
  ('Bavette de bœuf crue', 0.75),
  ('Bœuf, entrecôte crue', 0.75),
  ('Bœuf, filet cru', 0.75),
  ('Bœuf, rumsteak cru', 0.75),
  ('Veau, escalope crue', 0.75),
  ('Porc, filet cru', 0.75),
  ('Porc, côtelette crue', 0.75),
  ('Agneau, gigot cru', 0.75),
  ('Canard (magret, sans peau) cru', 0.75),
  ('Canard (aiguillettes) cru', 0.75),
  ('Cabillaud cru', 0.78),
  ('Saumon, filet cru', 0.9),
  ('Thon frais cru', 0.8),
  ('Maquereau filet cru', 0.8)
) as v(nom, r)
where a.nom = v.nom and a.rendement_cuisson is distinct from v.r;

-- ── 2. Aliments ajoutés (seulement s'ils n'existent pas déjà) ───────────────
insert into public.aliments_bdd (nom, categorie, mode, calories, proteines, glucides, lipides, fibres)
select v.nom, v.categorie, v.mode, v.calories, v.proteines, v.glucides, v.lipides, v.fibres
from (values
  ('Mayonnaise allégée', 'condiment', null, 300, 1, 7, 30, 0),
  ('Croûtons', 'feculent', null, 410, 11, 68, 10, 3),
  ('Sauce César', 'condiment', null, 450, 2, 5, 47, 0),
  ('Haricots noirs en conserve égouttés', 'legumineuse', null, 91, 6, 11, 0.5, 7),
  ('Salsa tomate', 'condiment', null, 35, 1, 6, 0.3, 1.5),
  ('Pâte de curry', 'condiment', null, 150, 2, 12, 10, 4),
  ('Câpres', 'condiment', null, 23, 2.4, 1.7, 0.9, 3),
  ('Gingembre frais', 'legume', null, 80, 1.8, 16, 0.8, 2),
  ('Huile de sésame', 'huile', null, 900, 0, 0, 100, 0),
  ('Pignons de pin', 'oleagineux', null, 673, 14, 4, 68, 4),
  ('Échalote crue', 'legume', null, 72, 2.5, 15, 0.1, 3),
  ('Feuilles de lasagnes crues', 'feculent', null, 355, 12.5, 70, 1.5, 3),
  ('Béchamel', 'condiment', null, 110, 3.5, 9, 6.5, 0),
  ('Lait de coco allégé', 'condiment', null, 75, 0.8, 2.5, 7, 0),
  ('Courgettes crues', 'legume', null, 17, 1.2, 2.2, 0.3, 1),
  ('Petite tortilla de blé (1 galette ≈ 40 g)', 'feculent', 'unit', 124, 3.4, 20, 3.2, 1),
  ('Fromage frais ail et fines herbes (type Boursin, St Môret)', 'laitier', null, 225, 7, 3, 20, 0),
  ('Sauce piquante (type Tabasco, sriracha)', 'condiment', null, 90, 2, 18, 1, 1)
) as v(nom, categorie, mode, calories, proteines, glucides, lipides, fibres)
where not exists (select 1 from public.aliments_bdd a where a.nom = v.nom);

-- ── 3. Recettes : portions de base et droits des coachs ─────────────────────
alter table public.recettes add column if not exists portions_base integer not null default 1;
alter table public.recettes drop constraint if exists recettes_portions_base_check;
alter table public.recettes add constraint recettes_portions_base_check check (portions_base between 1 and 50);

drop policy if exists recettes_coachs_lecture on public.recettes;
create policy recettes_coachs_lecture on public.recettes
  for select to authenticated using (public.is_coach());
drop policy if exists recettes_coachs_ajout on public.recettes;
create policy recettes_coachs_ajout on public.recettes
  for insert to authenticated with check (public.is_coach());
drop policy if exists recettes_coachs_modif on public.recettes;
create policy recettes_coachs_modif on public.recettes
  for update to authenticated using (public.is_coach()) with check (public.is_coach());
drop policy if exists recettes_coachs_suppr on public.recettes;
create policy recettes_coachs_suppr on public.recettes
  for delete to authenticated using (public.is_coach());

-- ── 4. Ingrédients des recettes existantes reliés aux aliments ──────────────
-- Fonction provisoire, supprimée juste après.
-- Ingrédient = { nom, quantite, unite, g (poids si l'unité n'est pas g / ml),
--                aliment_id, rayon (catégorie de l'aliment), rendement }
create or replace function public._recette_ing(p_nom text, p_q numeric, p_unite text, p_g numeric, p_aliment text, p_rayon text)
returns jsonb language sql as $f$
  select jsonb_strip_nulls(jsonb_build_object('nom', p_nom, 'quantite', p_q, 'unite', p_unite, 'g', p_g))
      || coalesce((select jsonb_strip_nulls(jsonb_build_object('aliment_id', a.id, 'rayon', a.categorie, 'rendement', a.rendement_cuisson))
                   from public.aliments_bdd a where a.nom = p_aliment and a.actif is not false limit 1),
                  case when p_aliment is null then jsonb_build_object('rayon', p_rayon)
                       else jsonb_build_object('introuvable', p_aliment) end);
$f$;

update public.recettes set
  portions_base = 1,
  base_kcal = 483, base_proteines = 37, base_glucides = 46, base_lipides = 16,
  ingredients = jsonb_build_array(
    public._recette_ing('Bagel', 1, 'pièce', null, 'Bagel nature (1 pièce ≈ 85 g)', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Blanc de poulet', 60, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Salade verte', 30, 'g', null, 'Salade verte (laitue)', null),
    public._recette_ing('Tomate', 50, 'g', null, 'Tomates', null),
    public._recette_ing('Mayonnaise allégée', 10, 'g', null, 'Mayonnaise allégée', null))
where nom = 'Bagel œufs & poulet' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 671, base_proteines = 41, base_glucides = 53, base_lipides = 32,
  ingredients = jsonb_build_array(
    public._recette_ing('English muffins', 2, 'pièces', null, 'English muffin (1 pièce ≈ 60 g)', null),
    public._recette_ing('Bacon', 3, 'tranches', null, 'Bacon 1 tranche', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Cheddar', 25, 'g', null, 'Cheddar', null),
    public._recette_ing('Salade verte', 30, 'g', null, 'Salade verte (laitue)', null))
where nom = 'English muffin bacon & œufs' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 498, base_proteines = 36, base_glucides = 34, base_lipides = 23,
  ingredients = jsonb_build_array(
    public._recette_ing('Grande tortilla de blé', 1, 'pièce', null, 'Wrap / tortilla de blé (1 galette ≈ 60 g)', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Blanc de dinde (tranches)', 80, 'g', null, 'Blanc de dinde (tranches)', null),
    public._recette_ing('Pousses d''épinards', 40, 'g', null, 'Pousses d''épinards crues', null),
    public._recette_ing('Avocat', 0.25, 'pièce', 40, 'Avocat', null),
    public._recette_ing('Sauce piquante', 5, 'g', null, 'Sauce piquante (type Tabasco, sriracha)', null))
where nom = 'Wrap œuf & dinde' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 441, base_proteines = 30, base_glucides = 41, base_lipides = 16,
  ingredients = jsonb_build_array(
    public._recette_ing('Pain complet', 2, 'tranches', null, 'Pain complet 1 tranche', null),
    public._recette_ing('Avocat mûr', 0.5, 'pièce', 75, 'Avocat', null),
    public._recette_ing('Blanc de poulet', 85, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Citron', 0.5, 'pièce', 50, 'Citron', null),
    public._recette_ing('Tomate', 50, 'g', null, 'Tomates', null),
    public._recette_ing('Flocons de piment', 1, 'pincée', null, null, 'epices'))
where nom = 'Avocado toast & poulet' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 429, base_proteines = 14, base_glucides = 50, base_lipides = 19,
  ingredients = jsonb_build_array(
    public._recette_ing('Pain complet', 2, 'tranches', null, 'Pain complet 1 tranche', null),
    public._recette_ing('Chèvre frais', 40, 'g', null, 'Chèvre frais', null),
    public._recette_ing('Miel', 15, 'g', null, 'Miel', null),
    public._recette_ing('Cerneaux de noix', 15, 'g', null, 'Noix', null),
    public._recette_ing('Roquette', 20, 'g', null, 'Roquette', null))
where nom = 'Toast chèvre & miel' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 314, base_proteines = 21, base_glucides = 25, base_lipides = 14,
  ingredients = jsonb_build_array(
    public._recette_ing('Petite tortilla de blé', 1, 'pièce', null, 'Petite tortilla de blé (1 galette ≈ 40 g)', null),
    public._recette_ing('Jambon blanc', 2, 'tranches', 80, 'Jambon blanc cuit', null),
    public._recette_ing('Fromage frais (type St Môret)', 40, 'g', null, 'Fromage frais ail et fines herbes (type Boursin, St Môret)', null),
    public._recette_ing('Concombre', 40, 'g', null, 'Concombre', null),
    public._recette_ing('Poivron rouge', 30, 'g', null, 'Poivron rouge', null))
where nom = 'Roulés jambon & fromage' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 350, base_proteines = 26, base_glucides = 29, base_lipides = 14,
  ingredients = jsonb_build_array(
    public._recette_ing('Lait d''amande sans sucre', 200, 'ml', null, 'Boisson amande sans sucre (lait d''amande)', null),
    public._recette_ing('Banane', 1, 'pièce', null, 'Banane 1 moyenne', null),
    public._recette_ing('Beurre de cacahuète', 15, 'g', null, 'Beurre de cacahuète', null),
    public._recette_ing('Whey', 25, 'g', null, 'Whey protéine concentrate', null),
    public._recette_ing('Graines de chia', 5, 'g', null, 'Graines de chia', null))
where nom = 'Smoothie protéiné' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 541, base_proteines = 20, base_glucides = 68, base_lipides = 20,
  ingredients = jsonb_build_array(
    public._recette_ing('Flocons d''avoine', 60, 'g', null, 'Flocons d''avoine', null),
    public._recette_ing('Lait demi-écrémé', 150, 'ml', null, 'Lait demi-écrémé', null),
    public._recette_ing('Beurre de cacahuète', 20, 'g', null, 'Beurre de cacahuète', null),
    public._recette_ing('Banane', 0.5, 'pièce', null, 'Banane 1 moyenne', null),
    public._recette_ing('Miel', 10, 'g', null, 'Miel', null),
    public._recette_ing('Graines de chia', 10, 'g', null, 'Graines de chia', null))
where nom = 'Overnight oats banane & cacahuète' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 706, base_proteines = 34, base_glucides = 78, base_lipides = 26,
  ingredients = jsonb_build_array(
    public._recette_ing('Farine d''avoine', 80, 'g', null, 'Farine d''avoine', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Lait demi-écrémé', 150, 'ml', null, 'Lait demi-écrémé', null),
    public._recette_ing('Fromage blanc 0%', 80, 'g', null, 'Fromage blanc 0%', null),
    public._recette_ing('Beurre', 10, 'g', null, 'Beurre', null),
    public._recette_ing('Sirop d''érable', 20, 'ml', 26, 'Sirop d''érable', null),
    public._recette_ing('Fruits rouges', 50, 'g', null, 'Fruits rouges (mix)', null))
where nom = 'Pancakes protéinés' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 2,
  base_kcal = 556, base_proteines = 31, base_glucides = 53, base_lipides = 24,
  ingredients = jsonb_build_array(
    public._recette_ing('Flocons d''avoine', 100, 'g', null, 'Flocons d''avoine', null),
    public._recette_ing('Whey', 40, 'g', null, 'Whey protéine concentrate', null),
    public._recette_ing('Beurre de cacahuète', 40, 'g', null, 'Beurre de cacahuète', null),
    public._recette_ing('Miel', 30, 'g', null, 'Miel', null),
    public._recette_ing('Œuf', 1, 'pièce', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Pépites de chocolat noir', 30, 'g', null, 'Chocolat noir 70%', null))
where nom = 'Cookies protéinés (lot)' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 635, base_proteines = 52, base_glucides = 9, base_lipides = 42,
  ingredients = jsonb_build_array(
    public._recette_ing('Blanc de poulet', 170, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Feta', 60, 'g', null, 'Feta', null),
    public._recette_ing('Concombre', 100, 'g', null, 'Concombre', null),
    public._recette_ing('Tomates cerises', 100, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Olives noires', 40, 'g', null, 'Olives noires (en saumure)', null),
    public._recette_ing('Huile d''olive', 20, 'ml', 18, 'Huile d''olive', null),
    public._recette_ing('Citron', 0.5, 'pièce', 50, 'Citron', null),
    public._recette_ing('Origan séché', 1, 'c.à.c.', null, null, 'epices'))
where nom = 'Salade grecque & poulet' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 699, base_proteines = 53, base_glucides = 31, base_lipides = 38,
  ingredients = jsonb_build_array(
    public._recette_ing('Filet de saumon', 165, 'g', null, 'Saumon, filet cru', null),
    public._recette_ing('Lentilles cuites', 150, 'g', null, 'Lentilles cuites', null),
    public._recette_ing('Pousses d''épinards', 50, 'g', null, 'Pousses d''épinards crues', null),
    public._recette_ing('Tomates cerises', 100, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Graines de courge', 15, 'g', null, 'Graines de courge', null),
    public._recette_ing('Vinaigrette', 15, 'ml', 15, 'Vinaigrette classique', null))
where nom = 'Salade lentilles & saumon' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 528, base_proteines = 38, base_glucides = 17, base_lipides = 32,
  ingredients = jsonb_build_array(
    public._recette_ing('Crevettes cuites décortiquées', 150, 'g', null, 'Crevettes cuites', null),
    public._recette_ing('Avocat', 1, 'pièce', 150, 'Avocat', null),
    public._recette_ing('Salade verte', 60, 'g', null, 'Salade verte (laitue)', null),
    public._recette_ing('Tomates cerises', 80, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Maïs en conserve', 50, 'g', null, 'Maïs en conserve', null),
    public._recette_ing('Vinaigrette', 15, 'ml', 15, 'Vinaigrette classique', null))
where nom = 'Salade crevettes & avocat' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 577, base_proteines = 61, base_glucides = 26, base_lipides = 25,
  ingredients = jsonb_build_array(
    public._recette_ing('Blanc de poulet', 200, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Laitue romaine', 80, 'g', null, 'Salade verte (laitue)', null),
    public._recette_ing('Parmesan', 20, 'g', null, 'Parmesan', null),
    public._recette_ing('Croûtons', 30, 'g', null, 'Croûtons', null),
    public._recette_ing('Sauce César', 25, 'g', null, 'Sauce César', null),
    public._recette_ing('Citron', 0.5, 'pièce', 50, 'Citron', null))
where nom = 'Salade César poulet' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 977, base_proteines = 49, base_glucides = 140, base_lipides = 21,
  ingredients = jsonb_build_array(
    public._recette_ing('Riz basmati', 150, 'g', null, 'Riz basmati cru', null),
    public._recette_ing('Bœuf haché 5%', 100, 'g', null, 'Steak haché 5% MG cru', null),
    public._recette_ing('Haricots noirs en conserve', 100, 'g', null, 'Haricots noirs en conserve égouttés', null),
    public._recette_ing('Maïs en conserve', 60, 'g', null, 'Maïs en conserve', null),
    public._recette_ing('Cheddar râpé', 30, 'g', null, 'Cheddar', null),
    public._recette_ing('Crème fraîche légère', 30, 'g', null, 'Crème fraîche légère 15%', null),
    public._recette_ing('Salsa tomate', 30, 'g', null, 'Salsa tomate', null),
    public._recette_ing('Épices mexicaines (cumin, paprika)', 1, 'c.à.c.', null, null, 'epices'))
where nom = 'Bowl mexicain au riz' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 564, base_proteines = 56, base_glucides = 57, base_lipides = 12,
  ingredients = jsonb_build_array(
    public._recette_ing('Blanc de poulet', 180, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Pousses d''épinards', 60, 'g', null, 'Pousses d''épinards crues', null),
    public._recette_ing('Chèvre (bûche)', 30, 'g', null, 'Bûche de chèvre', null),
    public._recette_ing('Riz', 70, 'g', null, 'Riz blanc cru', null),
    public._recette_ing('Ail', 1, 'gousse', 5, 'Ail', null),
    public._recette_ing('Herbes de Provence', 1, 'c.à.c.', null, null, 'epices'))
where nom = 'Poulet farci aux épinards' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 589, base_proteines = 45, base_glucides = 66, base_lipides = 16,
  ingredients = jsonb_build_array(
    public._recette_ing('Blanc de poulet', 150, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Lait de coco allégé', 150, 'ml', 150, 'Lait de coco allégé', null),
    public._recette_ing('Riz basmati', 70, 'g', null, 'Riz basmati cru', null),
    public._recette_ing('Tomates concassées', 80, 'g', null, 'Tomates pelées en conserve', null),
    public._recette_ing('Oignon', 50, 'g', null, 'Oignon cru', null),
    public._recette_ing('Pâte de curry jaune', 15, 'g', null, 'Pâte de curry', null),
    public._recette_ing('Coriandre fraîche', 10, 'g', null, null, 'legume'))
where nom = 'Curry de poulet' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 529, base_proteines = 40, base_glucides = 62, base_lipides = 13,
  ingredients = jsonb_build_array(
    public._recette_ing('Blanc de poulet', 130, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Courgettes', 150, 'g', null, 'Courgettes crues', null),
    public._recette_ing('Riz', 70, 'g', null, 'Riz blanc cru', null),
    public._recette_ing('Sauce soja', 15, 'ml', 15, 'Sauce soja', null),
    public._recette_ing('Ail', 2, 'gousses', 10, 'Ail', null),
    public._recette_ing('Gingembre frais', 5, 'g', null, 'Gingembre frais', null),
    public._recette_ing('Huile de sésame', 10, 'ml', 9, 'Huile de sésame', null))
where nom = 'Sauté de courgettes & poulet' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 568, base_proteines = 37, base_glucides = 61, base_lipides = 19,
  ingredients = jsonb_build_array(
    public._recette_ing('Cabillaud', 160, 'g', null, 'Cabillaud cru', null),
    public._recette_ing('Riz', 70, 'g', null, 'Riz blanc cru', null),
    public._recette_ing('Pesto basilic', 20, 'g', null, 'Pesto vert (basilic)', null),
    public._recette_ing('Tomates cerises', 80, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Pignons de pin', 10, 'g', null, 'Pignons de pin', null),
    public._recette_ing('Citron', 0.5, 'pièce', 50, 'Citron', null))
where nom = 'Poisson au riz & pesto' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 678, base_proteines = 49, base_glucides = 77, base_lipides = 17,
  ingredients = jsonb_build_array(
    public._recette_ing('Pâtes', 100, 'g', null, 'Pâtes crues', null),
    public._recette_ing('Thon au naturel', 140, 'g', null, 'Thon au naturel (égoutté)', null),
    public._recette_ing('Câpres', 20, 'g', null, 'Câpres', null),
    public._recette_ing('Tomates cerises', 100, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Huile d''olive', 15, 'ml', 14, 'Huile d''olive', null),
    public._recette_ing('Ail', 2, 'gousses', 10, 'Ail', null),
    public._recette_ing('Persil frais', 10, 'g', null, null, 'legume'))
where nom = 'Pâtes thon & câpres' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 742, base_proteines = 59, base_glucides = 69, base_lipides = 24,
  ingredients = jsonb_build_array(
    public._recette_ing('Pâtes courtes', 80, 'g', null, 'Pâtes crues', null),
    public._recette_ing('Blanc de poulet', 170, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Tomates cerises', 80, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Maïs en conserve', 60, 'g', null, 'Maïs en conserve', null),
    public._recette_ing('Basilic frais', 10, 'g', null, null, 'legume'),
    public._recette_ing('Huile d''olive', 15, 'ml', 14, 'Huile d''olive', null),
    public._recette_ing('Parmesan', 15, 'g', null, 'Parmesan', null))
where nom = 'Salade de pâtes & poulet' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 778, base_proteines = 35, base_glucides = 76, base_lipides = 36,
  ingredients = jsonb_build_array(
    public._recette_ing('Pâtes', 100, 'g', null, 'Pâtes crues', null),
    public._recette_ing('Pesto basilic', 30, 'g', null, 'Pesto vert (basilic)', null),
    public._recette_ing('Mozzarella', 80, 'g', null, 'Mozzarella', null),
    public._recette_ing('Tomates cerises', 80, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Parmesan', 15, 'g', null, 'Parmesan', null),
    public._recette_ing('Basilic frais', 8, 'g', null, null, 'legume'))
where nom = 'Pâtes pesto & mozzarella' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 724, base_proteines = 24, base_glucides = 89, base_lipides = 28,
  ingredients = jsonb_build_array(
    public._recette_ing('Gnocchis de pomme de terre', 250, 'g', null, 'Gnocchi de pomme de terre', null),
    public._recette_ing('Champignons de Paris', 150, 'g', null, 'Champignons de Paris crus', null),
    public._recette_ing('Crème fraîche légère', 80, 'ml', 80, 'Crème fraîche légère 15%', null),
    public._recette_ing('Parmesan', 20, 'g', null, 'Parmesan', null),
    public._recette_ing('Ail', 2, 'gousses', 10, 'Ail', null),
    public._recette_ing('Beurre', 10, 'g', null, 'Beurre', null),
    public._recette_ing('Persil frais', 8, 'g', null, null, 'legume'))
where nom = 'Gnocchis aux champignons' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 740, base_proteines = 40, base_glucides = 89, base_lipides = 23,
  ingredients = jsonb_build_array(
    public._recette_ing('Gnocchis de pomme de terre', 250, 'g', null, 'Gnocchi de pomme de terre', null),
    public._recette_ing('Filet de porc', 120, 'g', null, 'Porc, filet cru', null),
    public._recette_ing('Crème fraîche légère', 80, 'ml', 80, 'Crème fraîche légère 15%', null),
    public._recette_ing('Moutarde de Dijon', 20, 'g', null, 'Moutarde de Dijon', null),
    public._recette_ing('Échalote', 30, 'g', null, 'Échalote crue', null),
    public._recette_ing('Herbes de Provence', 1, 'c.à.c.', null, null, 'epices'))
where nom = 'Gnocchis porc & moutarde' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 1026, base_proteines = 70, base_glucides = 111, base_lipides = 32,
  ingredients = jsonb_build_array(
    public._recette_ing('Feuilles de lasagnes', 120, 'g', null, 'Feuilles de lasagnes crues', null),
    public._recette_ing('Bœuf haché 5%', 150, 'g', null, 'Steak haché 5% MG cru', null),
    public._recette_ing('Béchamel', 150, 'ml', 150, 'Béchamel', null),
    public._recette_ing('Sauce tomate', 100, 'g', null, 'Sauce tomate', null),
    public._recette_ing('Parmesan', 40, 'g', null, 'Parmesan', null),
    public._recette_ing('Oignon', 50, 'g', null, 'Oignon cru', null),
    public._recette_ing('Ail', 2, 'gousses', 10, 'Ail', null))
where nom = 'Lasagnes bolognaise' and not coalesce(ingredients::text like '%aliment_id%', false);

update public.recettes set
  portions_base = 1,
  base_kcal = 701, base_proteines = 54, base_glucides = 84, base_lipides = 16,
  ingredients = jsonb_build_array(
    public._recette_ing('Spaghetti', 100, 'g', null, 'Pâtes crues', null),
    public._recette_ing('Bœuf haché 5%', 150, 'g', null, 'Steak haché 5% MG cru', null),
    public._recette_ing('Sauce tomate', 100, 'g', null, 'Sauce tomate', null),
    public._recette_ing('Oignon', 50, 'g', null, 'Oignon cru', null),
    public._recette_ing('Ail', 2, 'gousses', 10, 'Ail', null),
    public._recette_ing('Parmesan', 20, 'g', null, 'Parmesan', null),
    public._recette_ing('Herbes italiennes', 1, 'c.à.c.', null, null, 'epices'))
where nom = 'Spaghetti bolognaise' and not coalesce(ingredients::text like '%aliment_id%', false);

-- Option + protéines : en poids cru (fusionnée avec le même ingrédient dans la liste de courses)
update public.recettes set protein_boost = '{"nom": "Blanc de poulet", "quantite": 70, "unite": "g", "kcal": 80, "proteines": 16.8, "glucides": 0.0, "lipides": 1.4, "rayon": "viande", "rendement": 0.7}'::jsonb
where protein_boost->>'nom' = 'Blanc de poulet grillé' and (protein_boost->>'quantite')::numeric = 50;
update public.recettes set protein_boost = '{"nom": "Blanc de poulet", "quantite": 115, "unite": "g", "kcal": 132, "proteines": 27.6, "glucides": 0.0, "lipides": 2.3, "rayon": "viande", "rendement": 0.7}'::jsonb
where protein_boost->>'nom' = 'Blanc de poulet grillé' and (protein_boost->>'quantite')::numeric = 80;
update public.recettes set protein_boost = '{"nom": "Whey", "quantite": 30, "unite": "g", "kcal": 120, "proteines": 22.5, "glucides": 2.4, "lipides": 2.1, "rayon": "complement"}'::jsonb
where protein_boost->>'nom' = 'Protéine en poudre (whey)' and (protein_boost->>'quantite')::numeric = 30;
update public.recettes set protein_boost = '{"nom": "Thon au naturel", "quantite": 80, "unite": "g", "kcal": 93, "proteines": 20.0, "glucides": 0.0, "lipides": 0.8, "rayon": "poisson"}'::jsonb
where protein_boost->>'nom' = 'Thon en boîte (naturel)' and (protein_boost->>'quantite')::numeric = 80;
update public.recettes set protein_boost = '{"nom": "Bœuf haché 5%", "quantite": 50, "unite": "g", "kcal": 62, "proteines": 10.5, "glucides": 0.0, "lipides": 2.5, "rayon": "viande", "rendement": 0.83}'::jsonb
where protein_boost->>'nom' = 'Bœuf haché 5%' and (protein_boost->>'quantite')::numeric = 50;

drop function public._recette_ing(text, numeric, text, numeric, text, text);

-- ── 5. « Ma semaine » du client ─────────────────────────────────────────────
create table if not exists public.recettes_semaine (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recette_id     uuid not null references public.recettes(id) on delete cascade,
  portions       integer not null default 1 check (portions between 1 and 30),
  kcal_portion   integer check (kcal_portion between 100 and 2000),   -- vide = portion de base
  plus_proteines boolean not null default false,
  ajoute_le      timestamptz not null default now(),
  unique (client_id, recette_id)
);

alter table public.recettes_semaine enable row level security;
drop policy if exists recettes_semaine_client on public.recettes_semaine;
create policy recettes_semaine_client on public.recettes_semaine
  for all to authenticated
  using (client_id = auth.uid())
  with check (client_id = auth.uid());

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : rendements 35, aliments ajoutés 18, recettes reliées 26 / 26,
-- ingrédients sans aliment 11 (épices et herbes), aliment introuvable 0,
-- règles recettes_semaine 1, recettes_semaine pour un coach : 0 (privée).
select 'rendements posés' as quoi, count(*)::text as resultat from public.aliments_bdd where rendement_cuisson is not null
union all
select 'aliments ajoutés', count(*)::text from public.aliments_bdd where nom in ('Mayonnaise allégée', 'Croûtons', 'Sauce César', 'Haricots noirs en conserve égouttés', 'Salsa tomate', 'Pâte de curry', 'Câpres', 'Gingembre frais', 'Huile de sésame', 'Pignons de pin', 'Échalote crue', 'Feuilles de lasagnes crues', 'Béchamel', 'Lait de coco allégé', 'Courgettes crues', 'Petite tortilla de blé (1 galette ≈ 40 g)', 'Fromage frais ail et fines herbes (type Boursin, St Môret)', 'Sauce piquante (type Tabasco, sriracha)')
union all
select 'recettes reliées', count(*) filter (where ingredients::text like '%aliment_id%') || ' / ' || count(*) from public.recettes
union all
select 'ingrédients sans aliment (épices, herbes)', count(*)::text
from public.recettes r, jsonb_array_elements(r.ingredients) i
where r.ingredients::text like '%aliment_id%' and not i ? 'aliment_id' and not i ? 'introuvable'
union all
select 'aliment introuvable', count(*)::text
from public.recettes r, jsonb_array_elements(r.ingredients) i
where i ? 'introuvable'
union all
select 'règles recettes_semaine', count(*)::text from pg_policies where tablename = 'recettes_semaine';
