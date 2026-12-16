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

echo ($echecs === 0 ? 'OK' : 'ÉCHECS') . " — $total cas, $echecs échec(s)\n";
exit($echecs === 0 ? 0 : 1);
