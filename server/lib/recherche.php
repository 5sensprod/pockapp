<?php
/**
 * La recherche par MOTS du catalogue — une seule copie de la règle.
 *
 * Servie depuis le 16 décembre 2026 par l'action `category` de `catalog.php`
 * (paramètre `q` : chercher DANS un rayon, branche comprise). Écrite pour être
 * reprise par l'action `search` quand la recherche globale sera refaite.
 *
 * La règle :
 * - la saisie est découpée en mots ; CHAQUE mot doit se retrouver dans le nom,
 *   la référence ou la marque (« guitare yamaha » ne rend plus seulement les
 *   noms qui portent ce texte d'un bloc) ;
 * - un mot d'une lettre est ignoré, et au plus 6 mots sont gardés ;
 * - un `s` final est retiré d'un mot de plus de 3 lettres : « guitares »
 *   trouve « guitare » et « guitares » ;
 * - accents et casse : rien à faire ici, la collation `utf8mb4_unicode_ci`
 *   des colonnes les ignore déjà dans un LIKE (`sql/schema.sql`) ;
 * - `%`, `_` et l'antislash sont échappés : ce sont des jokers LIKE.
 *
 * Paramètres POSITIONNELS uniquement : le PDO de `catalog.php` prépare en
 * natif et refuse un même paramètre nommé deux fois (HY093), et la liste de
 * la branche d'un rayon est déjà positionnelle.
 */

declare(strict_types=1);

const RECHERCHE_MOTS_MAX = 6;

/** Les mots utiles d'une saisie, normalisés pour un LIKE. */
function recherche_mots(string $saisie): array
{
    $saisie = mb_substr(trim($saisie), 0, 100);
    $morceaux = preg_split('/[\s,;:\/+()"\']+/u', $saisie, -1, PREG_SPLIT_NO_EMPTY) ?: [];

    $mots = [];
    foreach ($morceaux as $mot) {
        $mot = mb_strtolower($mot);
        if (mb_strlen($mot) < 2) {
            continue;
        }
        if (mb_strlen($mot) > 3 && mb_substr($mot, -1) === 's') {
            $mot = mb_substr($mot, 0, -1);
        }
        $mots[$mot] = true;
        if (count($mots) === RECHERCHE_MOTS_MAX) {
            break;
        }
    }
    return array_keys($mots);
}

/**
 * La condition SQL qui exige chaque mot, et ses paramètres dans l'ordre.
 * `$p` et `$b` sont les alias de la table produits et de la table marques
 * (jointe en LEFT JOIN par l'appelant). Sans mot : condition vide.
 *
 * @return array{0: string, 1: list<string>}
 */
function recherche_condition(array $mots, string $p = 'p', string $b = 'b'): array
{
    $clauses = [];
    $params = [];
    foreach ($mots as $mot) {
        $motif = '%' . addcslashes((string) $mot, '%_' . chr(92)) . '%';
        $clauses[] = "($p.name LIKE ? OR $p.sku LIKE ? OR $b.name LIKE ?)";
        array_push($params, $motif, $motif, $motif);
    }
    return [implode(' AND ', $clauses), $params];
}
