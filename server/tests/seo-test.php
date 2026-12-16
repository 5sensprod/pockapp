<?php
/**
 * Tests de `lib/seo.php`, en ligne de commande :
 *
 *     php server/tests/seo-test.php
 *
 * ⚠️ NE PAS DÉPOSER sur le mutualisé.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../lib/seo.php';

$echecs = 0;
$total = 0;

function verifier(bool $ok, string $cas): void
{
    global $echecs, $total;
    $total++;
    if (!$ok) {
        $echecs++;
        fwrite(STDERR, "ÉCHEC : $cas\n");
    }
}

/** Le premier bloc JSON-LD d'un type donné. */
function bloc(array $page, string $type): ?array
{
    foreach ($page['jsonld'] as $b) {
        if (($b['@type'] ?? null) === $type) {
            return $b;
        }
    }
    return null;
}

// ── Routes : celles de App.jsx ───────────────────────────────────────────────
verifier(seo_route('/')['type'] === 'accueil', '/ est l\'accueil');
verifier(seo_route('/?utm_source=x')['type'] === 'accueil', 'la requête ne change pas la route');
verifier(seo_route('/shop')['type'] === 'boutique' && seo_route('/shop/')['type'] === 'boutique', '/shop, barre finale ou non');
verifier(seo_route('/mentions-legales')['type'] === 'mentions', 'mentions légales');
verifier(seo_route('/recherche?q=guitare')['type'] === 'recherche', 'la page de recherche existe');
verifier(seo_page_recherche()['statut'] === 200 && seo_page_recherche()['robots'] === 'noindex, follow', 'recherche : 200, non indexée');
$r = seo_route('/categorie-produit/guitares/folk?page=3');
verifier($r['type'] === 'rayon' && $r['slug'] === 'folk' && $r['page'] === 3, 'un rayon se lit sur le dernier segment, avec sa page');
verifier(seo_route('/categorie-produit/folk?page=-2')['page'] === 1, 'une page négative vaut 1');
verifier(seo_route('/categorie-produit/folk?page[]=2')['page'] === 1, 'une page en tableau vaut 1');
verifier(seo_route('/categorie-produit/')['redirection'] === '/shop', 'un rayon sans slug renvoie à la boutique');
$r = seo_route('/produit/guitare-folk-som-50');
verifier($r['type'] === 'produit' && $r['slug'] === 'guitare-folk-som-50', 'une fiche produit');
verifier(seo_route('/produit/caf%C3%A9')['slug'] === 'café', 'le slug est décodé');
verifier(seo_route('/produit/a/b')['type'] === 'inconnu', '/produit/a/b ne correspond à aucune route du site');
verifier(seo_route('/bons-plans')['type'] === 'inconnu', 'une ancienne page est inconnue');
verifier(seo_route('/produit/' . str_repeat('a', 300))['type'] === 'inconnu', 'un slug démesuré ne désigne rien');
verifier(seo_route('/produit/a%00b')['type'] === 'inconnu', 'un caractère de contrôle ne désigne rien');

// ── Texte ────────────────────────────────────────────────────────────────────
verifier(seo_texte('<p>massifs.</p><p>Notre &eacute;dition</p>') === 'massifs. Notre édition', 'les balises deviennent des espaces, les entités sont décodées');
$long = seo_texte(str_repeat('mot ', 100), 40);
verifier(mb_strlen($long, 'UTF-8') <= 40 && substr($long, -3) === '…' && strpos($long, 'mo…') === false, 'coupé sur un mot, avec une ellipse');
verifier(seo_texte(null) === '' && seo_texte('') === '', 'texte absent');
verifier(seo_nom_rayon('* Guitares') === 'Guitares', 'l\'astérisque de tête est retirée');
verifier(seo_prix(1249.0) === '1 249,00 €', 'prix à la française');
verifier(seo_titre('Folk') === 'Folk | Axe Musique' && seo_titre(null) === SEO_TITRE_SITE, 'la règle de useTitrePage.js');

// ── Produit ──────────────────────────────────────────────────────────────────
$fiche = [
    'name' => 'Guitare Folk SOM 50', 'slug' => 'guitare-folk-som-50', 'sku' => 'SOM-50',
    'description' => '<p>Une édition limitée célébrant les 50 ans de la marque, en bois massifs.</p>',
    'price_ttc' => '2490.00', 'stock' => 1, 'stock_b' => 0, 'commercial_state' => '',
    'brand_name' => 'Sigma',
];
$page = seo_page_produit($fiche, ['https://m/p/0.jpg', 'https://m/p/1.jpg'], ['name' => '* Guitares folk', 'slug' => 'folk'], null);
$produit = bloc($page, 'Product');
verifier($page['statut'] === 200 && $page['titre'] === 'Guitare Folk SOM 50 | Axe Musique', 'titre de la fiche');
verifier($page['canonique'] === 'https://axemusique.shop/produit/guitare-folk-som-50', 'canonique sur le slug');
verifier($produit['offers']['price'] === '2490.00' && $produit['offers']['availability'] === 'https://schema.org/InStock', 'offre en stock, prix point décimal');
verifier($produit['offers']['itemCondition'] === 'https://schema.org/NewCondition', 'neuf par défaut');
verifier($produit['brand']['name'] === 'Sigma' && $produit['sku'] === 'SOM-50' && count($produit['image']) === 2, 'marque, référence, images');
verifier($page['og']['image'] === 'https://m/p/0.jpg' && $page['og']['type'] === 'product', 'og:image est la principale');
$fil = bloc($page, 'BreadcrumbList')['itemListElement'];
verifier(count($fil) === 4 && $fil[2]['name'] === 'Guitares folk' && !isset($fil[3]['item']), 'fil : accueil, boutique, rayon, fiche');

$page = seo_page_produit(['stock' => 0, 'stock_b' => 2] + $fiche, [], null, ['price_ttc' => 1990.0, 'ends_on' => '2026-12-31']);
$offre = bloc($page, 'Product')['offers'];
verifier($offre['price'] === '1990.00' && $offre['priceValidUntil'] === '2026-12-31', 'la promo en cours est le prix, jusqu\'à sa fin');
verifier($offre['availability'] === 'https://schema.org/InStock', 'le Stock B suffit à être en stock');
verifier($page['og']['image'] === SEO_IMAGE, 'sans photo, l\'image par défaut');
verifier(count(bloc($page, 'BreadcrumbList')['itemListElement']) === 3, 'sans rayon, pas d\'étape rayon');

$page = seo_page_produit(['stock' => 0, 'commercial_state' => 'used'] + $fiche, [], null, null);
$offre = bloc($page, 'Product')['offers'];
verifier($offre['availability'] === 'https://schema.org/BackOrder' && $offre['itemCondition'] === 'https://schema.org/UsedCondition', 'stock à zéro : sur commande ; occasion');

verifier(!isset(bloc(seo_page_produit(['commercial_state' => 'rental'] + $fiche, [], null, null), 'Product')['offers']), 'une location n\'a pas d\'offre');
verifier(!isset(bloc(seo_page_produit(['price_ttc' => '0'] + $fiche, [], null, null), 'Product')['offers']), 'un prix nul n\'a pas d\'offre');

$page = seo_page_produit(['description' => null] + $fiche, [], null, null);
verifier(strpos($page['description'], 'Sigma') !== false && strpos($page['description'], '2 490,00 €') !== false, 'sans description, une phrase avec marque et prix');
verifier(!isset(bloc($page, 'Product')['description']), 'pas de description vide en JSON-LD');

// ── Rayon ────────────────────────────────────────────────────────────────────
$rayon = ['legacy_id' => 'f', 'name' => 'Folk', 'slug' => 'folk', 'description' => null];
$ancetres = [['id' => 'g', 'name' => 'Guitares', 'slug' => 'guitares']];
$page = seo_page_rayon($rayon, $ancetres, 78, 1, null);
verifier($page['canonique'] === 'https://axemusique.shop/categorie-produit/folk' && $page['robots'] === null, 'rayon : canonique, indexable');
verifier(strpos($page['description'], '78 produits') !== false, 'description par défaut avec le total');
verifier(count(bloc($page, 'BreadcrumbList')['itemListElement']) === 3, 'fil : accueil, guitares, folk');
$page = seo_page_rayon($rayon, [], 78, 2, 'https://m/c.jpg');
verifier($page['canonique'] === 'https://axemusique.shop/categorie-produit/folk?page=2', 'la page 2 a sa canonique');
verifier(strpos($page['description'], 'Page 2') === 0 && $page['og']['image'] === 'https://m/c.jpg', 'page 2 dite, image du rayon');
verifier(seo_page_rayon($rayon, [], 0, 1, null)['robots'] === 'noindex, follow', 'un rayon vide n\'est pas indexé');

// ── Pages fixes ──────────────────────────────────────────────────────────────
$accueil = seo_page_accueil();
verifier($accueil['titre'] === 'Axe Musique 100% musique' && bloc($accueil, 'MusicStore')['address']['postalCode'] === '51000', 'accueil : titre du site, magasin');
verifier(seo_page_introuvable('Produit introuvable')['statut'] === 404 && seo_page_introuvable()['robots'] === 'noindex', 'introuvable : 404, noindex');

// ── HTML ─────────────────────────────────────────────────────────────────────
$index = "<!doctype html>\n<html lang=\"fr\">\n  <head>\n    <meta charset=\"UTF-8\" />\n    <title>Axe Musique 100% musique</title>\n    <script type=\"module\" src=\"/assets/index-X.js\"></script>\n  </head>\n  <body>\n    <div id=\"root\"></div>\n  </body>\n</html>";
$piege = seo_page_produit(['name' => 'Ampli "Fender" <b>', 'description' => '<p>Texte assez long pour être retenu tel quel </script><script>alert(1)</script></p>'] + $fiche, [], null, null);
$html = seo_injecter($index, $piege);
verifier(substr_count($html, '<title>') === 1 && strpos($html, '<title>Ampli &quot;Fender&quot; &lt;b&gt; | Axe Musique</title>') !== false, 'le titre est remplacé et échappé');
verifier(strpos($html, 'alert(1)</script>') === false, 'une description ne peut pas fermer le script JSON-LD');
verifier(strpos($html, '<script type="module" src="/assets/index-X.js"></script>') !== false && strpos($html, '<div id="root"></div>') !== false, 'le bundle et le body sont intacts');
verifier(strpos($html, '<link rel="canonical" href="https://axemusique.shop/produit/guitare-folk-som-50" />') !== false, 'la canonique est posée');
verifier(strpos($html, 'property="og:title"') !== false && strpos($html, 'property="product:price:amount"') !== false, 'Open Graph posé, prix compris');
$html404 = seo_injecter($index, seo_page_introuvable());
verifier(strpos($html404, 'og:') === false && strpos($html404, 'noindex') !== false, 'un 404 n\'a ni Open Graph ni indexation');
verifier(strpos(seo_injecter('<html><head></head></html>', $accueil), '<title>Axe Musique 100% musique</title>') !== false, 'sans <title>, posé avant </head>');
verifier(seo_injecter('pas de html', $accueil) === 'pas de html', 'sans <head>, le fichier est rendu intact');
verifier(strpos(seo_tete($accueil), 'twitter:card" content="summary"') !== false, 'le logo fait une petite carte');

echo $echecs === 0 ? "OK — $total cas\n" : "$echecs échec(s) sur $total cas\n";
exit($echecs === 0 ? 0 : 1);
