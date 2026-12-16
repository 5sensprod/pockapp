<?php
/**
 * Tests de `lib/recherche.php`, en ligne de commande :
 *
 *     php server/tests/recherche-test.php
 *
 * ⚠️ NE PAS DÉPOSER sur le mutualisé.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../lib/recherche.php';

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

verifier(recherche_mots('') === [], 'saisie vide');
verifier(recherche_mots('  a  ') === [], 'un mot d\'une lettre est ignoré');
verifier(recherche_mots('Guitares Folk') === ['guitare', 'folk'], 'minuscules et pluriel retiré');
verifier(recherche_mots('bas') === ['bas'], 'un mot de 3 lettres garde son s');
verifier(recherche_mots('cordes, cordes') === ['corde'], 'doublons retirés');
verifier(recherche_mots('Électrique') === ['électrique'], 'les accents restent (la collation les ignore)');
verifier(count(recherche_mots('un deux trois quatre cinq six sept huit')) === RECHERCHE_MOTS_MAX, 'six mots au plus');

[$sql, $params] = recherche_condition([]);
verifier($sql === '' && $params === [], 'sans mot, pas de condition');

[$sql, $params] = recherche_condition(['guitare', 'yamaha']);
verifier(substr_count($sql, '?') === count($params), 'autant de ? que de paramètres');
verifier(count($params) === 6, 'trois champs par mot');
verifier(substr_count($sql, ' AND ') === 1, 'chaque mot est exigé');

[, $params] = recherche_condition(['100%_x']);
verifier($params[0] === '%100\\%\\_x%', 'jokers LIKE échappés');

// ── Pertinence ─────────────────────────────────────────────────────────────
$guitare = recherche_score(['guitare'], ['nom' => 'Guitare classique Yamaha C40', 'marque' => 'Yamaha',
    'categories' => ['Guitares & basses', 'Guitares classiques'], 'stock' => 2]);
$housse = recherche_score(['guitare'], ['nom' => 'Housse guitare classique 10 mm', 'marque' => 'Stagg',
    'categories' => ['Housses'], 'stock' => 5]);
$cordes = recherche_score(['guitare'], ['nom' => 'Martin MA540 Phosphor Bronze', 'marque' => 'Martin',
    'categories' => ['Cordes guitare'], 'stock' => 5]);
$folk = recherche_score(['guitare'], ['nom' => 'Sigma 000M-15 Folk', 'marque' => 'Sigma',
    'categories' => ['Guitares & basses', 'Guitares folk'], 'stock' => 1]);
verifier($guitare > $housse, 'une guitare passe devant une housse de guitare');
verifier($folk > $cordes, 'une guitare rangée en guitares passe devant des cordes');
verifier($guitare > $folk, 'le nom qui commence par le mot passe devant');
verifier(recherche_score(['housse', 'guitare'], ['nom' => 'Housse guitare', 'categories' => ['Housses']]) >= 100,
    'la housse demandée ne recule pas');
verifier(recherche_score(['piano'], ['nom' => 'Guitare', 'categories' => ['Guitares']]) === null,
    'un mot absent partout : pas un résultat');
verifier(recherche_score(['electrique'], ['nom' => 'Guitare Électrique Fender']) !== null, 'accents pliés');
verifier(recherche_score(['yamaha', 'guitare'], ['nom' => 'C40 classique', 'marque' => 'Yamaha',
    'categories' => ['Guitares classiques']]) !== null, 'chaque mot peut venir d\'un champ différent');
verifier(recherche_score(['ma540'], ['nom' => 'Cordes', 'sku' => 'MA540']) >= 90, 'référence exacte');
verifier(recherche_nom_correspond(['guitare', 'folk'], 'Guitares folk'), 'un rayon qui porte tous les mots');
verifier(!recherche_nom_correspond(['guitare', 'piano'], 'Guitares folk'), 'pas un rayon qui en manque un');

// ── Filtres et facettes ────────────────────────────────────────────────────
$res = [
    ['id' => 'a', 'marque_id' => 'y', 'marque' => 'Yamaha', 'prix' => 150.0, 'stock' => 2, 'categories' => ['cl']],
    ['id' => 'b', 'marque_id' => 's', 'marque' => 'Sigma', 'prix' => 450.0, 'stock' => 0, 'categories' => ['fk']],
    ['id' => 'c', 'marque_id' => 'y', 'marque' => 'Yamaha', 'prix' => 600.0, 'stock' => 1, 'categories' => ['fk', 'fk']],
];
$f = recherche_filtrer($res, []);
verifier(count($f['retenus']) === 3 && $f['en_stock'] === 2, 'sans filtre, tout passe');
verifier($f['rayons'] === ['cl' => 1, 'fk' => 2], 'une catégorie en double ne compte qu\'une fois');
verifier($f['prix'] === ['min' => 150.0, 'max' => 600.0], 'fourchette de prix');
$f = recherche_filtrer($res, ['marque' => 'y']);
verifier(count($f['retenus']) === 2, 'filtre marque');
verifier(isset($f['marques']['s']) && $f['marques']['s']['count'] === 1, 'les autres marques restent comptées');
verifier($f['rayons'] === ['cl' => 1, 'fk' => 1], 'les rayons suivent la marque choisie');
$f = recherche_filtrer($res, ['rayon' => ['fk' => true], 'stock' => true, 'max' => 500.0]);
verifier(array_column($f['retenus'], 'id') === [], 'filtres cumulés');
$f = recherche_filtrer($res, ['rayon' => ['fk' => true], 'stock' => true]);
verifier(array_column($f['retenus'], 'id') === ['c'], 'rayon et stock');
$g = recherche_filtrer([
    ['id' => 'a', 'marque_id' => null, 'marque' => null, 'prix' => 1.0, 'stock' => 1, 'categories' => ['e1', 'e2']],
    ['id' => 'b', 'marque_id' => null, 'marque' => null, 'prix' => 1.0, 'stock' => 1, 'categories' => ['e2']],
], [], ['e1' => 'guitares electriques', 'e2' => 'guitares electriques']);
verifier($g['rayons'] === ['guitares electriques' => 2], 'rayons homonymes regroupés, un produit compté une fois');
verifier(recherche_rayon_accessoire(['guitare'], 'Accessoire guitares'), 'un rayon d\'accessoires non demandé');
verifier(!recherche_rayon_accessoire(['accessoire', 'guitare'], 'Accessoire guitares'), 'un rayon d\'accessoires demandé');
$r = recherche_trier_rayons(['guitare'], [
    ['name' => 'Accessoire guitares', 'count' => 506], ['name' => 'Guitares & basses', 'count' => 504], ['name' => 'Guitares folk', 'count' => 78],
]);
verifier(array_column($r, 'name') === ['Guitares & basses', 'Guitares folk', 'Accessoire guitares'], 'les accessoires après les instruments');
$t = recherche_trier([
    ['nom' => 'b', 'score' => 10, 'prix' => 5.0], ['nom' => 'a', 'score' => 10, 'prix' => 9.0], ['nom' => 'c', 'score' => 50, 'prix' => 1.0],
], 'pertinence');
verifier(array_column($t, 'nom') === ['c', 'a', 'b'], 'pertinence puis nom');
$t = recherche_trier($t, 'prix_desc');
verifier(array_column($t, 'nom') === ['a', 'b', 'c'], 'prix décroissant');

echo ($echecs === 0 ? 'OK' : 'ÉCHECS') . " — $total cas, $echecs échec(s)\n";
exit($echecs === 0 ? 0 : 1);
