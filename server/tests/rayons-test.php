<?php
/**
 * Tests de `lib/rayons.php` et `lib/medias.php`, en ligne de commande :
 *
 *     php server/tests/rayons-test.php
 *
 * ⚠️ NE PAS DÉPOSER sur le mutualisé. Seules les fonctions PURES sont testées
 * ici ; celles qui lisent la base sont les mêmes requêtes que `catalog.php`
 * avant l'extraction du 16 décembre 2026.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../lib/rayons.php';
require __DIR__ . '/../lib/medias.php';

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

// Un arbre : guitares > folk > (folk-12, folk-6) ; claviers ; un cycle a <-> b ;
// et un identifiant tout en chiffres, que `array_keys` rendrait entier.
$lignes = [
    ['legacy_id' => 'g', 'parent' => null, 'name' => 'Guitares', 'slug' => 'guitares'],
    ['legacy_id' => 'f', 'parent' => 'g', 'name' => 'Folk', 'slug' => 'folk'],
    ['legacy_id' => 'f12', 'parent' => 'f', 'name' => 'Folk 12', 'slug' => 'folk-12'],
    ['legacy_id' => 'f6', 'parent' => 'f', 'name' => 'Folk 6', 'slug' => 'folk-6'],
    ['legacy_id' => 'c', 'parent' => '', 'name' => 'Claviers', 'slug' => 'claviers'],
    ['legacy_id' => 'a', 'parent' => 'b', 'name' => 'A', 'slug' => 'a'],
    ['legacy_id' => 'b', 'parent' => 'a', 'name' => 'B', 'slug' => 'b'],
    ['legacy_id' => '123', 'parent' => 'c', 'name' => 'Numérique', 'slug' => 'piano-numerique'],
];
$arbre = rayons_arbre($lignes);

// ── Branche ──────────────────────────────────────────────────────────────────
$branche = rayons_branche($arbre['enfants'], 'g');
sort($branche);
verifier($branche === ['f', 'f12', 'f6', 'g'], 'la branche de guitares est sa descendance, racine comprise');
verifier(rayons_branche($arbre['enfants'], 'f12') === ['f12'], 'une feuille est sa propre branche');
$cycle = rayons_branche($arbre['enfants'], 'a');
sort($cycle);
verifier($cycle === ['a', 'b'], 'un cycle ne fait pas tourner la descente');
verifier(rayons_branche($arbre['enfants'], 'c') === ['c', '123'], 'un identifiant en chiffres reste une chaîne');

// ── Ancêtres ─────────────────────────────────────────────────────────────────
$ancetres = rayons_ancetres($arbre['noeuds'], 'f12');
verifier(array_column($ancetres, 'id') === ['g', 'f'], 'les ancêtres vont de la racine au parent');
verifier(rayons_ancetres($arbre['noeuds'], 'g') === [], 'une racine n\'a pas d\'ancêtre');
verifier(count(rayons_ancetres($arbre['noeuds'], 'a')) === 2, 'un cycle ne fait pas tourner la remontée');

// ── Compte : un produit dans deux sœurs ne compte qu'une fois ────────────────
$paires = ['f12' => ['p1', 'p2'], 'f6' => ['p2', 'p3'], '123' => ['p9']];
verifier(rayons_compter(rayons_branche($arbre['enfants'], 'g'), $paires) === 3, 'p2 ne compte qu\'une fois dans l\'ancêtre');
verifier(rayons_compter(rayons_branche($arbre['enfants'], 'f6'), $paires) === 2, 'une feuille compte ses produits');

// ── Départage d'un slug ambigu ───────────────────────────────────────────────
$vide = ['legacy_id' => 'f12', 'name' => 'Vide'];
$pleine = ['legacy_id' => 'g', 'name' => 'Pleine'];
verifier(rayons_mieux_fourni([$vide, $pleine], $arbre['enfants'], ['g' => [], 'f6' => ['x', 'y']])['name'] === 'Pleine', 'la branche la mieux fournie gagne');
verifier(rayons_mieux_fourni([$vide, $pleine], $arbre['enfants'], [])['name'] === 'Vide', 'à égalité, la première ligne gagne');

// ── Rayons en ligne ──────────────────────────────────────────────────────────
$allumes = rayons_en_ligne($arbre['noeuds'], ['f6' => ['p'], '123' => ['q'], 'a' => ['r'], 'f12' => []]);
verifier(isset($allumes['f6'], $allumes['f'], $allumes['g']), 'un produit allume sa catégorie et ses ancêtres');
verifier(!isset($allumes['f12']), 'une catégorie sans produit reste éteinte');
verifier(isset($allumes['123'], $allumes['c']), 'un identifiant en chiffres allume aussi son parent');
verifier(isset($allumes['a'], $allumes['b']), 'un cycle s\'arrête sans tourner');
verifier(rayons_en_ligne($arbre['noeuds'], ['inconnu' => ['p']]) === [], 'une catégorie absente de l\'arbre n\'allume rien');

// ── Médias ───────────────────────────────────────────────────────────────────
$base = medias_base('https://m.example/media');
verifier($base === 'https://m.example/media/', 'la barre finale est garantie');
verifier(medias_base('') === '' && medias_base(null) === '', 'sans préfixe, aucune base');
verifier(medias_urls($base, '["products/p/0.jpg","products/p/1.jpg"]') === ['https://m.example/media/products/p/0.jpg', 'https://m.example/media/products/p/1.jpg'], 'les rangs gardent leur ordre');
verifier(medias_urls($base, '["a.jpg","","c.jpg"]') === ['https://m.example/media/a.jpg'], 'on s\'arrête au premier trou');
verifier(medias_urls($base, '["../x.jpg"]') === [], 'rien ne remonte l\'arborescence');
verifier(medias_urls($base, '{"a":"x.jpg"}') === [], 'un objet n\'est pas une liste');
verifier(medias_urls('', '["a.jpg"]') === [], 'sans préfixe, aucune URL');
verifier(medias_urls($base, '[]') === [] && medias_urls($base, null) === [], 'liste vide ou absente');

// La version dans l'URL (16 décembre 2026) : une photo remplacée sous le même
// nom devient une nouvelle adresse.
$sha = '3f786850e387550fdab836ed7e6dc881de23001b';
verifier(medias_version($sha) === '?v=3f786850e387', 'version : 12 premiers caractères de l\'empreinte');
verifier(medias_version(null) === '' && medias_version('') === '', 'sans empreinte, pas de suffixe');
verifier(medias_version('aucune-image') === '?v=aucuneimage', 'caractères hors [A-Za-z0-9] retirés');
verifier(medias_version('"><script>') === '?v=script', 'rien d\'injectable ne passe');
verifier(medias_urls($base, '["products/p/0.jpg","products/p/1.jpg"]', medias_version($sha)) === ['https://m.example/media/products/p/0.jpg?v=3f786850e387', 'https://m.example/media/products/p/1.jpg?v=3f786850e387'], 'la version suit chaque rang');
verifier(medias_urls($base, '["products/p/0.jpg"]') === ['https://m.example/media/products/p/0.jpg'], 'sans version : l\'URL d\'avant');
verifier(medias_version('aaaaaaaaaaaa1') !== medias_version('aaaaaaaaaaab1'), 'empreintes différentes, versions différentes');

echo $echecs === 0 ? "OK — $total cas\n" : "$echecs échec(s) sur $total cas\n";
exit($echecs === 0 ? 0 : 1);
