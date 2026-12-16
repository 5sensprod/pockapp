<?php
/**
 * `/sitemap.xml` — généré depuis la base du catalogue, à chaque lecture.
 *
 * Écrit le 16 décembre 2026. Le `.htaccess` de la racine réécrit
 * `/sitemap.xml` ici ; avant, l'URL tombait dans le repli SPA et rendait la
 * page HTML du site, en 200.
 *
 * Ce qui y entre :
 *   - l'accueil et la boutique ;
 *   - les RAYONS EN LIGNE — ceux dont la branche porte au moins un produit
 *     publié (`rayons_en_ligne`, la règle `total > 0` de la page catégorie),
 *     une fois par slug : l'URL est le slug, deux lignes homonymes n'en font
 *     qu'une ;
 *   - les PRODUITS PUBLIÉS qui ont un slug, avec leur image principale
 *     (extension image de Google).
 *
 * `lastmod` d'un produit est `exported_at` : la dernière fois que la fiche est
 * partie vers le site — un prix, un stock ou un texte changé. C'est bien ce
 * qu'un moteur veut savoir : la page a-t-elle bougé.
 *
 * Environ 2 700 URL, loin des 50 000 d'un fichier unique.
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

require_once __DIR__ . '/../lib/medias.php';
require_once __DIR__ . '/../lib/rayons.php';
require_once __DIR__ . '/../lib/seo.php';

function sitemap_indisponible(): void
{
    http_response_code(503);
    header('Content-Type: text/plain; charset=utf-8');
    header('Retry-After: 3600');
    echo 'Sitemap momentanément indisponible.';
    exit;
}

function sitemap_x(string $texte): string
{
    return htmlspecialchars($texte, ENT_XML1 | ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

$fichier = __DIR__ . '/../config/config.php';
$config = is_file($fichier) ? require $fichier : null;
if (!is_array($config)) {
    sitemap_indisponible();
}

$prefixe = (string) ($config['table_prefix'] ?? 'ax_');
$db = is_array($config['db'] ?? null) ? $config['db'] : [];
if (preg_match('/^[A-Za-z0-9_]*$/', $prefixe) !== 1) {
    sitemap_indisponible();
}
foreach (['host', 'name', 'user', 'pass'] as $cle) {
    if (!isset($db[$cle]) || !is_string($db[$cle])) {
        sitemap_indisponible();
    }
}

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

    // Les rayons en ligne.
    $arbre = rayons_lire_arbre($pdo, $prefixe . 'categories');
    $allumes = rayons_en_ligne(
        $arbre['noeuds'],
        rayons_paires_publiees($pdo, $prefixe . 'product_categories', $prefixe . 'products', null)
    );
    $rayons = [];
    foreach ($arbre['noeuds'] as $id => $noeud) {
        $slug = $noeud['slug'] !== null ? (string) $noeud['slug'] : '';
        if ($slug !== '' && isset($allumes[(string) $id])) {
            $rayons[$slug] = true;
        }
    }
    ksort($rayons, SORT_STRING);

    // Les produits publiés.
    $produits = $pdo->query(sprintf(
        "SELECT slug, exported_at, image_paths FROM `%sproducts`
          WHERE status = 'published' AND slug IS NOT NULL AND slug <> ''
          ORDER BY slug ASC",
        $prefixe
    ))->fetchAll();
} catch (Throwable $e) {
    sitemap_indisponible();
}

$base = medias_base($config['media_base_url'] ?? null);

header('Content-Type: application/xml; charset=utf-8');
// Une heure : Google ne le relit pas plus souvent, et le mutualisé n'a pas à
// refaire ces trois lectures à chaque passage d'un robot.
header('Cache-Control: public, max-age=3600');

echo '<?xml version="1.0" encoding="UTF-8"?>', "\n";
echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">', "\n";

foreach ([SEO_SITE . '/', SEO_SITE . '/shop'] as $url) {
    echo '  <url><loc>', sitemap_x($url), '</loc></url>', "\n";
}

foreach (array_keys($rayons) as $slug) {
    echo '  <url><loc>', sitemap_x(seo_url_rayon((string) $slug)), '</loc></url>', "\n";
}

$vus = [];
foreach ($produits as $produit) {
    $slug = (string) $produit['slug'];
    if (isset($vus[$slug])) {
        continue;
    }
    $vus[$slug] = true;

    echo '  <url><loc>', sitemap_x(seo_url_produit($slug)), '</loc>';
    $jour = substr((string) $produit['exported_at'], 0, 10);
    if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $jour) === 1) {
        echo '<lastmod>', $jour, '</lastmod>';
    }
    $image = medias_urls($base, $produit['image_paths'] !== null ? (string) $produit['image_paths'] : null)[0] ?? null;
    if ($image !== null) {
        echo '<image:image><image:loc>', sitemap_x($image), '</image:loc></image:image>';
    }
    echo '</url>', "\n";
}

echo '</urlset>', "\n";
