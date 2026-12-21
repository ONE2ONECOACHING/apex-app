-- ============================================================================
-- APEX APP — Lot de 40 nouvelles recettes (21 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run. À lancer APRÈS 2026-12-21_recettes_semaine.sql.
--
-- Recettes rédigées par Claude à partir de la base d'aliments, ajoutées MASQUÉES
-- (actif = false) : les clients ne les voient pas tant qu'un coach ne les a pas
-- relues et rendues visibles (Bibliothèque › Recettes, colonne « Visible »).
-- Calories et macros calculées depuis la base ; aliments à cuire en poids cru ;
-- recettes « batch » pour plusieurs portions (portions_base).
-- Ajoute aussi l'aliment « Pain à burger ». N'ajoute que les recettes dont le nom
-- n'existe pas encore. Transaction, relançable sans risque.
-- ============================================================================

begin;

insert into public.aliments_bdd (nom, categorie, mode, calories, proteines, glucides, lipides, fibres)
select v.nom, v.categorie, v.mode, v.calories, v.proteines, v.glucides, v.lipides, v.fibres
from (values
  ('Pain à burger (1 pièce ≈ 75 g)', 'feculent', 'unit', 210, 7, 38, 3.5, 2)
) as v(nom, categorie, mode, calories, proteines, glucides, lipides, fibres)
where not exists (select 1 from public.aliments_bdd a where a.nom = v.nom);

-- Fonction provisoire, supprimée à la fin
create or replace function public._recette_ing(p_nom text, p_q numeric, p_unite text, p_g numeric, p_aliment text, p_rayon text)
returns jsonb language sql as $f$
  select jsonb_strip_nulls(jsonb_build_object('nom', p_nom, 'quantite', p_q, 'unite', p_unite, 'g', p_g))
      || coalesce((select jsonb_strip_nulls(jsonb_build_object('aliment_id', a.id, 'rayon', a.categorie, 'rendement', a.rendement_cuisson))
                   from public.aliments_bdd a where a.nom = p_aliment and a.actif is not false limit 1),
                  case when p_aliment is null then jsonb_build_object('rayon', p_rayon)
                       else jsonb_build_object('introuvable', p_aliment) end);
$f$;

create or replace function public._recette_boost(p_nom text, p_aliment text, p_q numeric)
returns jsonb language sql as $f$
  select jsonb_strip_nulls(jsonb_build_object('nom', p_nom, 'quantite', p_q, 'unite', 'g',
           'kcal', round(a.calories * p_q / 100), 'proteines', round(a.proteines * p_q / 100, 1),
           'glucides', round(a.glucides * p_q / 100, 1), 'lipides', round(a.lipides * p_q / 100, 1),
           'aliment_id', a.id, 'rayon', a.categorie, 'rendement', a.rendement_cuisson))
  from public.aliments_bdd a where a.nom = p_aliment and a.actif is not false limit 1;
$f$;

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Bowl skyr, fruits rouges & granola', 'petit_dej_sucre', 1, 331, 26, 42, 6,
  jsonb_build_array(
    public._recette_ing('Skyr', 200, 'g', null, 'Skyr', null),
    public._recette_ing('Fruits rouges', 100, 'g', null, 'Fruits rouges (mix)', null),
    public._recette_ing('Granola', 30, 'g', null, 'Granola', null),
    public._recette_ing('Miel', 10, 'g', null, 'Miel', null)),
  '1. Verser le skyr dans un bol.
2. Ajouter les fruits rouges (décongelés la veille au frigo s''ils sont surgelés).
3. Parsemer de granola et ajouter le miel au moment de manger.',
  public._recette_boost('Whey', 'Whey protéine concentrate', 30), false, 100
where not exists (select 1 from public.recettes where nom = 'Bowl skyr, fruits rouges & granola');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Porridge pomme & cannelle', 'petit_dej_sucre', 1, 495, 31, 68, 10,
  jsonb_build_array(
    public._recette_ing('Flocons d''avoine', 60, 'g', null, 'Flocons d''avoine', null),
    public._recette_ing('Lait demi-écrémé', 250, 'ml', null, 'Lait demi-écrémé', null),
    public._recette_ing('Pomme', 1, 'pièce', null, 'Pomme 1 moyenne', null),
    public._recette_ing('Whey (vanille ou neutre)', 20, 'g', null, 'Whey protéine concentrate', null),
    public._recette_ing('Cannelle', 1, 'c.à.c.', null, null, 'epices')),
  '1. Faire chauffer le lait et les flocons à feu doux 4 à 5 min en remuant.
2. Hors du feu, ajouter la whey et bien mélanger.
3. Couper la pomme en dés, la poser sur le porridge et saupoudrer de cannelle.',
  public._recette_boost('Whey', 'Whey protéine concentrate', 30), false, 101
where not exists (select 1 from public.recettes where nom = 'Porridge pomme & cannelle');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Pain perdu protéiné', 'petit_dej_sucre', 1, 517, 35, 56, 16,
  jsonb_build_array(
    public._recette_ing('Pain de mie complet', 3, 'tranches', null, 'Pain de mie complet (1 tranche ≈ 25 g)', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Lait demi-écrémé', 80, 'ml', null, 'Lait demi-écrémé', null),
    public._recette_ing('Whey (vanille)', 15, 'g', null, 'Whey protéine concentrate', null),
    public._recette_ing('Sirop d''érable', 15, 'ml', 20, 'Sirop d''érable', null),
    public._recette_ing('Fraises', 100, 'g', null, 'Fraises', null)),
  '1. Battre les œufs avec le lait et la whey.
2. Tremper les tranches de pain des deux côtés.
3. Cuire dans une poêle antiadhésive 2 min de chaque côté.
4. Servir avec les fraises et le sirop d''érable.',
  null, false, 102
where not exists (select 1 from public.recettes where nom = 'Pain perdu protéiné');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Yaourt grec, banane & beurre de cacahuète', 'petit_dej_sucre', 1, 420, 28, 54, 10,
  jsonb_build_array(
    public._recette_ing('Yaourt grec 0%', 200, 'g', null, 'Yaourt grec 0%', null),
    public._recette_ing('Banane', 1, 'pièce', null, 'Banane 1 moyenne', null),
    public._recette_ing('Beurre de cacahuète', 15, 'g', null, 'Beurre de cacahuète', null),
    public._recette_ing('Flocons d''avoine', 30, 'g', null, 'Flocons d''avoine', null)),
  '1. Verser le yaourt dans un bol.
2. Ajouter la banane en rondelles et les flocons.
3. Finir avec le beurre de cacahuète.',
  public._recette_boost('Whey', 'Whey protéine concentrate', 30), false, 103
where not exists (select 1 from public.recettes where nom = 'Yaourt grec, banane & beurre de cacahuète');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Crêpes protéinées', 'petit_dej_sucre', 2, 387, 32, 40, 10,
  jsonb_build_array(
    public._recette_ing('Farine d''avoine', 80, 'g', null, 'Farine d''avoine', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Blancs d''œufs', 100, 'g', null, 'Blanc d''œuf liquide (brique)', null),
    public._recette_ing('Lait demi-écrémé', 200, 'ml', null, 'Lait demi-écrémé', null),
    public._recette_ing('Whey', 30, 'g', null, 'Whey protéine concentrate', null),
    public._recette_ing('Confiture', 30, 'g', null, 'Confiture', null)),
  '1. Mixer la farine, les œufs, les blancs, le lait et la whey (laisser reposer 10 min si possible).
2. Cuire les crêpes dans une poêle chaude légèrement huilée (essuyer au sopalin).
3. Garnir de confiture. Se conservent 3 jours au frigo.',
  public._recette_boost('Whey', 'Whey protéine concentrate', 30), false, 104
where not exists (select 1 from public.recettes where nom = 'Crêpes protéinées');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Omelette jambon-fromage & tartines', 'petit_dej_sale', 1, 649, 48, 41, 32,
  jsonb_build_array(
    public._recette_ing('Œufs', 3, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Jambon blanc', 2, 'tranches', 80, 'Jambon blanc cuit', null),
    public._recette_ing('Emmental râpé', 20, 'g', null, 'Emmental', null),
    public._recette_ing('Pain complet', 2, 'tranches', null, 'Pain complet 1 tranche', null),
    public._recette_ing('Tomates cerises', 100, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Huile d''olive', 5, 'ml', 5, 'Huile d''olive', null)),
  '1. Battre les œufs, saler, poivrer.
2. Verser dans la poêle huilée chaude, ajouter le jambon en morceaux et l''emmental.
3. Plier l''omelette quand elle est prise. Servir avec le pain grillé et les tomates.',
  null, false, 105
where not exists (select 1 from public.recettes where nom = 'Omelette jambon-fromage & tartines');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Toast saumon fumé & cottage', 'petit_dej_sale', 1, 417, 32, 41, 13,
  jsonb_build_array(
    public._recette_ing('Pain complet', 2, 'tranches', null, 'Pain complet 1 tranche', null),
    public._recette_ing('Cottage cheese', 100, 'g', null, 'Cottage cheese', null),
    public._recette_ing('Saumon fumé', 60, 'g', null, 'Saumon fumé', null),
    public._recette_ing('Concombre', 50, 'g', null, 'Concombre', null),
    public._recette_ing('Citron', 0.25, 'pièce', 25, 'Citron', null),
    public._recette_ing('Aneth ou ciboulette', 1, 'pincée', null, null, 'epices')),
  '1. Griller le pain.
2. Tartiner de cottage cheese, poser le saumon et le concombre en fines tranches.
3. Arroser d''un filet de citron, ajouter l''aneth et poivrer.',
  null, false, 106
where not exists (select 1 from public.recettes where nom = 'Toast saumon fumé & cottage');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Œufs brouillés, avocat & pain de seigle', 'petit_dej_sale', 1, 498, 32, 35, 23,
  jsonb_build_array(
    public._recette_ing('Pain de seigle', 2, 'tranches', null, 'Pain de seigle 1 tranche', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Blancs d''œufs', 100, 'g', null, 'Blanc d''œuf liquide (brique)', null),
    public._recette_ing('Avocat', 0.5, 'pièce', 75, 'Avocat', null),
    public._recette_ing('Pousses d''épinards', 30, 'g', null, 'Pousses d''épinards crues', null)),
  '1. Battre les œufs et les blancs, cuire à feu doux en remuant sans arrêt.
2. Griller le pain, écraser l''avocat dessus.
3. Ajouter les épinards et les œufs brouillés, saler, poivrer.',
  null, false, 107
where not exists (select 1 from public.recettes where nom = 'Œufs brouillés, avocat & pain de seigle');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Muffins aux œufs (12 muffins)', 'batch', 3, 375, 39, 6, 21,
  jsonb_build_array(
    public._recette_ing('Œufs', 8, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Blancs d''œufs', 200, 'g', null, 'Blanc d''œuf liquide (brique)', null),
    public._recette_ing('Poivron rouge', 100, 'g', null, 'Poivron rouge', null),
    public._recette_ing('Pousses d''épinards', 60, 'g', null, 'Pousses d''épinards crues', null),
    public._recette_ing('Jambon blanc', 120, 'g', null, 'Jambon blanc cuit', null),
    public._recette_ing('Emmental râpé', 60, 'g', null, 'Emmental', null),
    public._recette_ing('Oignon', 50, 'g', null, 'Oignon cru', null)),
  '1. Préchauffer le four à 180 °C.
2. Couper poivron, oignon, épinards et jambon en petits morceaux, les répartir dans 12 moules à muffins.
3. Battre les œufs et les blancs, saler, poivrer, verser dans les moules, parsemer d''emmental.
4. Cuire 20 à 25 min. 4 muffins = 1 portion. Se conservent 4 jours au frigo, se réchauffent 30 s au micro-ondes.',
  null, false, 108
where not exists (select 1 from public.recettes where nom = 'Muffins aux œufs (12 muffins)');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Salade poulet, quinoa & avocat', 'salade', 1, 639, 48, 48, 27,
  jsonb_build_array(
    public._recette_ing('Quinoa', 60, 'g', null, 'Quinoa cru', null),
    public._recette_ing('Blanc de poulet', 150, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Avocat', 0.5, 'pièce', 75, 'Avocat', null),
    public._recette_ing('Tomates cerises', 100, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Concombre', 80, 'g', null, 'Concombre', null),
    public._recette_ing('Huile d''olive', 10, 'ml', 9, 'Huile d''olive', null),
    public._recette_ing('Citron', 0.5, 'pièce', 50, 'Citron', null)),
  '1. Cuire le quinoa 12 min dans l''eau bouillante, égoutter et laisser refroidir.
2. Cuire le poulet à la poêle, le couper en lamelles.
3. Mélanger avec l''avocat, les tomates et le concombre en dés.
4. Assaisonner avec l''huile, le citron, sel et poivre.',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 109
where not exists (select 1 from public.recettes where nom = 'Salade poulet, quinoa & avocat');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Salade niçoise au thon', 'salade', 1, 589, 49, 43, 22,
  jsonb_build_array(
    public._recette_ing('Thon au naturel', 120, 'g', null, 'Thon au naturel (égoutté)', null),
    public._recette_ing('Œufs durs', 2, 'pièces', null, 'Œuf dur (1 pièce ≈ 50 g)', null),
    public._recette_ing('Pommes de terre', 200, 'g', null, 'Pomme de terre crue', null),
    public._recette_ing('Haricots verts', 100, 'g', null, 'Haricots verts cuits', null),
    public._recette_ing('Tomates', 100, 'g', null, 'Tomates', null),
    public._recette_ing('Olives noires', 20, 'g', null, 'Olives noires (en saumure)', null),
    public._recette_ing('Vinaigrette', 15, 'g', null, 'Vinaigrette classique', null)),
  '1. Cuire les pommes de terre 20 min à l''eau, les couper en morceaux.
2. Cuire les œufs 9 min, les écaler.
3. Disposer tous les ingrédients dans une assiette et ajouter la vinaigrette.',
  null, false, 110
where not exists (select 1 from public.recettes where nom = 'Salade niçoise au thon');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Taboulé au poulet', 'salade', 1, 550, 46, 59, 13,
  jsonb_build_array(
    public._recette_ing('Semoule', 70, 'g', null, 'Semoule crue', null),
    public._recette_ing('Blanc de poulet', 150, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Tomates', 100, 'g', null, 'Tomates', null),
    public._recette_ing('Concombre', 80, 'g', null, 'Concombre', null),
    public._recette_ing('Persil frais', 15, 'g', null, null, 'legume'),
    public._recette_ing('Menthe fraîche', 5, 'g', null, null, 'legume'),
    public._recette_ing('Huile d''olive', 10, 'ml', 9, 'Huile d''olive', null),
    public._recette_ing('Citron', 0.5, 'pièce', 50, 'Citron', null)),
  '1. Verser le même volume d''eau bouillante salée sur la semoule, couvrir 5 min puis égrainer.
2. Cuire le poulet et le couper en dés.
3. Mélanger avec tomates, concombre, persil et menthe hachés.
4. Assaisonner d''huile, de citron, sel et poivre. Meilleur après 1 h au frigo.',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 111
where not exists (select 1 from public.recettes where nom = 'Taboulé au poulet');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Salade pois chiches & feta', 'salade', 1, 446, 19, 33, 24,
  jsonb_build_array(
    public._recette_ing('Pois chiches en conserve', 150, 'g', null, 'Pois chiches en conserve égouttés', null),
    public._recette_ing('Feta', 50, 'g', null, 'Feta', null),
    public._recette_ing('Concombre', 100, 'g', null, 'Concombre', null),
    public._recette_ing('Tomates cerises', 100, 'g', null, 'Tomates cerises', null),
    public._recette_ing('Oignon rouge', 30, 'g', null, 'Oignon cru', null),
    public._recette_ing('Huile d''olive', 10, 'ml', 9, 'Huile d''olive', null),
    public._recette_ing('Origan séché', 1, 'c.à.c.', null, null, 'epices')),
  '1. Rincer et égoutter les pois chiches.
2. Couper concombre, tomates et oignon, émietter la feta.
3. Mélanger le tout avec l''huile et l''origan, saler peu (la feta est salée).',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 112
where not exists (select 1 from public.recettes where nom = 'Salade pois chiches & feta');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Bowl saumon teriyaki', 'poisson', 1, 741, 43, 82, 26,
  jsonb_build_array(
    public._recette_ing('Riz', 80, 'g', null, 'Riz blanc cru', null),
    public._recette_ing('Filet de saumon', 140, 'g', null, 'Saumon, filet cru', null),
    public._recette_ing('Edamame', 60, 'g', null, 'Edamame (soja vert)', null),
    public._recette_ing('Concombre', 60, 'g', null, 'Concombre', null),
    public._recette_ing('Carottes', 50, 'g', null, 'Carottes crues', null),
    public._recette_ing('Sauce soja', 15, 'ml', 15, 'Sauce soja', null),
    public._recette_ing('Miel', 10, 'g', null, 'Miel', null),
    public._recette_ing('Graines de sésame', 5, 'g', null, 'Graines de sésame', null)),
  '1. Cuire le riz.
2. Mélanger sauce soja et miel. Cuire le saumon à la poêle 3 min par face, ajouter la sauce et laisser caraméliser 1 min.
3. Dans un bol : riz, saumon, edamame, concombre et carottes râpées. Parsemer de sésame.',
  null, false, 113
where not exists (select 1 from public.recettes where nom = 'Bowl saumon teriyaki');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Riz cantonais au poulet', 'batch', 4, 581, 45, 67, 14,
  jsonb_build_array(
    public._recette_ing('Riz', 300, 'g', null, 'Riz blanc cru', null),
    public._recette_ing('Blanc de poulet', 400, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Œufs', 4, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Petits pois', 200, 'g', null, 'Petits pois cuits', null),
    public._recette_ing('Jambon blanc', 120, 'g', null, 'Jambon blanc cuit', null),
    public._recette_ing('Sauce soja', 40, 'ml', 40, 'Sauce soja', null),
    public._recette_ing('Huile de colza', 20, 'ml', 18, 'Huile de colza', null),
    public._recette_ing('Oignon', 100, 'g', null, 'Oignon cru', null)),
  '1. Cuire le riz la veille si possible (il se tient mieux froid).
2. Faire revenir l''oignon et le poulet en dés dans l''huile.
3. Ajouter les œufs battus, remuer pour les brouiller.
4. Ajouter riz, petits pois, jambon et sauce soja, faire sauter 5 min.
5. Répartir en 4 boîtes : 4 jours au frigo.',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 114
where not exists (select 1 from public.recettes where nom = 'Riz cantonais au poulet');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Chili con carne', 'batch', 4, 589, 44, 81, 8,
  jsonb_build_array(
    public._recette_ing('Bœuf haché 5%', 500, 'g', null, 'Steak haché 5% MG cru', null),
    public._recette_ing('Haricots rouges en conserve', 400, 'g', null, 'Haricots rouges cuits', null),
    public._recette_ing('Tomates concassées', 800, 'g', null, 'Tomates pelées en conserve', null),
    public._recette_ing('Oignon', 150, 'g', null, 'Oignon cru', null),
    public._recette_ing('Poivron rouge', 150, 'g', null, 'Poivron rouge', null),
    public._recette_ing('Ail', 2, 'gousses', 10, 'Ail', null),
    public._recette_ing('Riz basmati', 280, 'g', null, 'Riz basmati cru', null),
    public._recette_ing('Cumin, paprika, piment', 2, 'c.à.c.', null, null, 'epices')),
  '1. Faire revenir l''oignon, l''ail et le poivron.
2. Ajouter la viande, la faire dorer, puis les épices.
3. Ajouter les tomates et les haricots égouttés, laisser mijoter 30 min.
4. Cuire le riz. Répartir en 4 boîtes : 4 jours au frigo, se congèle très bien.',
  null, false, 115
where not exists (select 1 from public.recettes where nom = 'Chili con carne');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Poulet basquaise & riz', 'riz', 1, 611, 47, 73, 14,
  jsonb_build_array(
    public._recette_ing('Blanc de poulet', 160, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Poivron rouge', 80, 'g', null, 'Poivron rouge', null),
    public._recette_ing('Poivron vert', 80, 'g', null, 'Poivron vert', null),
    public._recette_ing('Tomates concassées', 150, 'g', null, 'Tomates pelées en conserve', null),
    public._recette_ing('Oignon', 50, 'g', null, 'Oignon cru', null),
    public._recette_ing('Riz', 70, 'g', null, 'Riz blanc cru', null),
    public._recette_ing('Huile d''olive', 10, 'ml', 9, 'Huile d''olive', null),
    public._recette_ing('Ail', 1, 'gousse', 5, 'Ail', null)),
  '1. Faire dorer le poulet en morceaux dans l''huile, réserver.
2. Faire revenir oignon, ail et poivrons en lanières 5 min.
3. Ajouter les tomates et le poulet, mijoter 20 min.
4. Servir avec le riz.',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 116
where not exists (select 1 from public.recettes where nom = 'Poulet basquaise & riz');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Dinde au curry & brocoli', 'riz', 1, 578, 49, 68, 11,
  jsonb_build_array(
    public._recette_ing('Escalope de dinde', 160, 'g', null, 'Escalope de dinde crue', null),
    public._recette_ing('Lait de coco allégé', 100, 'ml', 100, 'Lait de coco allégé', null),
    public._recette_ing('Riz basmati', 70, 'g', null, 'Riz basmati cru', null),
    public._recette_ing('Brocoli', 150, 'g', null, 'Brocoli cuit', null),
    public._recette_ing('Pâte de curry', 15, 'g', null, 'Pâte de curry', null),
    public._recette_ing('Oignon', 40, 'g', null, 'Oignon cru', null)),
  '1. Cuire le riz et le brocoli (vapeur 8 min).
2. Faire revenir l''oignon et la dinde en dés.
3. Ajouter la pâte de curry puis le lait de coco, mijoter 10 min.
4. Servir avec le riz et le brocoli.',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 117
where not exists (select 1 from public.recettes where nom = 'Dinde au curry & brocoli');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Pâtes carbonara allégées', 'pates', 1, 648, 30, 68, 27,
  jsonb_build_array(
    public._recette_ing('Pâtes', 90, 'g', null, 'Pâtes crues', null),
    public._recette_ing('Lardons', 40, 'g', null, 'Lardons nature', null),
    public._recette_ing('Œuf', 1, 'pièce', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Parmesan', 15, 'g', null, 'Parmesan', null),
    public._recette_ing('Crème fraîche légère', 40, 'g', null, 'Crème fraîche légère 15%', null),
    public._recette_ing('Oignon', 30, 'g', null, 'Oignon cru', null)),
  '1. Cuire les pâtes.
2. Faire dorer les lardons et l''oignon sans matière grasse.
3. Mélanger l''œuf, la crème et le parmesan.
4. Hors du feu, mélanger les pâtes égouttées, les lardons et la sauce. Poivrer.',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 118
where not exists (select 1 from public.recettes where nom = 'Pâtes carbonara allégées');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'One pot pasta poulet & tomate', 'pates', 2, 619, 57, 74, 8,
  jsonb_build_array(
    public._recette_ing('Pâtes', 180, 'g', null, 'Pâtes crues', null),
    public._recette_ing('Blanc de poulet', 300, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Tomates concassées', 400, 'g', null, 'Tomates pelées en conserve', null),
    public._recette_ing('Oignon', 60, 'g', null, 'Oignon cru', null),
    public._recette_ing('Ail', 2, 'gousses', 10, 'Ail', null),
    public._recette_ing('Mozzarella allégée', 80, 'g', null, 'Mozzarella allégée', null),
    public._recette_ing('Basilic frais', 10, 'g', null, null, 'legume')),
  '1. Dans une grande casserole, faire dorer le poulet en dés avec l''oignon et l''ail.
2. Ajouter les pâtes crues, les tomates et 400 ml d''eau, sel et poivre.
3. Cuire à feu moyen en remuant jusqu''à ce que les pâtes soient cuites et la sauce nappante (10-12 min).
4. Ajouter la mozzarella et le basilic au moment de servir.',
  null, false, 119
where not exists (select 1 from public.recettes where nom = 'One pot pasta poulet & tomate');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Pâtes complètes saumon & épinards', 'pates', 1, 679, 40, 63, 26,
  jsonb_build_array(
    public._recette_ing('Pâtes complètes', 90, 'g', null, 'Pâtes complètes crues', null),
    public._recette_ing('Filet de saumon', 120, 'g', null, 'Saumon, filet cru', null),
    public._recette_ing('Pousses d''épinards', 80, 'g', null, 'Pousses d''épinards crues', null),
    public._recette_ing('Crème fraîche légère', 50, 'g', null, 'Crème fraîche légère 15%', null),
    public._recette_ing('Citron', 0.25, 'pièce', 25, 'Citron', null),
    public._recette_ing('Ail', 1, 'gousse', 5, 'Ail', null)),
  '1. Cuire les pâtes.
2. Cuire le saumon à la poêle, l''émietter.
3. Faire tomber les épinards avec l''ail, ajouter la crème et le citron.
4. Mélanger avec les pâtes et le saumon.',
  null, false, 120
where not exists (select 1 from public.recettes where nom = 'Pâtes complètes saumon & épinards');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Gratin de pâtes au thon', 'batch', 4, 614, 45, 70, 15,
  jsonb_build_array(
    public._recette_ing('Pâtes', 320, 'g', null, 'Pâtes crues', null),
    public._recette_ing('Thon au naturel', 400, 'g', null, 'Thon au naturel (égoutté)', null),
    public._recette_ing('Béchamel', 400, 'g', null, 'Béchamel', null),
    public._recette_ing('Sauce tomate', 300, 'g', null, 'Sauce tomate', null),
    public._recette_ing('Emmental râpé', 80, 'g', null, 'Emmental', null)),
  '1. Préchauffer le four à 200 °C. Cuire les pâtes 2 min de moins qu''indiqué.
2. Mélanger pâtes, thon émietté, sauce tomate et béchamel dans un plat.
3. Parsemer d''emmental, gratiner 20 min.
4. Répartir en 4 boîtes : 4 jours au frigo.',
  null, false, 121
where not exists (select 1 from public.recettes where nom = 'Gratin de pâtes au thon');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Steak, patate douce rôtie & haricots verts', 'viande', 1, 616, 48, 57, 21,
  jsonb_build_array(
    public._recette_ing('Rumsteak', 180, 'g', null, 'Bœuf, rumsteak cru', null),
    public._recette_ing('Patate douce', 250, 'g', null, 'Patate douce crue', null),
    public._recette_ing('Haricots verts', 150, 'g', null, 'Haricots verts cuits', null),
    public._recette_ing('Huile d''olive', 10, 'ml', 9, 'Huile d''olive', null),
    public._recette_ing('Paprika fumé', 1, 'c.à.c.', null, null, 'epices')),
  '1. Couper la patate douce en frites, mélanger avec l''huile et le paprika, cuire 25 min à 200 °C (ou 15 min au airfryer).
2. Cuire les haricots verts à la vapeur.
3. Saisir le steak 2 à 3 min par face selon la cuisson voulue.',
  null, false, 122
where not exists (select 1 from public.recettes where nom = 'Steak, patate douce rôtie & haricots verts');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Poulet rôti, pommes de terre & carottes', 'batch', 4, 510, 48, 54, 11,
  jsonb_build_array(
    public._recette_ing('Blanc de poulet', 700, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Pommes de terre', 1000, 'g', null, 'Pomme de terre crue', null),
    public._recette_ing('Carottes', 400, 'g', null, 'Carottes crues', null),
    public._recette_ing('Oignon', 150, 'g', null, 'Oignon cru', null),
    public._recette_ing('Huile d''olive', 30, 'ml', 27, 'Huile d''olive', null),
    public._recette_ing('Herbes de Provence', 2, 'c.à.c.', null, null, 'epices')),
  '1. Préchauffer le four à 200 °C.
2. Couper pommes de terre, carottes et oignon en morceaux, mélanger avec l''huile et les herbes, enfourner 20 min.
3. Ajouter le poulet en gros morceaux, cuire encore 25 min.
4. Répartir en 4 boîtes : 4 jours au frigo.',
  null, false, 123
where not exists (select 1 from public.recettes where nom = 'Poulet rôti, pommes de terre & carottes');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Burger maison & frites au airfryer', 'viande', 1, 713, 49, 79, 23,
  jsonb_build_array(
    public._recette_ing('Pain à burger', 1, 'pièce', null, 'Pain à burger (1 pièce ≈ 75 g)', null),
    public._recette_ing('Steak haché 5%', 150, 'g', null, 'Steak haché 5% MG cru', null),
    public._recette_ing('Cheddar', 20, 'g', null, 'Cheddar', null),
    public._recette_ing('Salade', 20, 'g', null, 'Salade verte (laitue)', null),
    public._recette_ing('Tomate', 50, 'g', null, 'Tomates', null),
    public._recette_ing('Oignon', 20, 'g', null, 'Oignon cru', null),
    public._recette_ing('Ketchup', 15, 'g', null, 'Ketchup', null),
    public._recette_ing('Pommes de terre', 200, 'g', null, 'Pomme de terre crue', null),
    public._recette_ing('Huile d''olive', 5, 'ml', 5, 'Huile d''olive', null)),
  '1. Couper les pommes de terre en frites, les mélanger avec l''huile, cuire 18-20 min au airfryer à 200 °C en secouant à mi-cuisson.
2. Cuire le steak, poser le cheddar dessus en fin de cuisson.
3. Monter le burger : pain grillé, ketchup, salade, tomate, steak, oignon.',
  null, false, 124
where not exists (select 1 from public.recettes where nom = 'Burger maison & frites au airfryer');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Wraps poulet & sauce yaourt', 'viande', 1, 652, 54, 64, 19,
  jsonb_build_array(
    public._recette_ing('Tortillas de blé', 2, 'pièces', null, 'Wrap / tortilla de blé (1 galette ≈ 60 g)', null),
    public._recette_ing('Blanc de poulet', 140, 'g', null, 'Blanc de poulet cru', null),
    public._recette_ing('Salade', 40, 'g', null, 'Salade verte (laitue)', null),
    public._recette_ing('Tomates', 60, 'g', null, 'Tomates', null),
    public._recette_ing('Cheddar râpé', 20, 'g', null, 'Cheddar', null),
    public._recette_ing('Yaourt grec 0%', 40, 'g', null, 'Yaourt grec 0%', null),
    public._recette_ing('Épices (paprika, ail en poudre)', 1, 'c.à.c.', null, null, 'epices')),
  '1. Cuire le poulet en lamelles avec les épices.
2. Mélanger le yaourt avec une pincée de sel et de poivre (sauce).
3. Garnir les tortillas : sauce, salade, tomates, poulet, cheddar. Rouler et passer 1 min à la poêle.',
  public._recette_boost('Blanc de poulet', 'Blanc de poulet cru', 70), false, 125
where not exists (select 1 from public.recettes where nom = 'Wraps poulet & sauce yaourt');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Boulettes de bœuf sauce tomate & semoule', 'batch', 4, 588, 48, 66, 15,
  jsonb_build_array(
    public._recette_ing('Bœuf haché 5%', 600, 'g', null, 'Steak haché 5% MG cru', null),
    public._recette_ing('Œuf', 1, 'pièce', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Flocons d''avoine', 40, 'g', null, 'Flocons d''avoine', null),
    public._recette_ing('Sauce tomate', 500, 'g', null, 'Sauce tomate', null),
    public._recette_ing('Parmesan', 40, 'g', null, 'Parmesan', null),
    public._recette_ing('Semoule', 280, 'g', null, 'Semoule crue', null),
    public._recette_ing('Herbes italiennes', 2, 'c.à.c.', null, null, 'epices')),
  '1. Mélanger le bœuf, l''œuf, les flocons, le parmesan et les herbes. Former 20 boulettes.
2. Les faire dorer à la poêle, ajouter la sauce tomate, mijoter 15 min.
3. Préparer la semoule.
4. Répartir en 4 boîtes : 4 jours au frigo, se congèle.',
  null, false, 126
where not exists (select 1 from public.recettes where nom = 'Boulettes de bœuf sauce tomate & semoule');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Cabillaud & purée de patate douce', 'poisson', 1, 513, 41, 61, 11,
  jsonb_build_array(
    public._recette_ing('Cabillaud', 180, 'g', null, 'Cabillaud cru', null),
    public._recette_ing('Patate douce', 250, 'g', null, 'Patate douce crue', null),
    public._recette_ing('Lait demi-écrémé', 50, 'ml', null, 'Lait demi-écrémé', null),
    public._recette_ing('Beurre', 10, 'g', null, 'Beurre', null),
    public._recette_ing('Haricots verts', 150, 'g', null, 'Haricots verts cuits', null),
    public._recette_ing('Citron', 0.25, 'pièce', 25, 'Citron', null)),
  '1. Cuire la patate douce en morceaux 15 min à l''eau, l''écraser avec le lait et le beurre.
2. Cuire le cabillaud à la poêle ou au four (12 min à 180 °C) avec un filet de citron.
3. Servir avec les haricots verts.',
  null, false, 127
where not exists (select 1 from public.recettes where nom = 'Cabillaud & purée de patate douce');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Papillote de saumon, légumes & riz', 'poisson', 1, 673, 39, 67, 27,
  jsonb_build_array(
    public._recette_ing('Filet de saumon', 150, 'g', null, 'Saumon, filet cru', null),
    public._recette_ing('Courgette', 150, 'g', null, 'Courgettes crues', null),
    public._recette_ing('Carottes', 80, 'g', null, 'Carottes crues', null),
    public._recette_ing('Citron', 0.5, 'pièce', 50, 'Citron', null),
    public._recette_ing('Riz basmati', 70, 'g', null, 'Riz basmati cru', null),
    public._recette_ing('Huile d''olive', 5, 'ml', 5, 'Huile d''olive', null)),
  '1. Préchauffer le four à 200 °C. Cuire le riz.
2. Sur une feuille de papier cuisson : légumes en rondelles, saumon, rondelles de citron, huile, sel, poivre.
3. Fermer la papillote, cuire 18 min.',
  null, false, 128
where not exists (select 1 from public.recettes where nom = 'Papillote de saumon, légumes & riz');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Crevettes sautées & nouilles de riz', 'poisson', 1, 544, 40, 76, 8,
  jsonb_build_array(
    public._recette_ing('Crevettes cuites décortiquées', 150, 'g', null, 'Crevettes cuites', null),
    public._recette_ing('Vermicelles de riz', 80, 'g', null, 'Vermicelles de riz crus', null),
    public._recette_ing('Poivron rouge', 80, 'g', null, 'Poivron rouge', null),
    public._recette_ing('Courgette', 100, 'g', null, 'Courgettes crues', null),
    public._recette_ing('Sauce soja', 15, 'ml', 15, 'Sauce soja', null),
    public._recette_ing('Gingembre frais', 5, 'g', null, 'Gingembre frais', null),
    public._recette_ing('Ail', 1, 'gousse', 5, 'Ail', null),
    public._recette_ing('Huile de sésame', 5, 'ml', 5, 'Huile de sésame', null)),
  '1. Réhydrater les vermicelles 5 min dans l''eau chaude, égoutter.
2. Faire sauter poivron et courgette en lanières avec l''ail et le gingembre dans l''huile.
3. Ajouter crevettes, nouilles et sauce soja, sauter 2 min.',
  null, false, 129
where not exists (select 1 from public.recettes where nom = 'Crevettes sautées & nouilles de riz');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Salade thon & lentilles', 'poisson', 1, 469, 49, 42, 10,
  jsonb_build_array(
    public._recette_ing('Thon au naturel', 120, 'g', null, 'Thon au naturel (égoutté)', null),
    public._recette_ing('Lentilles vertes', 70, 'g', null, 'Lentilles vertes crues', null),
    public._recette_ing('Tomates', 100, 'g', null, 'Tomates', null),
    public._recette_ing('Concombre', 80, 'g', null, 'Concombre', null),
    public._recette_ing('Oignon rouge', 20, 'g', null, 'Oignon cru', null),
    public._recette_ing('Vinaigrette', 15, 'g', null, 'Vinaigrette classique', null)),
  '1. Cuire les lentilles 20-25 min, égoutter, laisser refroidir.
2. Mélanger avec le thon émietté et les légumes en dés.
3. Assaisonner avec la vinaigrette. Parfait en boîte pour le midi.',
  null, false, 130
where not exists (select 1 from public.recettes where nom = 'Salade thon & lentilles');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Dahl de lentilles corail', 'batch', 4, 591, 25, 99, 10,
  jsonb_build_array(
    public._recette_ing('Lentilles corail', 300, 'g', null, 'Lentilles corail crues', null),
    public._recette_ing('Lait de coco allégé', 400, 'ml', 400, 'Lait de coco allégé', null),
    public._recette_ing('Tomates concassées', 400, 'g', null, 'Tomates pelées en conserve', null),
    public._recette_ing('Oignon', 150, 'g', null, 'Oignon cru', null),
    public._recette_ing('Pâte de curry', 40, 'g', null, 'Pâte de curry', null),
    public._recette_ing('Riz basmati', 240, 'g', null, 'Riz basmati cru', null),
    public._recette_ing('Ail', 3, 'gousses', 15, 'Ail', null),
    public._recette_ing('Gingembre frais', 10, 'g', null, 'Gingembre frais', null)),
  '1. Faire revenir oignon, ail et gingembre, ajouter la pâte de curry.
2. Ajouter lentilles rincées, tomates, lait de coco et 300 ml d''eau, mijoter 20 min.
3. Cuire le riz.
4. Répartir en 4 boîtes : 4 jours au frigo, se congèle.',
  null, false, 131
where not exists (select 1 from public.recettes where nom = 'Dahl de lentilles corail');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Tofu sauté, légumes & riz complet', 'veggie', 1, 672, 36, 68, 28,
  jsonb_build_array(
    public._recette_ing('Tofu ferme', 180, 'g', null, 'Tofu ferme', null),
    public._recette_ing('Riz complet', 70, 'g', null, 'Riz complet cru', null),
    public._recette_ing('Brocoli', 150, 'g', null, 'Brocoli cuit', null),
    public._recette_ing('Poivron rouge', 80, 'g', null, 'Poivron rouge', null),
    public._recette_ing('Sauce soja', 20, 'ml', 20, 'Sauce soja', null),
    public._recette_ing('Huile de sésame', 10, 'ml', 9, 'Huile de sésame', null),
    public._recette_ing('Graines de sésame', 5, 'g', null, 'Graines de sésame', null)),
  '1. Cuire le riz complet (25-30 min).
2. Couper le tofu en cubes, le faire dorer dans l''huile.
3. Ajouter brocoli et poivron, sauter 5 min, puis la sauce soja.
4. Servir sur le riz, parsemer de sésame.',
  null, false, 132
where not exists (select 1 from public.recettes where nom = 'Tofu sauté, légumes & riz complet');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Frittata courgettes & feta', 'veggie', 2, 589, 33, 44, 30,
  jsonb_build_array(
    public._recette_ing('Œufs', 6, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Courgettes', 200, 'g', null, 'Courgettes crues', null),
    public._recette_ing('Poivron rouge', 100, 'g', null, 'Poivron rouge', null),
    public._recette_ing('Feta', 60, 'g', null, 'Feta', null),
    public._recette_ing('Oignon', 60, 'g', null, 'Oignon cru', null),
    public._recette_ing('Huile d''olive', 10, 'ml', 9, 'Huile d''olive', null),
    public._recette_ing('Pain complet', 4, 'tranches', null, 'Pain complet 1 tranche', null)),
  '1. Faire revenir oignon, courgettes et poivron dans l''huile 8 min (poêle qui va au four).
2. Verser les œufs battus, ajouter la feta émiettée.
3. Cuire 5 min à feu doux puis 10 min au four à 180 °C.
4. Servir avec le pain. Se mange aussi froide le lendemain.',
  null, false, 133
where not exists (select 1 from public.recettes where nom = 'Frittata courgettes & feta');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Buddha bowl pois chiches & patate douce', 'veggie', 1, 647, 25, 92, 18,
  jsonb_build_array(
    public._recette_ing('Quinoa', 60, 'g', null, 'Quinoa cru', null),
    public._recette_ing('Pois chiches en conserve', 120, 'g', null, 'Pois chiches en conserve égouttés', null),
    public._recette_ing('Patate douce', 150, 'g', null, 'Patate douce crue', null),
    public._recette_ing('Pousses d''épinards', 40, 'g', null, 'Pousses d''épinards crues', null),
    public._recette_ing('Houmous', 30, 'g', null, 'Houmous', null),
    public._recette_ing('Graines de courge', 10, 'g', null, 'Graines de courge', null),
    public._recette_ing('Paprika, cumin', 1, 'c.à.c.', null, null, 'epices')),
  '1. Cuire le quinoa.
2. Rôtir la patate douce en cubes et les pois chiches avec les épices, 25 min à 200 °C.
3. Dans un bol : épinards, quinoa, patate douce, pois chiches, houmous et graines.',
  null, false, 134
where not exists (select 1 from public.recettes where nom = 'Buddha bowl pois chiches & patate douce');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Mug cake protéiné', 'dessert', 1, 362, 36, 24, 12,
  jsonb_build_array(
    public._recette_ing('Whey (chocolat ou vanille)', 30, 'g', null, 'Whey protéine concentrate', null),
    public._recette_ing('Farine d''avoine', 30, 'g', null, 'Farine d''avoine', null),
    public._recette_ing('Œuf', 1, 'pièce', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Lait demi-écrémé', 50, 'ml', null, 'Lait demi-écrémé', null),
    public._recette_ing('Cacao non sucré', 10, 'g', null, 'Cacao en poudre non sucré', null),
    public._recette_ing('Levure chimique', 1, 'pincée', null, null, 'epices')),
  '1. Mélanger tous les ingrédients dans un grand mug.
2. Cuire 60 à 90 s au micro-ondes (le centre doit rester moelleux).
3. Laisser tiédir 1 min.',
  null, false, 135
where not exists (select 1 from public.recettes where nom = 'Mug cake protéiné');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Fromage blanc cacao & banane', 'dessert', 1, 297, 24, 44, 3,
  jsonb_build_array(
    public._recette_ing('Fromage blanc 0%', 250, 'g', null, 'Fromage blanc 0%', null),
    public._recette_ing('Banane', 1, 'pièce', null, 'Banane 1 moyenne', null),
    public._recette_ing('Cacao non sucré', 10, 'g', null, 'Cacao en poudre non sucré', null),
    public._recette_ing('Miel', 10, 'g', null, 'Miel', null)),
  '1. Mélanger le fromage blanc, le cacao et le miel.
2. Ajouter la banane en rondelles.',
  public._recette_boost('Whey', 'Whey protéine concentrate', 30), false, 136
where not exists (select 1 from public.recettes where nom = 'Fromage blanc cacao & banane');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Energy balls (16 boules)', 'dessert', 4, 307, 16, 36, 11,
  jsonb_build_array(
    public._recette_ing('Flocons d''avoine', 100, 'g', null, 'Flocons d''avoine', null),
    public._recette_ing('Dattes', 100, 'g', null, 'Dattes séchées (100 g)', null),
    public._recette_ing('Beurre de cacahuète', 60, 'g', null, 'Beurre de cacahuète', null),
    public._recette_ing('Cacao non sucré', 15, 'g', null, 'Cacao en poudre non sucré', null),
    public._recette_ing('Whey', 40, 'g', null, 'Whey protéine concentrate', null)),
  '1. Mixer les dattes dénoyautées avec le beurre de cacahuète.
2. Ajouter flocons, cacao et whey, mixer (ajouter 1 à 2 c.à.s. d''eau si trop sec).
3. Former 16 boules, garder au frigo 1 semaine. 4 boules = 1 portion.',
  null, false, 137
where not exists (select 1 from public.recettes where nom = 'Energy balls (16 boules)');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Cheesecake protéiné', 'dessert', 6, 228, 18, 20, 8,
  jsonb_build_array(
    public._recette_ing('Fromage blanc 0%', 500, 'g', null, 'Fromage blanc 0%', null),
    public._recette_ing('Œufs', 2, 'pièces', null, 'Œuf entier (1 pièce)', null),
    public._recette_ing('Whey (vanille)', 60, 'g', null, 'Whey protéine concentrate', null),
    public._recette_ing('Biscuits petit-beurre', 80, 'g', null, 'Biscuits petit-beurre', null),
    public._recette_ing('Beurre', 30, 'g', null, 'Beurre', null),
    public._recette_ing('Sirop d''agave', 30, 'g', null, 'Sirop d''agave', null),
    public._recette_ing('Fruits rouges', 150, 'g', null, 'Fruits rouges (mix)', null)),
  '1. Préchauffer le four à 160 °C.
2. Écraser les biscuits avec le beurre fondu, tasser au fond d''un moule.
3. Mélanger fromage blanc, œufs, whey et sirop, verser sur le fond.
4. Cuire 40 min, laisser refroidir puis 4 h au frigo. Servir avec les fruits rouges. 6 parts.',
  null, false, 138
where not exists (select 1 from public.recettes where nom = 'Cheesecake protéiné');

insert into public.recettes (nom, categorie, portions_base, base_kcal, base_proteines, base_glucides, base_lipides,
                             ingredients, preparation, protein_boost, actif, position)
select 'Pudding de chia & skyr', 'dessert', 1, 312, 22, 24, 10,
  jsonb_build_array(
    public._recette_ing('Skyr', 150, 'g', null, 'Skyr', null),
    public._recette_ing('Lait d''amande sans sucre', 150, 'ml', null, 'Boisson amande sans sucre (lait d''amande)', null),
    public._recette_ing('Graines de chia', 25, 'g', null, 'Graines de chia', null),
    public._recette_ing('Fruits rouges', 100, 'g', null, 'Fruits rouges (mix)', null),
    public._recette_ing('Sirop d''érable', 10, 'ml', 13, 'Sirop d''érable', null)),
  '1. Mélanger le lait d''amande, le skyr, les graines de chia et le sirop.
2. Laisser prendre au frigo au moins 2 h (ou toute la nuit).
3. Ajouter les fruits rouges au moment de manger.',
  null, false, 139
where not exists (select 1 from public.recettes where nom = 'Pudding de chia & skyr');

drop function public._recette_ing(text, numeric, text, numeric, text, text);
drop function public._recette_boost(text, text, numeric);

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Attendu : nouvelles recettes 40 (masquées 40 tant que personne ne
-- les a rendues visibles), aliment introuvable 0.
select 'nouvelles recettes' as quoi, count(*)::text as resultat from public.recettes where position between 100 and 139
union all
select 'dont masquées', count(*)::text from public.recettes where position between 100 and 139 and not actif
union all
select 'aliment introuvable', count(*)::text from public.recettes r, jsonb_array_elements(r.ingredients) i where i ? 'introuvable'
union all
select 'option protéines sans aliment', count(*)::text from public.recettes where position between 100 and 139 and protein_boost is not null and not protein_boost ? 'aliment_id';
