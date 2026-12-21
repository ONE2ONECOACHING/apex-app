-- ============================================================================
-- APEX APP — Photos des recettes (21 décembre 2026)
-- À coller dans Supabase → SQL Editor → Run.
--
-- recettes.photo_url : photo du plat (générée avec Canva, même décor pour toutes :
-- table en chêne clair, serviette en lin, même vaisselle). Les images sont dans
-- l'app elle-même (dossier img/recettes, servi par Cloudflare) : rien à stocker
-- dans Supabase, aucune donnée de client.
-- Relié par le nom de la recette. Transaction, relançable sans risque.
-- ============================================================================

begin;

alter table public.recettes add column if not exists photo_url text;

update public.recettes r set photo_url = v.photo
from (values
  ('Avocado toast & poulet', '/img/recettes/avocado-toast-poulet.jpg'),
  ('Bagel œufs & poulet', '/img/recettes/bagel-oeufs-poulet.jpg'),
  ('Bowl mexicain au riz', '/img/recettes/bowl-mexicain.jpg'),
  ('Bowl saumon teriyaki', '/img/recettes/bowl-saumon-teriyaki.jpg'),
  ('Bowl skyr, fruits rouges & granola', '/img/recettes/bowl-skyr.jpg'),
  ('Chili con carne', '/img/recettes/chili-con-carne.jpg'),
  ('Cookies protéinés (lot)', '/img/recettes/cookies-proteines.jpg'),
  ('Crêpes protéinées', '/img/recettes/crepes-proteinees.jpg'),
  ('Curry de poulet', '/img/recettes/curry-poulet.jpg'),
  ('English muffin bacon & œufs', '/img/recettes/english-muffin.jpg'),
  ('Gnocchis aux champignons', '/img/recettes/gnocchis-champignons.jpg'),
  ('Gnocchis porc & moutarde', '/img/recettes/gnocchis-porc-moutarde.jpg'),
  ('Lasagnes bolognaise', '/img/recettes/lasagnes.jpg'),
  ('Muffins aux œufs (12 muffins)', '/img/recettes/muffins-oeufs.jpg'),
  ('Œufs brouillés, avocat & pain de seigle', '/img/recettes/oeufs-brouilles-avocat.jpg'),
  ('Omelette jambon-fromage & tartines', '/img/recettes/omelette-jambon.jpg'),
  ('Overnight oats banane & cacahuète', '/img/recettes/overnight-oats.jpg'),
  ('Pain perdu protéiné', '/img/recettes/pain-perdu.jpg'),
  ('Pancakes protéinés', '/img/recettes/pancakes-proteines.jpg'),
  ('Pâtes pesto & mozzarella', '/img/recettes/pates-pesto-mozzarella.jpg'),
  ('Pâtes thon & câpres', '/img/recettes/pates-thon-capres.jpg'),
  ('Poisson au riz & pesto', '/img/recettes/poisson-riz-pesto.jpg'),
  ('Porridge pomme & cannelle', '/img/recettes/porridge-pomme.jpg'),
  ('Poulet basquaise & riz', '/img/recettes/poulet-basquaise.jpg'),
  ('Poulet farci aux épinards', '/img/recettes/poulet-farci-epinards.jpg'),
  ('Riz cantonais au poulet', '/img/recettes/riz-cantonais.jpg'),
  ('Roulés jambon & fromage', '/img/recettes/roules-jambon.jpg'),
  ('Salade César poulet', '/img/recettes/salade-cesar.jpg'),
  ('Salade crevettes & avocat', '/img/recettes/salade-crevettes-avocat.jpg'),
  ('Salade grecque & poulet', '/img/recettes/salade-grecque-poulet.jpg'),
  ('Salade lentilles & saumon', '/img/recettes/salade-lentilles-saumon.jpg'),
  ('Salade niçoise au thon', '/img/recettes/salade-nicoise.jpg'),
  ('Salade de pâtes & poulet', '/img/recettes/salade-pates-poulet.jpg'),
  ('Salade pois chiches & feta', '/img/recettes/salade-pois-chiches-feta.jpg'),
  ('Salade poulet, quinoa & avocat', '/img/recettes/salade-quinoa-avocat.jpg'),
  ('Sauté de courgettes & poulet', '/img/recettes/saute-courgettes-poulet.jpg'),
  ('Smoothie protéiné', '/img/recettes/smoothie-proteine.jpg'),
  ('Spaghetti bolognaise', '/img/recettes/spaghetti-bolognaise.jpg'),
  ('Taboulé au poulet', '/img/recettes/taboule-poulet.jpg'),
  ('Toast chèvre & miel', '/img/recettes/toast-chevre-miel.jpg'),
  ('Toast saumon fumé & cottage', '/img/recettes/toast-saumon-cottage.jpg'),
  ('Wrap œuf & dinde', '/img/recettes/wrap-oeuf-dinde.jpg'),
  ('Yaourt grec, banane & beurre de cacahuète', '/img/recettes/yaourt-grec-banane.jpg')
) as v(nom, photo)
where r.nom = v.nom and r.photo_url is distinct from v.photo;

commit;

-- ── Vérification (lecture seule) ────────────────────────────────────────────
-- Recettes encore sans photo (attendu : celles dont la photo n'est pas encore faite,
-- ou une recette renommée depuis).
select nom, actif from public.recettes where photo_url is null order by position;
