-- Compteur de visites du site — lot W1 (16 décembre 2026).
--
-- À exécuter UNE FOIS dans phpMyAdmin, AVANT de déposer api/hit.php et
-- api/web-stats.php. Idempotent (`IF NOT EXISTS`).
--
-- ─── DES AGRÉGATS PAR JOUR, ET RIEN D'AUTRE ────────────────────────────────
-- Aucune ligne par visite : ni IP, ni cookie, ni User-Agent, ni referrer
-- complet, ni identifiant. Une page vue incrémente un compteur ; ce qui
-- l'a produite n'est écrit nulle part. C'est ce qui dispense le site de
-- bannière (exemption CNIL des mesures d'audience strictement agrégées).
-- Conséquence assumée : pas de visiteurs uniques, seulement des pages vues et
-- des entrées.
--
-- `day` est le jour de PARIS (`promo_jour_paris()`, lib/promo.php), jamais
-- celui du mutualisé.
--
-- Si `table_prefix` n'est pas `ax_`, remplacer le préfixe ci-dessous.

-- Pages vues par page. `kind` : accueil | boutique | mentions | rayon |
-- produit | autre. `slug` n'est rempli que pour rayon et produit, et
-- seulement s'il désigne une ligne du catalogue (sinon le hit compte en
-- `autre`, slug vide) : un endpoint public n'écrit pas de texte arbitraire.
-- `entries` : les vues de cette page qui étaient une ENTRÉE sur le site.
CREATE TABLE IF NOT EXISTS `ax_web_pages` (
  `day`      DATE              NOT NULL,
  `kind`     VARCHAR(16)       NOT NULL,
  `slug`     VARCHAR(191)      NOT NULL DEFAULT '',
  `views`    INT UNSIGNED      NOT NULL DEFAULT 0,
  `entries`  INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`day`, `kind`, `slug`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pages vues et entrées par source. `source` : google | bing | facebook |
-- direct | interne | application, ou le DOMAINE seul d'un autre site
-- (toujours avec un point, donc jamais confondu avec les noms fixes).
-- `interne` (navigation sur le site) porte des vues et jamais d'entrée.
CREATE TABLE IF NOT EXISTS `ax_web_sources` (
  `day`      DATE              NOT NULL,
  `source`   VARCHAR(64)       NOT NULL,
  `views`    INT UNSIGNED      NOT NULL DEFAULT 0,
  `entries`  INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`day`, `source`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Pages vues par appareil : mobile | tablette | ordinateur.
CREATE TABLE IF NOT EXISTS `ax_web_devices` (
  `day`      DATE              NOT NULL,
  `device`   VARCHAR(16)       NOT NULL,
  `views`    INT UNSIGNED      NOT NULL DEFAULT 0,
  PRIMARY KEY (`day`, `device`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
