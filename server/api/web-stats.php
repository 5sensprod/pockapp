<?php
/**
 * Compteur de visites du site — LECTURE des agrégats (lot W1, 16 décembre 2026).
 *
 *     GET /server/api/web-stats.php?from=2026-12-01&to=2026-12-16[&limit=50]
 *     X-API-Key: <stats_api_key>
 *
 * Consommateur : PocketApp (lot W3, route Go, page `/stats/web`). Sans bornes,
 * les 30 derniers jours, aujourd'hui (Paris) compris ; 366 jours au plus.
 *
 * ─── UNE CLÉ DE LECTURE, À PART ────────────────────────────────────────────
 * `stats_api_key` est DISTINCTE de `catalog_api_key` et de `api_key` : elle ne
 * permet que de lire des compteurs. La perdre ne donne pas la main sur le
 * catalogue ; révoquer celle du catalogue ne coupe pas les statistiques.
 * Absente ou trop courte dans `config.php` : le script refuse de répondre.
 *
 * Ce qui est rendu :
 *   - `totals` : pages vues et entrées de la période ;
 *   - `days` : pages vues et entrées par jour, TOUS les jours (zéros compris) ;
 *   - `pages` : les plus vues, avec le NOM du produit ou du rayon lu dans
 *     `ax_products` / `ax_categories` (un slug de rayon ambigu est départagé
 *     par `rayons_choisir`, comme `catalog.php`) ;
 *   - `sources` : par source, entrées d'abord ;
 *   - `devices` : mobile, tablette, ordinateur, avec leur part.
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

require_once __DIR__ . '/../lib/promo.php';
require_once __DIR__ . '/../lib/web-stats.php';
require_once __DIR__ . '/../lib/rayons.php';

/** @param array<string,mixed> $payload */
function respond(int $status, array $payload): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function fail(int $status, string $message): void
{
    respond($status, ['ok' => false, 'error' => $message]);
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'GET') {
    header('Allow: GET');
    fail(405, 'Méthode non autorisée. GET uniquement.');
}

// ── Configuration ───────────────────────────────────────────────────────────
$configFile = __DIR__ . '/../config/config.php';
if (!is_file($configFile)) {
    fail(500, 'Configuration absente sur le serveur.');
}
/** @var array<string,mixed> $config */
$config = require $configFile;
$config = array_merge(['db' => [], 'table_prefix' => 'ax_', 'stats_api_key' => ''], is_array($config) ? $config : []);

$cleAttendue = is_string($config['stats_api_key']) ? $config['stats_api_key'] : '';
if (strlen($cleAttendue) < 16) {
    fail(500, 'Clé de lecture des statistiques non configurée (stats_api_key).');
}

/** Les trois formes connues de l'en-tête — même contournement que products-sync.php. */
function read_api_key(): string
{
    if (isset($_SERVER['HTTP_X_API_KEY'])) {
        return (string) $_SERVER['HTTP_X_API_KEY'];
    }
    if (isset($_SERVER['REDIRECT_HTTP_X_API_KEY'])) {
        return (string) $_SERVER['REDIRECT_HTTP_X_API_KEY'];
    }
    if (function_exists('apache_request_headers')) {
        foreach (apache_request_headers() as $name => $value) {
            if (strcasecmp((string) $name, 'X-API-Key') === 0) {
                return (string) $value;
            }
        }
    }
    return '';
}

$cleRecue = read_api_key();
if ($cleRecue === '' || !hash_equals($cleAttendue, $cleRecue)) {
    fail(401, 'Clé API absente ou invalide.');
}

// ── Paramètres ──────────────────────────────────────────────────────────────
$periode = web_stats_periode(
    isset($_GET['from']) && is_string($_GET['from']) ? $_GET['from'] : null,
    isset($_GET['to']) && is_string($_GET['to']) ? $_GET['to'] : null,
    promo_jour_paris()
);
if (is_string($periode)) {
    fail(400, $periode);
}
$limite = isset($_GET['limit']) && is_string($_GET['limit']) ? (int) $_GET['limit'] : 50;
$limite = max(1, min(200, $limite));

// ── Base ────────────────────────────────────────────────────────────────────
$db = is_array($config['db']) ? $config['db'] : [];
foreach (['host', 'name', 'user', 'pass'] as $needed) {
    if (!isset($db[$needed]) || !is_string($db[$needed])) {
        fail(500, 'Configuration de base de données incomplète.');
    }
}
$prefix = (string) $config['table_prefix'];
if (preg_match('/^[A-Za-z0-9_]*$/', $prefix) !== 1) {
    fail(500, 'Préfixe de table invalide.');
}
$T_PAGES = $prefix . 'web_pages';
$T_SOURCES = $prefix . 'web_sources';
$T_DEVICES = $prefix . 'web_devices';
$T_PRODUCTS = $prefix . 'products';
$T_CATEGORIES = $prefix . 'categories';
$T_PRODCAT = $prefix . 'product_categories';

try {
    $pdo = new PDO(
        sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $db['host'], $db['name']),
        $db['user'],
        $db['pass'],
        [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]
    );

    $bornes = [$periode['from'], $periode['to']];

    // Par jour : pages vues et entrées. ax_web_pages porte les deux.
    $st = $pdo->prepare(sprintf(
        'SELECT `day`, SUM(`views`) AS v, SUM(`entries`) AS e FROM `%s`
         WHERE `day` BETWEEN ? AND ? GROUP BY `day`',
        $T_PAGES
    ));
    $st->execute($bornes);
    $parJour = [];
    foreach ($st->fetchAll() as $ligne) {
        $parJour[(string) $ligne['day']] = ['views' => (int) $ligne['v'], 'entries' => (int) $ligne['e']];
    }
    $jours = [];
    $totaux = ['views' => 0, 'entries' => 0];
    foreach (web_stats_jours($periode['from'], $periode['to']) as $jour) {
        $valeurs = $parJour[$jour] ?? ['views' => 0, 'entries' => 0];
        $jours[] = ['day' => $jour] + $valeurs;
        $totaux['views'] += $valeurs['views'];
        $totaux['entries'] += $valeurs['entries'];
    }

    // Pages les plus vues.
    $st = $pdo->prepare(sprintf(
        'SELECT `kind`, `slug`, SUM(`views`) AS v, SUM(`entries`) AS e FROM `%s`
         WHERE `day` BETWEEN ? AND ? GROUP BY `kind`, `slug`
         ORDER BY v DESC, e DESC, `kind`, `slug` LIMIT %d',
        $T_PAGES,
        $limite
    ));
    $st->execute($bornes);
    $lignesPages = $st->fetchAll();

    // Les noms : une requête par table, seulement pour les slugs affichés.
    $slugs = ['produit' => [], 'rayon' => []];
    foreach ($lignesPages as $ligne) {
        if (isset($slugs[$ligne['kind']]) && $ligne['slug'] !== '') {
            $slugs[$ligne['kind']][(string) $ligne['slug']] = true;
        }
    }

    $nomsProduits = [];
    if ($slugs['produit'] !== []) {
        $liste = array_keys($slugs['produit']);
        $st = $pdo->prepare(sprintf(
            "SELECT slug, name FROM `%s` WHERE slug IN (%s) ORDER BY status = 'published' DESC",
            $T_PRODUCTS,
            implode(',', array_fill(0, count($liste), '?'))
        ));
        $st->execute(array_map('strval', $liste));
        foreach ($st->fetchAll() as $ligne) {
            $nomsProduits[(string) $ligne['slug']] = $nomsProduits[(string) $ligne['slug']] ?? (string) $ligne['name'];
        }
    }

    $nomsRayons = [];
    if ($slugs['rayon'] !== []) {
        $liste = array_keys($slugs['rayon']);
        $st = $pdo->prepare(sprintf(
            'SELECT legacy_id, name, slug FROM `%s` WHERE slug IN (%s)',
            $T_CATEGORIES,
            implode(',', array_fill(0, count($liste), '?'))
        ));
        $st->execute(array_map('strval', $liste));
        $candidatesParSlug = [];
        foreach ($st->fetchAll() as $ligne) {
            $candidatesParSlug[(string) $ligne['slug']][] = $ligne;
        }
        $enfants = null;
        foreach ($candidatesParSlug as $slug => $candidates) {
            if (count($candidates) > 1) {
                // Slug ambigu : le rayon que la page affiche, pas le premier venu.
                $enfants = $enfants ?? rayons_lire_arbre($pdo, $T_CATEGORIES)['enfants'];
                $choisie = rayons_choisir($pdo, $enfants, $candidates, $T_PRODCAT, $T_PRODUCTS);
            } else {
                $choisie = $candidates[0];
            }
            $nomsRayons[(string) $slug] = (string) $choisie['name'];
        }
    }

    $pages = [];
    foreach ($lignesPages as $ligne) {
        $kind = (string) $ligne['kind'];
        $slug = (string) $ligne['slug'];
        if ($kind === 'produit') {
            $nom = $nomsProduits[$slug] ?? $slug;
        } elseif ($kind === 'rayon') {
            $nom = $nomsRayons[$slug] ?? $slug;
        } else {
            $nom = web_stats_libelle_page($kind);
        }
        $pages[] = [
            'kind'    => $kind,
            'slug'    => $slug,
            'name'    => $nom,
            'path'    => web_stats_chemin($kind, $slug),
            'views'   => (int) $ligne['v'],
            'entries' => (int) $ligne['e'],
        ];
    }

    // Sources.
    $st = $pdo->prepare(sprintf(
        'SELECT `source`, SUM(`views`) AS v, SUM(`entries`) AS e FROM `%s`
         WHERE `day` BETWEEN ? AND ? GROUP BY `source` ORDER BY e DESC, v DESC, `source`',
        $T_SOURCES
    ));
    $st->execute($bornes);
    $sources = [];
    foreach ($st->fetchAll() as $ligne) {
        $sources[] = [
            'source'  => (string) $ligne['source'],
            'label'   => web_stats_libelle_source((string) $ligne['source']),
            'views'   => (int) $ligne['v'],
            'entries' => (int) $ligne['e'],
        ];
    }

    // Appareils.
    $st = $pdo->prepare(sprintf(
        'SELECT `device`, SUM(`views`) AS v FROM `%s` WHERE `day` BETWEEN ? AND ? GROUP BY `device`',
        $T_DEVICES
    ));
    $st->execute($bornes);
    $parAppareil = [];
    foreach ($st->fetchAll() as $ligne) {
        $parAppareil[(string) $ligne['device']] = (int) $ligne['v'];
    }
} catch (Throwable $e) {
    fail(500, 'Lecture des statistiques impossible.');
}

respond(200, [
    'ok'      => true,
    'from'    => $periode['from'],
    'to'      => $periode['to'],
    'totals'  => $totaux,
    'days'    => $jours,
    'pages'   => $pages,
    'sources' => $sources,
    'devices' => web_stats_parts($parAppareil),
]);
