<?php
/**
 * Le référencement des pages du site — les RÈGLES, sans base ni HTTP.
 *
 * Écrit le 16 décembre 2026. Le site est une SPA : sans ce fichier, tout robot
 * qui n'exécute pas le JavaScript (Facebook, Bing, une partie des passages de
 * Google) voyait la même page vide, titrée « Axe Musique 100% musique », sur
 * toutes les URL — et `/produit/n-importe-quoi` répondait 200.
 *
 * `seo/page.php` lit la base, appelle ces fonctions pour décrire la page, et
 * injecte le résultat dans le `frontend/index.html` déposé. Tout ce qui est ici
 * est PUR et se teste en ligne de commande (`tests/seo-test.php`).
 *
 * ─── LES TITRES SONT CEUX DU SITE ──────────────────────────────────────────
 * Google exécute le JavaScript, et c'est alors le titre posé par
 * `src/hooks/useTitrePage.js` (dépôt du site) qu'il retient : « <titre> |
 * Axe Musique », ou « Axe Musique 100% musique » à l'accueil. Les titres
 * d'ici sont les MÊMES, sans quoi deux versions de la page se contrediraient.
 * Changer l'un, c'est changer l'autre. Description, canonique, Open Graph et
 * données structurées, eux, ne sont posés QUE par le serveur : React n'y
 * touche pas, ils restent dans la page rendue.
 *
 * PHP 7.4+, mbstring.
 */

declare(strict_types=1);

/** L'adresse canonique du site : HTTPS, sans `www` (le `.htaccess` y redirige). */
const SEO_SITE = 'https://axemusique.shop';

/** La marque, posée EN DERNIER dans un titre — comme `useTitrePage.js`. */
const SEO_MARQUE = 'Axe Musique';

/** Le titre de l'accueil — `TITRE_SITE` de `useTitrePage.js`. */
const SEO_TITRE_SITE = 'Axe Musique 100% musique';

/**
 * L'image par défaut d'un partage, et le logo du magasin : le « A néon »
 * (512 px), déposé à la racine par le build du site (`public/icon-512.png`).
 * Une page qui a sa propre image (fiche, rayon) la remplace.
 */
const SEO_IMAGE = SEO_SITE . '/icon-512.png';

/** Longueur visée d'une meta description : ce que Google affiche. */
const SEO_DESCRIPTION_MAX = 160;

/**
 * Le magasin, tel que l'écrivent les mentions légales et le pied de page du
 * site (`LegalPage.jsx`, `Footer.jsx`). Ce sont des faits publics ; s'ils
 * changent là-bas, ils changent ici.
 *
 * @return array<string,mixed>
 */
function seo_magasin(): array
{
    return [
        '@context'  => 'https://schema.org',
        '@type'     => 'MusicStore',
        '@id'       => SEO_SITE . '/#magasin',
        'name'      => SEO_MARQUE,
        'legalName' => 'SARL Galichet',
        'url'       => SEO_SITE . '/',
        'logo'      => SEO_IMAGE,
        'image'     => SEO_IMAGE,
        'telephone' => '+33 3 26 65 74 95',
        'email'     => 'contact@axemusique.shop',
        'address'   => [
            '@type'           => 'PostalAddress',
            'streetAddress'   => '4 rue Lochet',
            'postalCode'      => '51000',
            'addressLocality' => 'Châlons-en-Champagne',
            'addressCountry'  => 'FR',
        ],
        'openingHoursSpecification' => [
            [
                '@type'     => 'OpeningHoursSpecification',
                'dayOfWeek' => ['Monday'],
                'opens'     => '15:30',
                'closes'    => '19:00',
            ],
            [
                '@type'     => 'OpeningHoursSpecification',
                'dayOfWeek' => ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
                'opens'     => '10:00',
                'closes'    => '12:00',
            ],
            [
                '@type'     => 'OpeningHoursSpecification',
                'dayOfWeek' => ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
                'opens'     => '14:00',
                'closes'    => '19:00',
            ],
        ],
        'sameAs'    => ['https://www.facebook.com/AxeMusique51'],
    ];
}

// ---------------------------------------------------------------------------
// La route
// ---------------------------------------------------------------------------

/**
 * Ce que désigne une URL, d'après les routes de `App.jsx` (dépôt du site).
 *
 * `type` : accueil | boutique | mentions | rayon | produit | inconnu, plus
 * `redirection` quand l'URL doit en quitter une autre (rayon sans slug).
 * `page` n'a de sens que pour un rayon (`?page=N`, comme `AxeCategoryPage`).
 *
 * Le rayon se lit sur le DERNIER segment, exactement comme `slugFromPath` du
 * site : WordPress y mettait une hiérarchie, nos slugs sont plats.
 *
 * @return array{type: string, slug: string, page: int, redirection: ?string}
 */
function seo_route(string $requestUri): array
{
    $chemin = (string) (parse_url($requestUri, PHP_URL_PATH) ?? '/');
    $requete = (string) (parse_url($requestUri, PHP_URL_QUERY) ?? '');

    $segments = array_values(array_filter(
        array_map('rawurldecode', explode('/', $chemin)),
        static function (string $s): bool {
            return $s !== '';
        }
    ));

    $route = ['type' => 'inconnu', 'slug' => '', 'page' => 1, 'redirection' => null];

    if ($segments === []) {
        $route['type'] = 'accueil';
        return $route;
    }

    $tete = $segments[0];
    $n = count($segments);

    if ($n === 1 && $tete === 'shop') {
        $route['type'] = 'boutique';
    } elseif ($n === 1 && $tete === 'mentions-legales') {
        $route['type'] = 'mentions';
    } elseif ($n === 1 && $tete === 'recherche') {
        $route['type'] = 'recherche';
    } elseif ($tete === 'categorie-produit') {
        if ($n === 1) {
            $route['redirection'] = '/shop';
            return $route;
        }
        $route['type'] = 'rayon';
        $route['slug'] = $segments[$n - 1];

        parse_str($requete, $parametres);
        $page = isset($parametres['page']) && is_string($parametres['page']) ? (int) $parametres['page'] : 1;
        $route['page'] = max(1, $page);
    } elseif ($n === 2 && $tete === 'produit') {
        $route['type'] = 'produit';
        $route['slug'] = $segments[1];
    }

    // Un slug démesuré ou porteur de caractères de contrôle ne désigne rien.
    if ($route['slug'] !== '' && (strlen($route['slug']) > 255 || preg_match('/[\x00-\x1F\x7F]/', $route['slug']) === 1)) {
        $route['type'] = 'inconnu';
        $route['slug'] = '';
    }

    return $route;
}

/** L'URL publique d'un produit — `/produit/<slug>`, comme le site. */
function seo_url_produit(string $slug): string
{
    return SEO_SITE . '/produit/' . rawurlencode($slug);
}

/** L'URL publique d'un rayon — `/categorie-produit/<slug>`, comme le site. */
function seo_url_rayon(string $slug, int $page = 1): string
{
    return SEO_SITE . '/categorie-produit/' . rawurlencode($slug) . ($page > 1 ? '?page=' . $page : '');
}

// ---------------------------------------------------------------------------
// Le texte
// ---------------------------------------------------------------------------

/**
 * Un texte d'une ligne, tiré d'un HTML de fiche, coupé à `$max` caractères sur
 * un mot, avec « … » s'il a été coupé.
 *
 * Les balises deviennent des ESPACES avant d'être retirées : `strip_tags`
 * collerait « massifs.</p><p>Notre » en « massifs.Notre ».
 */
function seo_texte(?string $html, int $max = SEO_DESCRIPTION_MAX): string
{
    if ($html === null || $html === '') {
        return '';
    }

    $texte = preg_replace('/<[^>]*>/u', ' ', $html) ?? '';
    $texte = html_entity_decode($texte, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $texte = trim(preg_replace('/\s+/u', ' ', $texte) ?? '');

    if (mb_strlen($texte, 'UTF-8') <= $max) {
        return $texte;
    }

    $coupe = mb_substr($texte, 0, $max - 1, 'UTF-8');
    $espace = mb_strrpos($coupe, ' ', 0, 'UTF-8');
    if ($espace !== false && $espace > $max / 2) {
        $coupe = mb_substr($coupe, 0, $espace, 'UTF-8');
    }
    return rtrim($coupe, " \t,;:.-–") . '…';
}

/**
 * Un nom de catégorie tel qu'on le montre : sans l'astérisque de tête que
 * portent certaines catégories de la reprise (le site la retire aussi,
 * `AxeProductPage.jsx`).
 */
function seo_nom_rayon(string $nom): string
{
    return trim(preg_replace('/^\*\s*/u', '', $nom) ?? $nom);
}

/** Un prix en euros, à la française : « 1 249,00 € ». */
function seo_prix(float $prix): string
{
    return number_format($prix, 2, ',', ' ') . ' €';
}

/** Un titre de page — la règle de `useTitrePage.js`. */
function seo_titre(?string $titre): string
{
    return $titre !== null && $titre !== '' ? $titre . ' | ' . SEO_MARQUE : SEO_TITRE_SITE;
}

// ---------------------------------------------------------------------------
// Les pages
// ---------------------------------------------------------------------------
//
// Chaque fonction rend une DESCRIPTION de page :
//   statut       code HTTP
//   titre        le <title>
//   description  meta description ('' : absente)
//   canonique    URL canonique (null : absente)
//   robots       meta robots (null : absente, c'est-à-dire « index, follow »)
//   og           propriétés Open Graph supplémentaires (type, image…)
//   jsonld       liste de blocs de données structurées

/** @return array<string,mixed> */
function seo_page_accueil(): array
{
    return [
        'statut'      => 200,
        'titre'       => SEO_TITRE_SITE,
        'description' => 'Axe Musique, magasin d\'instruments de musique à Châlons-en-Champagne : '
            . 'guitares, pianos numériques, batteries, sonorisation, partitions et accessoires. '
            . '4 rue Lochet, 03 26 65 74 95.',
        'canonique'   => SEO_SITE . '/',
        'robots'      => null,
        'og'          => ['type' => 'website', 'image' => SEO_IMAGE],
        'jsonld'      => [
            seo_magasin(),
            [
                '@context'  => 'https://schema.org',
                '@type'     => 'WebSite',
                '@id'       => SEO_SITE . '/#site',
                'name'      => SEO_MARQUE,
                'url'       => SEO_SITE . '/',
                'inLanguage' => 'fr-FR',
                'publisher' => ['@id' => SEO_SITE . '/#magasin'],
            ],
        ],
    ];
}

/** @return array<string,mixed> */
function seo_page_boutique(): array
{
    return [
        'statut'      => 200,
        'titre'       => seo_titre('La Boutique'),
        'description' => 'Tout le catalogue d\'Axe Musique : instruments, sonorisation, accessoires '
            . 'et partitions, à découvrir en magasin à Châlons-en-Champagne.',
        'canonique'   => SEO_SITE . '/shop',
        'robots'      => null,
        'og'          => ['type' => 'website', 'image' => SEO_IMAGE],
        'jsonld'      => [seo_fil([['Accueil', SEO_SITE . '/'], ['Boutique', SEO_SITE . '/shop']])],
    ];
}

/** @return array<string,mixed> */
function seo_page_mentions(): array
{
    return [
        'statut'      => 200,
        'titre'       => seo_titre('Mentions légales'),
        'description' => 'Mentions légales du site d\'Axe Musique, SARL Galichet, 4 rue Lochet, 51000 Châlons-en-Champagne.',
        'canonique'   => SEO_SITE . '/mentions-legales',
        'robots'      => null,
        'og'          => ['type' => 'website', 'image' => SEO_IMAGE],
        'jsonld'      => [],
    ];
}

/**
 * La page de résultats de recherche (16 décembre 2026) : elle existe (200),
 * mais une page par saisie n'a rien à faire dans un index — `noindex`, et les
 * liens vers les produits restent suivis.
 */
function seo_page_recherche(): array
{
    return [
        'statut'      => 200,
        'titre'       => seo_titre('Recherche'),
        'description' => '',
        'canonique'   => null,
        'robots'      => 'noindex, follow',
        'og'          => [],
        'jsonld'      => [],
    ];
}

/**
 * Une URL qui ne désigne rien : un VRAI 404, que React habille de sa page
 * « introuvable ». `$titre` est celui que la page React posera.
 *
 * @return array<string,mixed>
 */
function seo_page_introuvable(string $titre = 'Page introuvable'): array
{
    return [
        'statut'      => 404,
        'titre'       => seo_titre($titre),
        'description' => '',
        'canonique'   => null,
        'robots'      => 'noindex',
        'og'          => [],
        'jsonld'      => [],
    ];
}

/**
 * Un fil d'Ariane en données structurées.
 *
 * @param list<array{0: string, 1: ?string}> $etapes  [nom, url] ; url null pour la page elle-même
 * @return array<string,mixed>
 */
function seo_fil(array $etapes): array
{
    $elements = [];
    foreach ($etapes as $i => $etape) {
        $element = ['@type' => 'ListItem', 'position' => $i + 1, 'name' => $etape[0]];
        if ($etape[1] !== null) {
            $element['item'] = $etape[1];
        }
        $elements[] = $element;
    }
    return ['@context' => 'https://schema.org', '@type' => 'BreadcrumbList', 'itemListElement' => $elements];
}

/**
 * La fiche produit.
 *
 * `$produit` porte les colonnes de `ax_products` lues par `seo/page.php`, plus
 * `brand_name`. `$images` est la liste ordonnée des URL (rang 0 d'abord),
 * `$rayon` la catégorie du fil d'Ariane — choisie comme le site : la première
 * qui n'est pas « occasions ». `$promo` est le résultat de `promo_active()`.
 *
 * Disponibilité : en stock si le neuf OU le Stock B en a (la caisse vend les
 * deux) ; sinon « sur commande » (`BackOrder`) — le site affiche « Réappro » ou
 * le message saisi, jamais « épuisé ». Une LOCATION n'a pas d'offre : son prix
 * n'est pas un prix de vente. Un prix nul non plus.
 *
 * @param array<string,mixed> $produit
 * @param list<string> $images
 * @param array{name: string, slug: ?string}|null $rayon
 * @param array{price_ttc: float, ends_on: ?string}|null $promo
 * @return array<string,mixed>
 */
function seo_page_produit(array $produit, array $images, ?array $rayon, ?array $promo): array
{
    $nom = (string) $produit['name'];
    $slug = (string) $produit['slug'];
    $url = seo_url_produit($slug);
    $marque = ($produit['brand_name'] ?? null) !== null ? (string) $produit['brand_name'] : null;
    $prix = $promo !== null ? (float) $promo['price_ttc'] : (float) $produit['price_ttc'];
    $etat = (string) ($produit['commercial_state'] ?? '');

    $description = seo_texte($produit['description'] ?? null);
    if (mb_strlen($description, 'UTF-8') < 50) {
        $description = seo_texte(
            $nom . ($marque !== null && stripos($nom, $marque) === false ? ' ' . $marque : '')
            . ($prix > 0 && $etat !== 'rental' ? ', ' . seo_prix($prix) : '')
            . ', chez Axe Musique, magasin de musique à Châlons-en-Champagne.'
        );
    }

    $donnees = [
        '@context' => 'https://schema.org',
        '@type'    => 'Product',
        'name'     => $nom,
        'url'      => $url,
    ];
    $texteComplet = seo_texte($produit['description'] ?? null, 5000);
    if ($texteComplet !== '') {
        $donnees['description'] = $texteComplet;
    }
    if (($produit['sku'] ?? null) !== null && (string) $produit['sku'] !== '') {
        $donnees['sku'] = (string) $produit['sku'];
    }
    if ($marque !== null) {
        $donnees['brand'] = ['@type' => 'Brand', 'name' => $marque];
    }
    if ($images !== []) {
        $donnees['image'] = $images;
    }

    $og = ['type' => 'product'];

    if ($etat !== 'rental' && $prix > 0) {
        $enStock = (int) ($produit['stock'] ?? 0) > 0 || (int) ($produit['stock_b'] ?? 0) > 0;
        $offre = [
            '@type'         => 'Offer',
            'url'           => $url,
            'price'         => number_format($prix, 2, '.', ''),
            'priceCurrency' => 'EUR',
            'availability'  => $enStock ? 'https://schema.org/InStock' : 'https://schema.org/BackOrder',
            'itemCondition' => $etat === 'used' ? 'https://schema.org/UsedCondition' : 'https://schema.org/NewCondition',
            'seller'        => ['@id' => SEO_SITE . '/#magasin'],
        ];
        if ($promo !== null && ($promo['ends_on'] ?? null) !== null) {
            $offre['priceValidUntil'] = (string) $promo['ends_on'];
        }
        $donnees['offers'] = $offre;

        $og['product:price:amount'] = number_format($prix, 2, '.', '');
        $og['product:price:currency'] = 'EUR';
    }

    $og['image'] = $images[0] ?? SEO_IMAGE;

    $fil = [['Accueil', SEO_SITE . '/'], ['Boutique', SEO_SITE . '/shop']];
    if ($rayon !== null && ($rayon['slug'] ?? null) !== null && $rayon['slug'] !== '') {
        $fil[] = [seo_nom_rayon((string) $rayon['name']), seo_url_rayon((string) $rayon['slug'])];
    }
    $fil[] = [$nom, null];

    return [
        'statut'      => 200,
        'titre'       => seo_titre($nom),
        'description' => $description,
        'canonique'   => $url,
        'robots'      => null,
        'og'          => $og,
        'jsonld'      => [$donnees, seo_fil($fil)],
    ];
}

/**
 * La page d'un rayon.
 *
 * Un rayon SANS produit publié dans sa branche existe pour le site (la page
 * s'affiche, vide) mais n'a rien à offrir à un moteur : 200, `noindex`, et il
 * n'entre pas au sitemap. La page 2 et suivantes ont leur propre canonique :
 * elles montrent d'autres produits.
 *
 * @param array<string,mixed> $rayon  legacy_id, name, slug, description
 * @param list<array{id: string, name: string, slug: ?string}> $ancetres  de la racine au parent
 * @return array<string,mixed>
 */
function seo_page_rayon(array $rayon, array $ancetres, int $total, int $page, ?string $image): array
{
    $nom = seo_nom_rayon((string) $rayon['name']);
    $slug = (string) $rayon['slug'];
    $url = seo_url_rayon($slug, $page);

    $description = seo_texte($rayon['description'] ?? null);
    if (mb_strlen($description, 'UTF-8') < 50) {
        $description = $nom . ($total > 0 ? ' : ' . $total . ' produit' . ($total > 1 ? 's' : '') . ' à découvrir' : '')
            . ' chez Axe Musique, magasin de musique à Châlons-en-Champagne.';
    }
    if ($page > 1) {
        $description = seo_texte('Page ' . $page . ' — ' . $description);
    }

    $fil = [['Accueil', SEO_SITE . '/']];
    foreach ($ancetres as $ancetre) {
        if ($ancetre['slug'] !== null && $ancetre['slug'] !== '') {
            $fil[] = [seo_nom_rayon($ancetre['name']), seo_url_rayon($ancetre['slug'])];
        }
    }
    $fil[] = [$nom, null];

    $og = ['type' => 'website', 'image' => $image ?? SEO_IMAGE];

    return [
        'statut'      => 200,
        'titre'       => seo_titre($nom),
        'description' => $description,
        'canonique'   => $url,
        'robots'      => $total > 0 ? null : 'noindex, follow',
        'og'          => $og,
        'jsonld'      => [
            [
                '@context'    => 'https://schema.org',
                '@type'       => 'CollectionPage',
                'name'        => $nom,
                'url'         => $url,
                'description' => $description,
                'isPartOf'    => ['@id' => SEO_SITE . '/#site'],
            ],
            seo_fil($fil),
        ],
    ];
}

// ---------------------------------------------------------------------------
// Le HTML
// ---------------------------------------------------------------------------

function seo_echapper(string $texte): string
{
    return htmlspecialchars($texte, ENT_QUOTES | ENT_SUBSTITUTE | ENT_HTML5, 'UTF-8');
}

/**
 * Un bloc JSON-LD. `JSON_HEX_TAG` fait de `</script>` un `</script>` :
 * une description de fiche ne peut pas refermer la balise.
 *
 * @param array<string,mixed> $donnees
 */
function seo_json_ld(array $donnees): string
{
    $json = json_encode(
        $donnees,
        JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_INVALID_UTF8_SUBSTITUTE
    );
    return $json === false ? '' : '<script type="application/ld+json">' . $json . '</script>';
}

/**
 * Les balises du <head> pour une description de page.
 *
 * @param array<string,mixed> $page
 */
function seo_tete(array $page): string
{
    $lignes = ['<title>' . seo_echapper((string) $page['titre']) . '</title>'];

    $description = (string) ($page['description'] ?? '');
    if ($description !== '') {
        $lignes[] = '<meta name="description" content="' . seo_echapper($description) . '" />';
    }
    if (($page['robots'] ?? null) !== null) {
        $lignes[] = '<meta name="robots" content="' . seo_echapper((string) $page['robots']) . '" />';
    }
    $canonique = $page['canonique'] ?? null;
    if ($canonique !== null) {
        $lignes[] = '<link rel="canonical" href="' . seo_echapper((string) $canonique) . '" />';
    }

    // Open Graph : seulement pour une page qui existe. Facebook lit ces balises
    // sans exécuter le JavaScript — c'est ce qui fait l'aperçu d'un partage.
    if ((int) $page['statut'] === 200) {
        $og = array_merge(
            [
                'site_name'   => SEO_MARQUE,
                'locale'      => 'fr_FR',
                'title'       => (string) $page['titre'],
                'description' => $description,
                'url'         => $canonique,
            ],
            is_array($page['og'] ?? null) ? $page['og'] : []
        );
        foreach ($og as $propriete => $valeur) {
            if ($valeur === null || $valeur === '') {
                continue;
            }
            $nom = strpos((string) $propriete, ':') === false ? 'og:' . $propriete : (string) $propriete;
            $lignes[] = '<meta property="' . seo_echapper($nom) . '" content="' . seo_echapper((string) $valeur) . '" />';
        }
        $lignes[] = '<meta name="twitter:card" content="' . (isset($og['image']) && $og['image'] !== SEO_IMAGE ? 'summary_large_image' : 'summary') . '" />';
    }

    foreach ($page['jsonld'] ?? [] as $bloc) {
        $script = seo_json_ld($bloc);
        if ($script !== '') {
            $lignes[] = $script;
        }
    }

    return implode("\n    ", $lignes);
}

/**
 * Pose les balises dans le `index.html` du build, À LA PLACE de son <title>.
 *
 * Le fichier est celui que Vite a produit, déposé tel quel : les noms des
 * assets (`index-<empreinte>.js`) restent les siens, rien n'est à refaire à
 * chaque mise en ligne. Sans <title>, on insère avant </head> ; sans </head>,
 * on rend le fichier intact — mieux vaut une page sans référencement qu'une
 * page cassée.
 *
 * @param array<string,mixed> $page
 */
function seo_injecter(string $html, array $page): string
{
    $tete = seo_tete($page);

    $resultat = preg_replace_callback(
        '#<title\b[^>]*>.*?</title>#is',
        static function () use ($tete): string {
            return $tete;
        },
        $html,
        1,
        $remplacements
    );
    if ($resultat !== null && $remplacements === 1) {
        return $resultat;
    }

    $position = stripos($html, '</head>');
    if ($position === false) {
        return $html;
    }
    return substr($html, 0, $position) . '    ' . $tete . "\n  " . substr($html, $position);
}
