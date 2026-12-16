# `server/` — code de la couche distante

Le code qui tourne sur le **serveur mutualisé** d'axemusique.shop. Il ne
s'exécute pas dans PocketApp, il est seulement versionné avec lui : voir le bloc
« Où vit le code du serveur mutualisé » de [`docs/DECISIONS.md`](../docs/DECISIONS.md).

Ce dossier est **le seul endroit du dépôt dont le contenu part par FTP**. Rien
d'ici n'est compilé, importé ou lu par le binaire Wails.

## Ce que ça fait

Le ticket 5 : recevoir le menu publié par PocketApp, le valider, l'écrire.

```
PocketApp ──POST + X-API-Key──▶ api/publish-menu.php ──écriture atomique──▶ /data/menu.json
                                                                                  │
                                              site React ◀── lecture statique ────┘
```

Aucun PHP sur le chemin de **lecture** — c'est l'option A de §4.3 de
[`03-audit-resultats.md`](../frontend/modules/site/PocketSite-docs/03-audit-resultats.md),
et c'est ce qui dispensait le `.htaccess` de toute règle de réécriture (§1.1 du
contrat). Cela ne vaut que pour la réécriture : le 16 septembre 2026, un bloc
d'**en-têtes de cache** y est devenu nécessaire — voir
« Le cache du navigateur » plus bas.

La forme du document reçu est fixée par
[`05-contrat-menu.md`](../frontend/modules/site/PocketSite-docs/05-contrat-menu.md).
**Ce fichier-là fait autorité** : toute divergence avec le PHP est un bogue du
PHP.

## Contenu

| Chemin | Rôle | Versionné |
|---|---|---|
| `api/publish-menu.php` | l'endpoint de réception du menu | oui |
| `api/products-sync.php` | l'endpoint d'export du **catalogue** vers MySQL | oui |
| `api/catalog.php` | la lecture **publique** du catalogue, pour le site | oui |
| `api/images-sync.php` | le **miroir des images** — marques, catégories et produits ; fabrique les vignettes du rang 0 à la réception depuis le 16 décembre 2026 | oui |
| `api/vignettes.php` | le **rattrapage des vignettes** des images déjà en ligne, par lots, et l'état (sonde GD/WebP) — clé du catalogue, voir « Les vignettes » | oui |
| `lib/vignettes.php` | la fabrication et la lecture des vignettes, **incluse** par `images-sync.php`, `vignettes.php` et `catalog.php` — à déposer AVANT eux | oui |
| `sql/vignettes.sql` | la colonne `thumb_paths` des trois tables du miroir, à exécuter une fois **avant** de déposer les trois scripts | oui |
| `tests/vignettes-test.php` | tests de `lib/vignettes.php`, `php server/tests/vignettes-test.php` — **ne pas déposer** | oui |
| `api/categories-cleanup.php` | le **nettoyage des catégories orphelines** (rayons de la refonte abandonnée) | oui |
| `seo/page.php` | **le `index.html` du site servi par page** (16 décembre 2026) : titre, description, canonique, Open Graph, JSON-LD, vrai 404 — cible du repli SPA du `.htaccess` | oui |
| `seo/sitemap.php` | `/sitemap.xml`, généré depuis la base : accueil, boutique, rayons en ligne, produits publiés | oui |
| `seo/robots.txt` | `/robots.txt` — laisse `/server/api/` ouvert : Googlebot en a besoin pour rendre les pages | oui |
| `lib/seo.php` | les règles des pages (route, `<head>`, données structurées), **incluse** par `seo/page.php` et `seo/sitemap.php` | oui |
| `lib/rayons.php` | l'arbre des rayons et le départage d'un slug ambigu, **inclus** par `catalog.php` ET `seo/` — à déposer avec eux | oui |
| `lib/medias.php` | les URL d'une colonne `image_paths`, **incluse** par `catalog.php` ET `seo/` — à déposer avec eux | oui |
| `lib/cache-http.php` | l'en-tête de cache, l'`ETag` et le 304 de `catalog.php` (16 décembre 2026), **incluse** par lui — à déposer AVANT lui | oui |
| `tests/cache-http-test.php` | tests de `lib/cache-http.php`, `php server/tests/cache-http-test.php` — **ne pas déposer** | oui |
| `api/hit.php` | le **compteur de visites** (16 décembre 2026) : POST public du site, n'écrit que des agrégats par jour — voir « Le compteur de visites » | oui |
| `api/web-stats.php` | la **lecture** de ces agrégats pour PocketApp, clé `stats_api_key` | oui |
| `lib/web-stats.php` | les règles du compteur (page, source, appareil, robots, période), **incluse** par les deux — à déposer avec eux | oui |
| `sql/web-stats.sql` | les trois tables `ax_web_*` du compteur, à exécuter une fois **avant** de déposer les scripts | oui |
| `tests/web-stats-test.php` | tests de `lib/web-stats.php`, `php server/tests/web-stats-test.php` — **ne pas déposer** | oui |
| `tests/seo-test.php`, `tests/rayons-test.php` | tests de `lib/seo.php`, `lib/rayons.php` et `lib/medias.php` — **ne pas déposer** | oui |
| `sql/schema.sql` | les quatre tables du catalogue, à exécuter une fois | oui |
| `sql/images.sql` | les colonnes `image_*`, à exécuter une fois après | oui |
| `sql/first-seen.sql` | la colonne `first_seen_at` d'`ax_products`, à exécuter une fois | oui |
| `sql/sale-state.sql` | la colonne `sale_state` d'`ax_products`, à exécuter une fois — plus, **en commentaire et à ne pas jouer sans décision**, le retrait de `site_title` | oui |
| `sql/promo-stock-b.sql` | les colonnes prix promo, période et Stock B d'`ax_products`, à exécuter une fois | oui |
| `sql/web-links.sql` | la colonne `web_links` d'`ax_products` — liens et vidéos de la fiche, à exécuter une fois | oui |
| `sql/commercial-state.sql` | la colonne `commercial_state` d'`ax_products` — occasion et location, à exécuter une fois | oui |
| `sql/featured.sql` | les colonnes `featured` et `featured_label` d'`ax_products` — la pastille de vitrine et son texte, à exécuter une fois | oui |
| `sql/availability.sql` | la colonne `availability_label` d'`ax_products` — le message affiché quand le stock est à zéro, à exécuter une fois **avant** de déposer `products-sync.php` et `catalog.php` | oui |
| `lib/availability.php` | la règle du message de disponibilité, **incluse** par `products-sync.php` et `catalog.php` — à déposer avec eux | oui |
| `tests/availability-test.php` | tests de `lib/availability.php`, `php server/tests/availability-test.php` — **ne pas déposer** | oui |
| `lib/featured.php` | la règle du libellé de pastille, **incluse** par `products-sync.php` et `catalog.php` — à déposer avec eux | oui |
| `tests/featured-test.php` | tests de `lib/featured.php`, `php server/tests/featured-test.php` — **ne pas déposer** | oui |
| `lib/web-links.php` | la règle des liens de fiche, **incluse** par `products-sync.php` et `catalog.php` — à déposer avec eux | oui |
| `tests/web-links-test.php` | tests de `lib/web-links.php`, `php server/tests/web-links-test.php` — **ne pas déposer** | oui |
| `lib/promo.php` | la règle de période des promos, **incluse** par `products-sync.php` et `catalog.php` — à déposer avec eux | oui |
| `tests/promo-test.php` | tests de `lib/promo.php`, `php server/tests/promo-test.php` — **ne pas déposer** | oui |
| `config/config.php.example` | modèle de configuration | oui |
| `config/config.php` | la configuration réelle, **avec la clé** | **non** (`.gitignore`) |
| `config/.htaccess` | interdit l'accès HTTP au dossier de configuration | oui |
| `site/htaccess-racine.conf` | le `.htaccess` de la **racine web**, en entier — à déposer renommé `.htaccess` | oui |

## Le cache du navigateur

**Mesuré le 16 septembre 2026 :** ni `/` (index.html), ni `/assets/*`, ni
`/data/menu.json` ne renvoient de `Cache-Control`. Apache ne pose qu'un `ETag`
et un `Last-Modified`, et le navigateur applique alors son **cache
heuristique** — environ 10 % du temps écoulé depuis `Last-Modified`. Un
`index.html` déposé cinq jours plus tôt est donc réutilisé pendant des heures
**sans même revalider**, et le visiteur reste sur l'ANCIEN bundle entier : c'est
ce qui oblige à faire Ctrl+F5 après une mise en ligne.

Le correctif est dans [`site/htaccess-racine.conf`](site/htaccess-racine.conf),
qui est le `.htaccess` de la racine **en entier** : il reprend les règles de
réécriture du bundle — `/produit/:slug` rend l'application — et y ajoute les
en-têtes. **Garder une copie de l'ancien avant de l'écraser.**

Trois règles, et une interdiction :

| Ce que ça vise | Règle | Pourquoi |
|---|---|---|
| `/assets/*` et `/frontend/assets/*` (par `SetEnvIf` : `<LocationMatch>` est interdit en `.htaccess` et y provoque un 500) | `max-age=31536000, immutable` | Vite met une empreinte dans le nom : un build produit un nouveau NOM, jamais un nouveau contenu sous le même nom |
| `index.html` | `no-cache, must-revalidate` | seul fichier qui désigne l'empreinte du jour ; `no-cache` fait revalider, pas retélécharger — Apache répond 304 |
| `menu.json` | `no-cache, must-revalidate` | réécrit à chaque « Publier le menu » |
| **les images du catalogue** | **aucune règle** | leur chemin est CALCULÉ, `<kind>/<legacy_id>/<rang>.<ext>` : remplacer une photo réécrit le MÊME nom. Les figer rendrait tout changement de visuel invisible |

Ce qui reste hors de portée d'Apache, et qu'on laisse tel quel : le menu est en
cache `localStorage` **cinq minutes** côté site (`src/utils/cache.js`), et
`catalog.php` pose lui-même `public, max-age=300`. Cinq minutes est le bon ordre
de grandeur pour une vitrine ; abaisser le second ferait exécuter du PHP et du
MySQL à chaque visiteur sur un mutualisé. Il n'y a **aucun service worker** dans
le bundle — rien ne survit donc hors du contrôle d'Apache.

**Audit de vitesse du 16 décembre 2026** — trois corrections, mesures dans le
message du commit de chacune :

- **`immutable` ne vise plus que les noms hachés.** Le motif d'avant figeait
  aussi `assets/fonts/`, `assets/images/` et `assets/videos-magasin/`, recopiés
  de `public/` SANS empreinte : remplacer `Hero_havana-min.webp` serait resté
  invisible un an. Ils retombent sur `ETag` + `Last-Modified`.
- **Compression** (`mod_deflate`) du JS, du CSS, du JSON — `menu.json` et
  `catalog.php` compris —, du SVG et de l'ICO. Seul le HTML était compressé.
- **`catalog.php`** pose un `ETag` et répond 304, revalide en arrière-plan
  pendant une heure après ses cinq minutes (`stale-while-revalidate`), et ne
  met plus jamais une erreur 5xx en cache (`lib/cache-http.php`).

Vérifier après dépôt (`curl.exe` sous PowerShell) :

```bash
curl -sI -H 'Accept-Encoding: gzip' https://axemusique.shop/assets/<le index-*.js du jour>   # Content-Encoding: gzip + immutable
curl -sI https://axemusique.shop/assets/images/Hero_havana-min.webp                          # PAS d'immutable
curl -sI -H 'Accept-Encoding: gzip' 'https://axemusique.shop/server/api/catalog.php?action=stats'  # gzip + ETag
```

## WordPress est coupé — 16 septembre 2026

`axe.5sensprod.com` répond **403 sur tout**, par la première règle de
[`site/htaccess-racine.conf`](site/htaccess-racine.conf). Décision du
propriétaire, prise une fois la migration terminée.

**Ce qui l'a permis**, mesuré le même jour sur le bundle réellement en
production (`/assets/index-BN-0HNVh.js`) et non sur les sources :

| Cherché dans le bundle en ligne | Occurrences |
|---|---|
| `wp-json` | 0 |
| `wp-content` | 0 |
| clés WooCommerce (`ck_`, `cs_`) | 0 |

L'appel `wp-json/wp/v2/site-data` à chaque page a disparu, et les clés
WooCommerce ne sont plus dans le bundle : le **chantier B** de `CLAUDE.md` est
clos par les faits. Le site ne lit plus que `/data/menu.json` et
`server/api/catalog.php`.

**La règle est en PREMIER, et elle coupe même les fichiers existants.** Retirer
seulement les anciennes réécritures n'aurait pas suffi : Apache aurait continué
à servir l'`index.php` de WordPress par `DirectoryIndex`, et `/wp-admin/` de
même.

**C'est réversible, et l'installation reste sur le disque** — remettre le bloc
WordPress de l'ancien fichier suffit. Deux conséquences à connaître avant de
s'y fier : la médiathèque REST du sous-domaine, qui servait de source d'images,
ne répond plus ; et les moteurs désindexeront le sous-domaine.

**Deux endpoints pour le catalogue, et deux régimes.** `products-sync.php`
écrit et exige la clé ; `catalog.php` lit et n'en veut aucune — son consommateur
est un bundle public, où un secret serait lisible de tous. Voir le bloc
« L'endpoint de lecture du catalogue est public et sans clé » de
[`docs/DECISIONS.md`](../docs/DECISIONS.md).

**`images-sync.php` est un TROISIÈME script, déposé le 19 août 2026**, et non
une action de plus dans `products-sync.php` : le lot d'entités plafonne à
1 Mio (§6 du contrat) quand **une seule image de catégorie pèse 1 Mo en moyenne
et 2,7 Mo au pire** (mesuré). Les octets ne peuvent pas voyager par la route
qui porte les entités. Il partage la clé `catalog_api_key` — même base, même
portée d'écriture — et lit deux réglages de plus, `media_root` et
`media_base_url`.

Il écrit **les octets d'abord, la ligne SQL ensuite** : tant que la ligne est
vide, le site n'affiche rien, ce qu'il fait déjà ; l'ordre inverse montrerait
des images cassées à un visiteur. Un envoi porte TOUTES les images d'une
entité, jamais une seule, ce qui rend le retrait possible sans jamais
supprimer. Mécanisme :
[`16-conception-images.md`](../frontend/modules/site/PocketSite-docs/16-conception-images.md).

**`categories-cleanup.php` est un OUTIL, pas un endpoint du contrat.** Il ne
s'appelle pas depuis PocketApp : il se déclenche à la main, avec la clé du
catalogue, quand on doit retirer de la base des catégories qui n'y ont plus
leur place. Le cas qui l'a motivé, le 9 septembre 2026 : douze rayons
`rayon_*`, restes d'un essai de refonte de l'arbre abandonné depuis
(`RefondreCategories` est faux par défaut, `backend/catalog/mapping/appliquer.go`),
disputaient leur slug à de vraies catégories — six rubriques du menu tombaient
sur un rayon vide et affichaient « 0 produit ».

`GET` relève, `POST` sans rien ne fait que relever aussi, `POST ?confirm=1`
supprime. Il refuse toute ligne qui porte un produit, une sous-catégorie ou des
images sur le miroir, et dit lesquelles il a refusées et pourquoi.

Le correctif de `catalog.php` qui l'accompagne — départager un slug ambigu par
le nombre de produits de la branche — reste en place et **doit y rester** : cet
outil retire les lignes d'aujourd'hui, il n'empêche pas une collision de
revenir le jour où la refonte est décidée.

⚠️ `media_root` est sous la racine web : **tout ce qui s'y écrit est servi par
Apache**. C'est pourquoi le script n'accepte qu'une liste fermée d'extensions
et ne laisse aucun nom venu du client toucher le disque — le nom distant est
calculé, `<kind>/<legacy_id>/<rang>.<ext>`.

**Prix promo et Stock B — ordre de dépôt (11 septembre 2026).** Trois gestes, dans
cet ordre, et le premier ne se rattrape pas en sens inverse :

1. passer `sql/promo-stock-b.sql` dans phpMyAdmin ;
2. déposer `lib/promo.php` (nouveau dossier `server/lib/`) ;
3. déposer `api/products-sync.php` et `api/catalog.php`.

Déposés avant les colonnes, les deux scripts tombent en erreur SQL — **catalogue
public compris**. Déposés sans `lib/`, ils tombent en erreur 500. Vérifier ensuite
que `catalog.php?action=latest&limit=1` rend bien `promo` et `stock_b`.

**Liens et vidéos de fiche — ordre de dépôt (15 septembre 2026).** Les mêmes
trois gestes, dans le même ordre, et pour les mêmes raisons :

1. passer `sql/web-links.sql` dans phpMyAdmin ;
2. déposer `lib/web-links.php` ;
3. déposer `api/products-sync.php` et `api/catalog.php`.

Vérifier ensuite que `catalog.php?action=product&slug=<une fiche>` rend bien une
clé `links` — tableau vide tant qu'aucun lien n'a été exporté, ce qui est
l'état normal de tout le catalogue le premier jour.

**Message de disponibilité — ordre de dépôt (24 septembre 2026).** Les mêmes
trois gestes, dans le même ordre, et pour les mêmes raisons :

1. passer `sql/availability.sql` dans phpMyAdmin ;
2. déposer `lib/availability.php` ;
3. déposer `api/products-sync.php` et `api/catalog.php`.

Vérifier ensuite que `catalog.php?action=latest&limit=1` rend bien une clé
`availability` — `null` pour presque tout le catalogue, ce qui est l'état normal
tant qu'aucun message n'a été exporté. Puis, sur une fiche à stock 0 dont le
message a été exporté, qu'elle rend `{ "label": … }`.

**`sql/schema.sql` est revenu le 11 août 2026, pour le catalogue** — les quatre
tables `ax_products`, `ax_categories`, `ax_brands` et `ax_product_categories`.
Ce n'est pas le retour de celui d'avant : le paragraphe ci-dessous annonçait
justement un schéma « qui n'a rien à voir », et c'est celui-là. La clé y est
`legacy_id`, jamais l'identifiant PocketBase — §1 du contrat.

**`schema.sql` a été supprimé le 10 août 2026.** Il décrivait le stockage du
*menu* en MySQL — l'option C de §4.3 de l'audit — et cette piste est abandonnée :
le menu tient en quelques kilo-octets, le fichier statique lui convient, et
aucun des quatre déclencheurs de §4.5 n'a été atteint après mise en production.

Le garder aurait été trompeur pour la mission suivante — sortir le **catalogue**
de WooCommerce —, qui aura bien besoin d'une base SQL, mais d'un schéma qui n'a
rien à voir avec celui-là. Voir le bloc « Le menu reste en JSON statique » de
`docs/DECISIONS.md`.

---

## Déploiement — fait le 7 août 2026

**Déployé et validé en conditions réelles sur le mutualisé le 7 août 2026.** Ce
qui suit est la marche à suivre telle qu'elle a effectivement fonctionné, pas
une proposition. Le FTP sert à **déposer le script**, une seule fois ; il n'est
pas le canal de publication — une fois en place, PocketApp publie en POST
(ticket 6).

### 1. L'arborescence en ligne

À la racine web d'axemusique.shop (le répertoire qui contient le `.htaccess`
racine et `frontend/`) :

```
racine web/
  .htaccess                 ← copie de server/site/htaccess-racine.conf
  index.php                 ← WordPress, plus servi depuis le 2026-09-16
  wp-config.php
  wp-admin/  wp-content/  wp-includes/

  frontend/                 ← le build React, c'est LUI que sert le site
    index.html
    assets/

  server/                   ← la couche serveur PocketApp
    api/
      publish-menu.php      ← copie de server/api/publish-menu.php
    config/
      .htaccess             ← copie de server/config/.htaccess
      config.php            ← créé sur place, PAS versionné

  data/
    menu.json               ← créé par le script, pas par vous
```

**Le build est dans `frontend/`, et non plus dans `axemusique-react/`.** Ce
dernier était le frontend de l'époque WordPress ; ce document le nommait encore
jusqu'au 16 septembre 2026. C'est `frontend/` que désignent les réécritures de
[`site/htaccess-racine.conf`](site/htaccess-racine.conf), et ce nom-là qui fait
foi.

**Le dossier en ligne porte le même nom que celui du dépôt : `server/`.** C'est
délibéré — un fichier se redépose au même chemin sans traduction mentale. Le
`/pocketapp/` d'une version antérieure de ce document n'a pas été retenu ; il
n'apportait rien.

Le dossier `data/` doit exister et être **inscriptible par PHP** (`755`, ou
`775` selon la configuration de l'hébergeur). C'est la seule permission à
régler. **`menu.json` n'est pas à créer à la main** : le script l'écrit — c'est
vérifié, la première publication réelle l'a créé de zéro.

`server/` est hors de `wp-content/`, comme `data/` : une mise à jour ou une
restauration WordPress ne les balaie pas (§1 du contrat).

### Les deux URL

```
POST https://axemusique.shop/server/api/publish-menu.php    ← publication
GET  https://axemusique.shop/data/menu.json                 ← lecture statique
```

La seconde est celle du contrat (§1), et elle ne bouge pas. La première est à
reporter dans PocketApp au ticket 6.

### 2. Fabriquer une clé

Sur le poste, ou dans n'importe quel PHP :

```bash
php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
```

À défaut de PHP local :

```bash
openssl rand -hex 32
```

### 3. Écrire `config.php` sur le serveur

Copier `config/config.php.example` en `config/config.php` **sur le serveur**,
puis remplir deux valeurs :

- `api_key` : la clé fabriquée à l'étape 2 ;
- `target_file` : le chemin **système** de `menu.json` — pas l'URL. C'est le
  fichier physique, dont `https://axemusique.shop/data/menu.json` est la
  représentation publique.

  Avec l'arborescence retenue, `config.php` étant dans `server/config/`, la
  forme robuste est **dérivée de `__DIR__`** plutôt qu'écrite en dur :

  ```php
  'target_file' => __DIR__ . '/../../data/menu.json',
  ```

  Un chemin relatif nu (`../../data/menu.json`) fonctionne aussi, mais il dépend
  du répertoire courant de PHP, que l'hébergeur peut changer sans prévenir.
  `__DIR__` ne dépend de rien. Un chemin absolu en dur
  (`/home/<compte>/public_html/data/menu.json`) marche également et casse le
  jour d'un changement d'hébergeur.

La clé est ensuite à reporter côté PocketApp au **ticket 6**. Ce dépôt ne la
contient jamais : `config/config.php` est ignoré par Git.

### 4. Vérifier que la desserte statique est bien là

Le `.htaccess` racine du serveur distant a été lu à l'occasion du ticket 3 : ses
deux règles de réécriture sont gardées par `RewriteCond %{REQUEST_FILENAME} !-f`,
donc un fichier réellement présent est servi tel quel. Rien à modifier. Le test
de l'étape suivante le confirme de toute façon.

---

## Vérification — comment savoir que ça marche

Rien n'appelle l'endpoint avant le ticket 6 : ces tests sont le seul moyen de
constater qu'il fonctionne. Remplacer `LA_CLE` par la clé de `config.php`.

Les six premiers doivent **échouer**. C'est le but : un endpoint qui accepte
tout n'est pas un endpoint validé.

> **Passés en réel sur le mutualisé le 7 août 2026.** Constaté : `405` sur GET
> et HEAD, `401` sans clé et avec une mauvaise clé, `400` sur JSON invalide,
> `422` sur `contractVersion: 2` avec le message
> `contractVersion 2 inconnue de ce script (connues : 1).`, et `200` sur un
> document conforme — `{"ok":true,"bytes":340,"items":1,…}`, avec création de
> `data/menu.json` de zéro.
>
> Ce qu'établit la publication réussie, au-delà du code : Apache dessert bien
> `publish-menu.php`, PHP lit `server/config/config.php`, **l'hébergeur propage
> l'en-tête `X-API-Key`** (le repli `RewriteRule` décrit plus bas n'est pas
> nécessaire), `data/` est inscriptible, et le renommage atomique aboutit.
>
> Sous PowerShell, voir la section dédiée plus bas : `curl` y est un alias
> d'`Invoke-WebRequest` et les commandes ci-dessous ne marchent pas telles
> quelles.

### 1. Sans clé → 401

```bash
curl -i -X POST https://axemusique.shop/server/api/publish-menu.php -d '{}'
```

### 2. En GET → 405

```bash
curl -i https://axemusique.shop/server/api/publish-menu.php
```

### 3. JSON invalide → 400

```bash
curl -i -X POST -H "X-API-Key: LA_CLE" --data 'pas du json' https://axemusique.shop/server/api/publish-menu.php
```

### 4. Version de format inconnue → 422

```bash
curl -i -X POST -H "X-API-Key: LA_CLE" --data '{"contractVersion":2,"publishedAt":"2026-08-07T10:00:00Z","menu":{"name":"Menu Principal","items":[]}}' https://axemusique.shop/server/api/publish-menu.php
```

La réponse doit dire `contractVersion 2 inconnue`. C'est le point qui ne se
rattrape pas : un endpoint qui accepte une version qu'il ne connaît pas écrit un
fichier que le site ne saura pas lire, et le contrat perd sa raison d'être.

### 5. Parent orphelin → 422

```bash
curl -i -X POST -H "X-API-Key: LA_CLE" --data '{"contractVersion":1,"publishedAt":"2026-08-07T10:00:00Z","menu":{"name":"Menu Principal","items":[{"id":"a","title":"Orphelin","url":"/x","parent":"fantome","ref":null}]}}' https://axemusique.shop/server/api/publish-menu.php
```

### 6. Identifiants en double → 422

```bash
curl -i -X POST -H "X-API-Key: LA_CLE" --data '{"contractVersion":1,"publishedAt":"2026-08-07T10:00:00Z","menu":{"name":"Menu Principal","items":[{"id":"a","title":"Un","url":"/1","parent":null,"ref":null},{"id":"a","title":"Deux","url":"/2","parent":null,"ref":null}]}}' https://axemusique.shop/server/api/publish-menu.php
```

### 7. Document valide → 200, et le fichier apparaît

C'est l'exemple de §2 du contrat, mot pour mot.

```bash
curl -i -X POST -H "X-API-Key: LA_CLE" --data '{"contractVersion":1,"publishedAt":"2026-08-06T14:32:11Z","menu":{"name":"Menu Principal","items":[{"id":"k3f9d2m1x8a7b0c","title":"Accueil","url":"/","parent":null,"ref":null},{"id":"p7q2w9e4r1t6y3u","title":"Instruments","url":"#","parent":null,"ref":null},{"id":"z5x8c1v4b7n0m3q","title":"Guitares","url":"/categorie-produit/guitares","parent":"p7q2w9e4r1t6y3u","ref":{"type":"category","id":"142"}}]}}' https://axemusique.shop/server/api/publish-menu.php
```

Réponse attendue : `{"ok":true,"bytes":…,"items":3,…}`.

### 8. Le fichier est lisible en statique, sans PHP

```bash
curl -i https://axemusique.shop/data/menu.json
```

Doit renvoyer `200` et le JSON. Si c'est une page WordPress ou l'`index.html` de
React qui revient, le fichier n'a pas été écrit là où le `.htaccess` le laisse
passer : vérifier `target_file`.

### 9. L'écriture est atomique

Impossible à observer en une commande ; c'est une propriété du code, pas un
comportement à provoquer. Ce qui se vérifie : republier l'étape 7 en boucle
pendant qu'on lit l'étape 8 en boucle ne doit **jamais** renvoyer un JSON
tronqué. Le mécanisme est `tempnam()` dans le répertoire de destination, puis
`rename()` — atomique parce que source et cible sont sur le même système de
fichiers.

Si `target_file` était un jour déplacé sur un autre point de montage, cette
garantie tomberait sans erreur visible.

### En cas de refus incompris

Chaque réponse d'erreur porte un tableau `errors` avec **toutes** les
divergences trouvées, pas seulement la première. C'est ce qu'il faut lire.

Si l'authentification échoue alors que la clé est bonne : certains mutualisés ne
propagent pas les en-têtes non standard. Le script regarde `HTTP_X_API_KEY`,
`REDIRECT_HTTP_X_API_KEY` et `apache_request_headers()`. Si aucune des trois ne
porte la valeur, il faut une ligne
`RewriteRule .* - [E=HTTP_X_API_KEY:%{HTTP:X-API-Key}]` dans un `.htaccess` de
`server/` — à ne poser qu'après avoir constaté le problème. **Constaté le 7 août
2026 : ce n'est pas nécessaire sur cet hébergeur**, l'en-tête passe.

---

## Tester depuis Windows PowerShell

Deux pièges, tous deux rencontrés le 7 août 2026.

**`curl` est un alias d'`Invoke-WebRequest`.** Écrire `curl.exe` explicitement,
sinon les options ci-dessus ne veulent rien dire.

**Le quoting PowerShell abîme un gros JSON passé en ligne de commande.** Passer
par un fichier. La méthode qui a fonctionné :

```powershell
$body = @{ contractVersion = 1; publishedAt = "2026-08-07T16:42:00Z"; menu = @{ name = "Menu Principal"; items = @(@{ id = "accueil"; title = "Accueil"; url = "/"; parent = $null; ref = $null }) } } | ConvertTo-Json -Depth 10 -Compress
```

```powershell
[System.IO.File]::WriteAllText("$PWD\body.json", $body, [System.Text.UTF8Encoding]::new($false))
```

L'encodeur explicite **sans BOM** n'est pas un détail : `Out-File` ajoute un BOM
UTF-8 que `json_decode()` refuse, et l'endpoint répond alors `400 JSON invalide`
sur un document pourtant correct.

```powershell
curl.exe -i -H "X-API-Key: $apiKey" -H "Content-Type: application/json" --data-binary "@body.json" "https://axemusique.shop/server/api/publish-menu.php"
```

Charger la clé sans l'écrire dans l'historique du terminal :

```powershell
$apiKey = Read-Host "Cle API"
```

Puis contrôler sans l'afficher — une clé issue d'`openssl rand -hex 32` fait 64
caractères :

```powershell
$apiKey.Length
```

---

## Une couche anti-bot filtre les requêtes avant Apache

**Constaté le 10 août 2026, en cherchant pourquoi la publication échouait alors
que tous les tests `curl` passaient.**

L'hébergement place un filtre devant Apache — ses en-têtes `X-WS-Origin` et
`X-WS-RateLimit-*` apparaissent sur toute réponse. Il **rejette l'agent
utilisateur par défaut de Go**. À clé, URL et corps rigoureusement identiques :

| `User-Agent` | Réponse |
|---|---|
| `Go-http-client/1.1` | `503` + page HTML « The page is temporarily unavailable » |
| `curl/8.0` | `422` JSON — la réponse normale de l'endpoint |
| `PocketApp/1.0 (publication menu)` | `422` JSON |

**Le symptôme est trompeur et coûteux à diagnostiquer** : le PHP n'est jamais
atteint, donc ni son journal, ni ses validations, ni aucun des tests de la
section précédente ne peuvent en témoigner — ils passent tous par `curl`, qui
envoie son propre agent. Côté PocketApp, cela remontait en « réponse inattendue
du serveur de publication ».

`backend/routes/site_publish_routes.go` pose donc un `User-Agent` explicite.
**Tout nouvel appel vers ce domaine doit en faire autant.**

**Ce que ça implique pour la suite :** l'endpoint est protégé par une couche
qu'on ne contrôle pas et dont les règles peuvent changer sans préavis — rythme
des requêtes, taille du corps, agent. La parade n'est pas de la deviner, c'est
de **remonter le corps de la réponse** plutôt qu'un message résumé, ce que fait
désormais la chaîne Go → React.

---

## Hygiène

- **Aucun script de diagnostic ne reste en ligne.** Un `debug-key.php` ou
  équivalent déposé le temps d'un test se supprime le test fini. Il n'y en a
  pas dans ce dépôt, et il ne doit pas y en avoir sur le serveur.
- **`server/config/config.php` ne remonte jamais dans Git** (`server/.gitignore`)
  et son dossier reste interdit en HTTP (`config/.htaccess`).
- **Une clé vue ailleurs que dans `config.php` est compromise** — terminal
  partagé, capture d'écran, ticket, conversation, historique de commandes. On la
  remplace, on ne la surveille pas.

---

## Ce que ce dossier ne fait pas

- **Pas de MySQL.** Le menu est un fichier, et le reste.
- **Pas de lecture.** Le site lit le fichier statique, pas un endpoint.
- **Pas d'historique, pas de retour arrière.** Une publication écrase la
  précédente. C'est le déclencheur n°2 de §4.5 qui fera basculer sur l'option C.
- **Pas d'authentification au-delà de `X-API-Key`.** §6 de l'audit le reporte
  explicitement.
- **Pas de dépôt FTP depuis PocketApp.** Le FTP dépose ce script, une fois.
  Ensuite, le canal est le POST.


## Le référencement (16 décembre 2026)

Le site est une SPA : jusque-là, toute URL rendait le même `index.html` de
480 octets — même titre, aucune description, `<div id="root">` vide — et
`/produit/n-importe-quoi` répondait 200. Facebook, Bing et une partie des
passages de Google n'exécutent pas le JavaScript.

Le repli SPA du `.htaccess` vise désormais `seo/page.php`, qui lit le
`frontend/index.html` **déposé** (les noms d'assets restent ceux du build) et
remplace son `<title>` par un `<head>` complet. Le `<body>` n'est pas touché :
React se monte comme avant.

- **Les titres sont ceux de `useTitrePage.js`** (dépôt du site) : Google retient
  le titre rendu par le JavaScript. Changer l'un, c'est changer l'autre.
- **Le site ne tombe jamais à cause du référencement** : base ou configuration
  indisponible, `index.html` est rendu intact, en 200.
- **Produit ou rayon inconnu : vrai 404.** `/produit/<id>` redirige en 301 vers
  `/produit/<slug>`. Un rayon sans produit publié reste en 200, `noindex`.
- **Une seule adresse** : `www` et `http` redirigent en 301 vers
  `https://axemusique.shop`, `server/` excepté (PocketApp y POSTe ; un 301
  ferait d'un POST un GET). Le passage en HTTPS teste le **port 80** : mesuré
  chez l'hébergeur (**IONOS**, pas OVH), HTTP arrive en 80, HTTPS en 443 avec
  `HTTPS=on`, sans proxy ni `X-Forwarded-*`.
- Le rayon d'un slug porté par plusieurs lignes est choisi par
  `rayons_choisir` (`lib/rayons.php`), **la même fonction que `catalog.php`**.
- Le magasin (adresse, horaires, téléphone) est écrit dans `seo_magasin()`,
  recopié des mentions légales et du pied de page du site.
- L'image de partage par défaut est le « A néon », `/icon-512.png`, déposée par
  le build du site avec les favicons.

## Le compteur de visites (16 décembre 2026)

Statistiques de visites **maison**, sans cookie ni IP : ni Matomo, ni GA4
(décision du propriétaire). Trois lots : W1 le serveur (ici), W2 le *beacon*
du site, W3 la route Go et la page `/stats/web` de PocketApp.

```
site ──sendBeacon POST {chemin, referrer}──▶ api/hit.php ──+1──▶ ax_web_pages / _sources / _devices
PocketApp ──GET + X-API-Key (stats_api_key)──▶ api/web-stats.php ──▶ JSON
```

- **Rien que des compteurs par jour** (`sql/web-stats.sql`) : ni IP, ni cookie,
  ni User-Agent, ni referrer complet, ni identifiant — ni en base, ni dans un
  journal. Le User-Agent ne sert qu'à écarter les robots et à classer
  l'appareil ; le referrer, qu'à nommer une source (un domaine **seul**).
  C'est l'exemption CNIL : pas de bannière. **Limite assumée : pages vues et
  entrées, pas de visiteurs uniques.**
- **Une entrée** = une vue dont le referrer est vide ou externe. Un referrer
  du site lui-même est de la navigation (`interne`). D'où la règle du lot W2 :
  à un changement de route de la SPA, envoyer en `referrer` l'adresse de la page
  précédente, jamais `document.referrer`, qui ne change pas.
- **Le jour est celui de Paris** (`promo_jour_paris()`).
- **Les routes sont celles du site** : `web_stats_page` passe par `seo_route`
  (`lib/seo.php`) — à déposer avec. Tout autre chemin compte en `autre`, et un
  slug de rayon ou de produit qui ne désigne aucune ligne aussi : un endpoint
  public n'écrit pas de texte arbitraire.
- **Sans clé, sans CORS** : un hit dont l'`Origin` n'est pas le site
  (`site_hosts`) est refusé en 403. Ce n'est pas une sécurité contre `curl`,
  c'est ce qui empêche une autre page de compter chez nous.
- **Réponse de `hit.php`** : `204` et un en-tête `X-Hit` (`compte`, `robot`,
  `prechargement`) pour vérifier à la main ; `400`, `403`, `405`, `413` pour un
  hit refusé ; `503` si la base manque. Aucun corps.
- **`web-stats.php`** : `?from=AAAA-MM-JJ&to=AAAA-MM-JJ&limit=50`, 30 derniers
  jours par défaut, 366 au plus. Rend `totals`, `days` (tous les jours, zéros
  compris), `pages` (avec le nom du produit ou du rayon ; slug ambigu départagé
  par `rayons_choisir`), `sources` et `devices` (avec leur part).
  ⚠️ Un iPad récent se présente comme un Mac et compte en `ordinateur`.

**Ordre de dépôt** : passer `sql/web-stats.sql`, ajouter `stats_api_key` à
`config.php`, puis déposer `lib/web-stats.php`, `api/hit.php` et
`api/web-stats.php`. Déposés avant les tables, les scripts répondent 503/500
sans rien casser du site.

## Les vignettes (16 décembre 2026)

Les grilles du site chargeaient les **originaux** : `/shop` téléchargeait 26 Mo
d'images, dont des JPEG de 3,7 Mo dans des cartes de 300 px (Lighthouse sur la
production). Le rang 0 d'un produit ou d'une catégorie a désormais deux
vignettes WebP, rangées à côté de l'original sous un nom calculé :

```
media/catalog/products/<legacy_id>/0.jpg        l'original, inchangé
media/catalog/products/<legacy_id>/0-320.webp   plus grand côté 320 px
media/catalog/products/<legacy_id>/0-640.webp   plus grand côté 640 px
```

- **Fabriquées par GD sur le mutualisé** (`lib/vignettes.php`), à la réception
  par `images-sync.php`, et pour les images déjà en ligne par `api/vignettes.php`.
  PocketApp n'envoie rien de plus et n'a rien à renvoyer.
- **La colonne `thumb_paths` fait foi**, comme `image_paths`. `catalog.php` la
  rend en `thumbs : {"320": url, "640": url}` ou `null` ; le site pose un
  `srcset` et, sans vignette, montre l'original comme avant.
- **Une vignette manquée n'est jamais une erreur** : GD absent, photo
  illisible, mémoire trop courte — `thumb_paths` reste NULL, l'envoi de
  l'original réussit quand même. La réponse d'`images-sync.php` le dit
  (`thumbs`, `thumbsError`).
- **Jamais `immutable`** : le nom ne change pas quand la photo change, comme
  pour l'original. Le ménage d'`images-sync.php` efface les vignettes qu'aucune
  liste ne désigne plus.
- **Mesuré sur 50 photos du catalogue** : 30 Mo d'originaux, 8,6 Ko en moyenne
  pour la 320, 25 Ko pour la 640 (5 sur 50 au-dessus de 50 Ko, 90 Ko au plus),
  0,4 à 2,6 s par photo sur le poste de développement, 82 Mo de mémoire au pic.

### Ordre de dépôt

1. **SQL** — passer `sql/vignettes.sql` dans phpMyAdmin. Avant cette colonne,
   `catalog.php` répondrait 500 et le site serait vide : c'est le premier geste.
2. **PHP** — déposer `lib/vignettes.php`, puis `api/images-sync.php`,
   `api/vignettes.php` et `api/catalog.php`.
3. **La sonde** — vérifier que le serveur sait faire du WebP (`gd` et `webp` à
   `true`). Sans cela, rien ne casse, mais aucune vignette ne sera fabriquée :
   ne pas déposer le site, il n'aurait rien à afficher de plus.
4. **Le rattrapage** — catégories puis produits, par lots (commandes plus bas).
   Le site en production montre déjà les vignettes au fur et à mesure : il
   n'attend pas le dist.
5. **dist** — construire et déposer le site (`npm run build` dans
   `frontend-wp`). Déposé AVANT le rattrapage, il marche aussi : sans
   `thumbs`, il montre l'original.

### Les commandes (PowerShell)

Charger la clé du catalogue (`catalog_api_key` de `config.php`) sans l'écrire
dans l'historique :

```powershell
$apiKey = Read-Host "Cle API du catalogue"
```

La sonde et l'état — ce que sait le serveur, et ce qui reste à faire :

```powershell
Invoke-RestMethod -Uri "https://axemusique.shop/server/api/vignettes.php" -Headers @{ "X-API-Key" = $apiKey } -UserAgent "PocketApp/1.0 (vignettes)" | ConvertTo-Json -Depth 5
```

Le rattrapage, catégories puis produits, dix entités par appel (un appel
s'arrête de lui-même après 20 s et rend le curseur où reprendre) :

```powershell
foreach ($kind in "categories", "products") { $after = ""; do { $r = Invoke-RestMethod -Method Post -Uri "https://axemusique.shop/server/api/vignettes.php" -Headers @{ "X-API-Key" = $apiKey } -UserAgent "PocketApp/1.0 (vignettes)" -Body @{ kind = $kind; after = $after; limit = 10 }; $after = $r.next; "{0} : {1} faites, {2} echecs, {3} s, curseur {4}" -f $kind, $r.faites, $r.echecs.Count, $r.secondes, $after } until ($r.done) }
```

Interrompu (coupure, 500) : relancer la même commande. Seules les entités sans
vignette sont reprises. Les échecs restent listés dans `echecs` avec leur
raison (`original_absent`, `illisible`, `trop_grande`, `chemin_inattendu`…) et
gardent l'original sur le site. `force = 1` dans le corps refait tout, après un
changement de taille ou de qualité.

