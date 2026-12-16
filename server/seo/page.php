<?php
/**
 * Le `index.html` du site, servi PAR PAGE — titre, description, canonique,
 * Open Graph et données structurées posés par le serveur.
 *
 * Écrit le 16 décembre 2026. Le `.htaccess` de la racine
 * (`server/site/htaccess-racine.conf`) envoie ici l'accueil et toute URL qui
 * n'est pas un fichier : c'était `frontend/index.html`, servi tel quel.
 *
 * Ce script lit le `frontend/index.html` déposé — celui du dernier build, avec
 * ses noms d'assets —, décrit la page d'après l'URL et la base du catalogue
 * (`lib/seo.php`), et rend le même fichier avec un <head> complet. React se
 * monte ensuite exactement comme avant : le <body> n'est pas touché.
 *
 * ─── DEUX GARANTIES ────────────────────────────────────────────────────────
 * 1. Le SITE NE TOMBE JAMAIS À CAUSE DU RÉFÉRENCEMENT. Base indisponible,
 *    configuration absente, exception quelconque : on rend `index.html`
 *    intact, en 200, comme avant ce fichier. Seul un `index.html` introuvable
 *    rend une erreur — sans lui, il n'y a pas de site du tout.
 * 2. UN PRODUIT OU UN RAYON INCONNU REND UN VRAI 404. Avant, toute URL
 *    répondait 200, et `/produit/n-importe-quoi` était une page valide pour
 *    un moteur. La page affichée, elle, reste celle de React.
 *
 * La visibilité est celle de `catalog.php` : `status = 'published'`, et le
 * rayon désigné par un slug ambigu est choisi par la MÊME fonction
 * (`rayons_choisir`, `lib/rayons.php`).
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

require_once __DIR__ . '/../lib/promo.php';
require_once __DIR__ . '/../lib/medias.php';
require_once __DIR__ . '/../lib/rayons.php';
require_once __DIR__ . '/../lib/seo.php';

/** @return array<string,mixed>|null  la configuration, ou null si absente */
function page_config(): ?array
{
    $fichier = __DIR__ . '/../config/config.php';
    if (!is_file($fichier)) {
        return null;
    }
    $config = require $fichier;
    return is_array($config) ? $config : null;
}

/**
 * La connexion au catalogue, ou null. Le message de PDO porte l'hôte et
 * l'utilisateur : il ne sort jamais.
 *
 * @param array<string,mixed> $config
 */
function page_pdo(array $config): ?PDO
{
    $db = is_array($config['db'] ?? null) ? $config['db'] : [];
    foreach (['host', 'name', 'user', 'pass'] as $cle) {
        if (!isset($db[$cle]) || !is_string($db[$cle])) {
            return null;
        }
    }
    try {
        return new PDO(
            sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $db['host'], $db['name']),
            $db['user'],
            $db['pass'],
            [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ]
        );
    } catch (PDOException $e) {
        return null;
    }
}

/** @param array<string,mixed> $config */
function page_prefixe(array $config): ?string
{
    $prefixe = (string) ($config['table_prefix'] ?? 'ax_');
    return preg_match('/^[A-Za-z0-9_]*$/', $prefixe) === 1 ? $prefixe : null;
}

/**
 * La fiche produit — par slug, puis par identifiant : le site lie
 * `/produit/<slug || id>` (`VitrineProduits.jsx`, `AxeSearch.jsx`).
 *
 * @param array<string,mixed> $config
 * @return array<string,mixed>  description de page, ou ['redirection' => url]
 */
function page_produit(PDO $pdo, string $p, array $config, string $demande): array
{
    $colonnes = 'p.legacy_id, p.name, p.slug, p.sku, p.description, p.price_ttc,
                 p.stock, p.stock_b, p.sale_state, p.commercial_state,
                 p.promo_price_ttc, p.promo_start, p.promo_end,
                 p.image_paths, b.name AS brand_name';

    $ligne = false;
    foreach (['p.slug', 'p.legacy_id'] as $champ) {
        $st = $pdo->prepare(sprintf(
            'SELECT %s FROM `%sproducts` p LEFT JOIN `%sbrands` b ON b.legacy_id = p.brand
              WHERE %s = ? AND p.status = \'published\' LIMIT 1',
            $colonnes,
            $p,
            $p,
            $champ
        ));
        $st->execute([$demande]);
        $ligne = $st->fetch();
        if ($ligne) {
            break;
        }
    }

    if (!$ligne) {
        return seo_page_introuvable('Produit introuvable');
    }

    $slug = $ligne['slug'] !== null ? (string) $ligne['slug'] : '';
    if ($slug === '') {
        // Publié sans slug : ne devrait plus arriver (slug posé au premier
        // enregistrement publié). La page s'affiche, mais n'a pas d'adresse
        // stable à proposer à un moteur.
        $ligne['slug'] = $demande;
        $page = seo_page_produit($ligne, [], null, null);
        $page['robots'] = 'noindex';
        return $page;
    }
    if ($slug !== $demande) {
        // Trouvé par identifiant : l'adresse publique est celle du slug.
        return ['redirection' => seo_url_produit($slug)];
    }

    // Le rayon du fil d'Ariane, choisi comme le site (`AxeProductPage.jsx`) :
    // catégories par nom, la première qui n'est pas « occasions ».
    $st = $pdo->prepare(sprintf(
        'SELECT c.name, c.slug FROM `%scategories` c
           JOIN `%sproduct_categories` pc ON pc.category_legacy_id = c.legacy_id
          WHERE pc.product_legacy_id = ?
          ORDER BY c.name ASC',
        $p,
        $p
    ));
    $st->execute([$ligne['legacy_id']]);
    $categories = $st->fetchAll();
    $rayon = null;
    foreach ($categories as $categorie) {
        if ((string) $categorie['slug'] !== 'occasions') {
            $rayon = $categorie;
            break;
        }
    }
    if ($rayon === null && $categories !== []) {
        $rayon = $categories[0];
    }

    $promo = promo_active(
        (string) $ligne['sale_state'],
        (float) $ligne['price_ttc'],
        $ligne['promo_price_ttc'] !== null ? (float) $ligne['promo_price_ttc'] : null,
        $ligne['promo_start'] !== null ? (string) $ligne['promo_start'] : null,
        $ligne['promo_end'] !== null ? (string) $ligne['promo_end'] : null,
        promo_jour_paris()
    );

    $images = medias_urls(
        medias_base($config['media_base_url'] ?? null),
        $ligne['image_paths'] !== null ? (string) $ligne['image_paths'] : null
    );

    return seo_page_produit($ligne, $images, $rayon, $promo);
}

/**
 * Un rayon, par le dernier segment de son URL.
 *
 * @param array<string,mixed> $config
 * @return array<string,mixed>
 */
function page_rayon(PDO $pdo, string $p, array $config, string $slug, int $numero): array
{
    $st = $pdo->prepare(sprintf(
        'SELECT legacy_id, name, slug, description, image_paths FROM `%scategories` WHERE slug = ?',
        $p
    ));
    $st->execute([$slug]);
    $candidates = $st->fetchAll();
    if ($candidates === []) {
        return seo_page_introuvable('Rayon introuvable');
    }

    $arbre = rayons_lire_arbre($pdo, $p . 'categories');
    $rayon = rayons_choisir($pdo, $arbre['enfants'], $candidates, $p . 'product_categories', $p . 'products');

    $branche = rayons_branche($arbre['enfants'], (string) $rayon['legacy_id']);
    $total = rayons_compter(
        $branche,
        rayons_paires_publiees($pdo, $p . 'product_categories', $p . 'products', $branche)
    );

    $image = medias_urls(
        medias_base($config['media_base_url'] ?? null),
        $rayon['image_paths'] !== null ? (string) $rayon['image_paths'] : null
    )[0] ?? null;

    return seo_page_rayon(
        $rayon,
        rayons_ancetres($arbre['noeuds'], (string) $rayon['legacy_id']),
        $total,
        $numero,
        $image
    );
}

/**
 * La description de la page demandée, ou null pour « rendre index.html tel
 * quel » (base indisponible).
 *
 * @param array{type: string, slug: string, page: int, redirection: ?string} $route
 * @return array<string,mixed>|null
 */
function page_decrire(array $route): ?array
{
    if ($route['redirection'] !== null) {
        return ['redirection' => SEO_SITE . $route['redirection']];
    }

    switch ($route['type']) {
        case 'accueil':
            return seo_page_accueil();
        case 'boutique':
            return seo_page_boutique();
        case 'mentions':
            return seo_page_mentions();
        case 'recherche':
            return seo_page_recherche();
        case 'inconnu':
            return seo_page_introuvable();
    }

    $config = page_config();
    if ($config === null) {
        return null;
    }
    $prefixe = page_prefixe($config);
    $pdo = page_pdo($config);
    if ($prefixe === null || $pdo === null) {
        return null;
    }

    return $route['type'] === 'produit'
        ? page_produit($pdo, $prefixe, $config, $route['slug'])
        : page_rayon($pdo, $prefixe, $config, $route['slug'], $route['page']);
}

// ---------------------------------------------------------------------------
// Rendu
// ---------------------------------------------------------------------------

$index = __DIR__ . '/../../frontend/index.html';
$html = is_file($index) ? file_get_contents($index) : false;
if ($html === false) {
    http_response_code(503);
    header('Content-Type: text/plain; charset=utf-8');
    header('Retry-After: 300');
    echo 'Site momentanément indisponible.';
    exit;
}

header('Content-Type: text/html; charset=utf-8');
// Même régime que l'ancien `index.html` servi par Apache : il désigne
// l'empreinte du bundle du jour, il se revalide à chaque visite.
header('Cache-Control: no-cache, must-revalidate');

try {
    $page = page_decrire(seo_route((string) ($_SERVER['REQUEST_URI'] ?? '/')));
} catch (Throwable $e) {
    $page = null;
}

if ($page === null) {
    echo $html;
    exit;
}

if (isset($page['redirection'])) {
    header('Location: ' . $page['redirection'], true, 301);
    exit;
}

http_response_code((int) $page['statut']);
echo seo_injecter($html, $page);
