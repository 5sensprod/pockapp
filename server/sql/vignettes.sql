-- server/sql/vignettes.sql
-- ═══════════════════════════════════════════════════════════════════════════
-- VIGNETTES DES IMAGES — une colonne de plus aux trois tables du miroir
-- ═══════════════════════════════════════════════════════════════════════════
-- À exécuter UNE FOIS dans phpMyAdmin, AVANT de déposer les PHP du
-- 16 décembre 2026 : `images-sync.php` et `catalog.php` lisent et écrivent
-- cette colonne, et sans elle le catalogue public répondrait 500. Ce fichier
-- n'est pas lu par PHP : il est versionné pour que le schéma en place soit
-- connu.
--
-- Mécanisme : frontend/modules/site/PocketSite-docs/16-conception-images.md,
-- §10, et `server/lib/vignettes.php`.
--
-- `thumb_paths` porte les vignettes du RANG 0, en JSON, par plus grand côté :
--
--     {"320":"products/pa_x/0-320.webp","640":"products/pa_x/0-640.webp"}
--
-- NULL veut dire « pas de vignette » — jamais fabriquée, GD absent, photo
-- illisible — et le site montre alors l'original, comme avant. C'est elle qui
-- fait foi, pas le répertoire, exactement comme `image_paths`.
--
-- `ax_brands` la reçoit aussi bien qu'aucune vignette de marque ne soit
-- fabriquée (les logos sont déjà légers) : `images-sync.php` écrit les trois
-- tables par le même UPDATE, et elle y reste NULL.
--
-- Pas de valeur à recalculer ici : les vignettes des images DÉJÀ en ligne sont
-- fabriquées par `api/vignettes.php`, par lots (voir server/README.md).

ALTER TABLE `ax_brands`
  ADD COLUMN `thumb_paths` TEXT DEFAULT NULL;

ALTER TABLE `ax_categories`
  ADD COLUMN `thumb_paths` TEXT DEFAULT NULL;

ALTER TABLE `ax_products`
  ADD COLUMN `thumb_paths` TEXT DEFAULT NULL;
