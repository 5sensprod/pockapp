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

// ═══════════════════════════════════════════════════════════════════════════
// LA RECHERCHE GLOBALE (16 décembre 2026) — pertinence, filtres, facettes
// ═══════════════════════════════════════════════════════════════════════════
// `catalog.php` (action `search`) lit les CANDIDATS — les produits publiés où
// chaque mot se retrouve dans le nom, la référence, la marque ou le nom d'une
// catégorie — puis tout le reste se décide ici, en fonctions PURES : la
// pertinence, les filtres et les compteurs des facettes. Quelques centaines
// de candidats au plus, sur un catalogue de ~2500 produits : PHP les classe
// en quelques millisecondes, et MySQL 5.7 du mutualisé n'aurait ni FULLTEXT
// réglable ni de quoi exprimer cette pertinence lisiblement.

/**
 * Les mots qui désignent un ACCESSOIRE plutôt qu'un instrument. Un produit
 * dont le nom en porte un recule quand la saisie ne le demande pas :
 * « guitare » doit montrer des guitares avant « Housse guitare ».
 * Formes PLIÉES (minuscules, sans accent, sans s final).
 */
const RECHERCHE_ACCESSOIRES = [
    'housse', 'etui', 'cable', 'corde', 'sangle', 'mediator', 'capodastre',
    'capo', 'support', 'stand', 'pied', 'accordeur', 'adaptateur', 'methode',
    'partition', 'recueil', 'cheville', 'mecanique', 'chevalet', 'sillet',
    'potentiometre', 'pupitre', 'repose', 'nettoyant', 'polish',
    'entretien', 'piece', 'courroie', 'protection', 'flight', 'case',
    'accessoire',
];

/** Minuscules, sans accent : la forme sous laquelle tout se compare. */
function recherche_plier(string $texte): string
{
    $texte = mb_strtolower($texte);
    return strtr($texte, [
        'à' => 'a', 'á' => 'a', 'â' => 'a', 'ä' => 'a', 'ã' => 'a', 'å' => 'a',
        'ç' => 'c', 'è' => 'e', 'é' => 'e', 'ê' => 'e', 'ë' => 'e',
        'ì' => 'i', 'í' => 'i', 'î' => 'i', 'ï' => 'i', 'ñ' => 'n',
        'ò' => 'o', 'ó' => 'o', 'ô' => 'o', 'ö' => 'o', 'õ' => 'o',
        'ù' => 'u', 'ú' => 'u', 'û' => 'u', 'ü' => 'u', 'ý' => 'y', 'ÿ' => 'y',
        'œ' => 'oe', 'æ' => 'ae',
    ]);
}

/** Les jetons d'un texte, pliés, sans s final au-delà de 3 lettres. */
function recherche_jetons(string $texte): array
{
    $jetons = preg_split('/[^a-z0-9]+/', recherche_plier($texte), -1, PREG_SPLIT_NO_EMPTY) ?: [];
    return array_map(
        static fn (string $j): string => strlen($j) > 3 && substr($j, -1) === 's' ? substr($j, 0, -1) : $j,
        $jetons
    );
}

/** Un mot de la saisie commence-t-il un des jetons ? */
function recherche_debut_de_jeton(string $mot, array $jetons): bool
{
    foreach ($jetons as $jeton) {
        if (strncmp($jeton, $mot, strlen($mot)) === 0) {
            return true;
        }
    }
    return false;
}

/**
 * La pertinence d'un produit pour une saisie, ou `null` si un mot ne s'y
 * retrouve nulle part (le produit n'est alors pas un résultat).
 *
 * @param list<string> $mots  sortis de `recherche_mots`
 * @param array{nom: string, marque?: ?string, sku?: ?string, categories?: list<string>, stock?: int} $produit
 *        `categories` : les noms des catégories du produit ET de leurs ancêtres.
 */
function recherche_score(array $mots, array $produit): ?int
{
    $nom = recherche_plier((string) $produit['nom']);
    $jetonsNom = recherche_jetons($nom);
    $jetonsMarque = recherche_jetons((string) ($produit['marque'] ?? ''));
    $sku = recherche_plier((string) ($produit['sku'] ?? ''));
    $jetonsCategories = recherche_jetons(implode(' ', $produit['categories'] ?? []));

    $score = 0;
    $motsPlies = [];
    $skuExact = false;
    foreach ($mots as $mot) {
        $mot = recherche_plier((string) $mot);
        $motsPlies[] = $mot;
        $trouve = false;

        if ($jetonsNom !== [] && strncmp($jetonsNom[0], $mot, strlen($mot)) === 0) {
            $score += 100;            // le nom COMMENCE par le mot
            $trouve = true;
        } elseif (in_array($mot, $jetonsNom, true)) {
            $score += 70;             // un mot entier du nom
            $trouve = true;
        } elseif (recherche_debut_de_jeton($mot, $jetonsNom)) {
            $score += 55;             // le début d'un mot du nom
            $trouve = true;
        } elseif (strpos($nom, $mot) !== false) {
            $score += 25;             // quelque part dans le nom
            $trouve = true;
        }

        if (recherche_debut_de_jeton($mot, $jetonsMarque)) {
            $score += 45;
            $trouve = true;
        }
        if ($sku !== '' && $sku === $mot) {
            $score += 90;
            $skuExact = true;
            $trouve = true;
        } elseif ($sku !== '' && strpos($sku, $mot) !== false) {
            $score += 15;
            $trouve = true;
        }
        if (recherche_debut_de_jeton($mot, $jetonsCategories)) {
            $score += 50;             // le rayon du produit le dit
            $trouve = true;
        }

        if (!$trouve) {
            return null;
        }
    }

    // Un accessoire recule, sauf si la saisie le demande ou nomme sa
    // référence. Il se reconnaît à son nom OU à son rayon (« Cordes guitare »,
    // « Accessoire guitares »).
    $accessoire = array_intersect(array_merge($jetonsNom, $jetonsCategories), RECHERCHE_ACCESSOIRES);
    if (!$skuExact && $accessoire !== [] && array_intersect($motsPlies, RECHERCHE_ACCESSOIRES) === []) {
        $score -= 60;
    }
    if ((int) ($produit['stock'] ?? 0) > 0) {
        $score += 15;
    }
    return $score;
}

/**
 * Filtre les résultats et compte les facettes.
 *
 * Chaque facette est comptée sur les résultats filtrés par les AUTRES
 * critères : choisir une marque ne fait pas disparaître les autres marques,
 * et le nombre affiché à côté d'une valeur est celui qu'on obtiendra en
 * cliquant dessus.
 *
 * @param list<array{id: string, marque_id: ?string, marque: ?string, prix: float, stock: int, categories: list<string>}> $resultats
 *        `categories` : les catégories DIRECTES du produit.
 * @param array{rayon?: ?array<string,true>, marque?: ?string, stock?: bool, max?: ?float} $filtres
 *        `rayon` : les identifiants de la branche choisie.
 * @param array<string,string> $groupes  catégorie → clé de regroupement : deux
 *        rayons homonymes (« Guitares électriques » rangé à deux endroits) n'en
 *        font qu'un dans la facette, et un produit rangé dans les deux n'y
 *        compte qu'une fois. Une catégorie absente est sa propre clé.
 * @return array{retenus: list<array>, marques: array<string,array{name: string, count: int}>, rayons: array<string,int>, en_stock: int, prix: ?array{min: float, max: float}}
 */
function recherche_filtrer(array $resultats, array $filtres, array $groupes = []): array
{
    $passe = static function (array $r, string $sauf) use ($filtres): bool {
        if ($sauf !== 'rayon' && !empty($filtres['rayon'])
            && array_intersect_key(array_flip($r['categories']), $filtres['rayon']) === []) {
            return false;
        }
        if ($sauf !== 'marque' && !empty($filtres['marque']) && $r['marque_id'] !== $filtres['marque']) {
            return false;
        }
        if ($sauf !== 'stock' && !empty($filtres['stock']) && $r['stock'] <= 0) {
            return false;
        }
        if ($sauf !== 'prix' && isset($filtres['max']) && $filtres['max'] !== null && $r['prix'] > $filtres['max']) {
            return false;
        }
        return true;
    };

    $retenus = [];
    $marques = [];
    $rayons = [];
    $enStock = 0;
    $min = null;
    $max = null;
    foreach ($resultats as $r) {
        if ($passe($r, '')) {
            $retenus[] = $r;
        }
        if ($r['marque_id'] !== null && $r['marque_id'] !== '' && $passe($r, 'marque')) {
            $marques[$r['marque_id']]['name'] = (string) $r['marque'];
            $marques[$r['marque_id']]['count'] = ($marques[$r['marque_id']]['count'] ?? 0) + 1;
        }
        if ($passe($r, 'rayon')) {
            $cles = [];
            foreach ($r['categories'] as $categorie) {
                $cles[$groupes[$categorie] ?? $categorie] = true;
            }
            foreach (array_keys($cles) as $cle) {
                $cle = (string) $cle;
                $rayons[$cle] = ($rayons[$cle] ?? 0) + 1;
            }
        }
        if ($r['stock'] > 0 && $passe($r, 'stock')) {
            $enStock++;
        }
        if ($passe($r, 'prix')) {
            $min = $min === null ? $r['prix'] : min($min, $r['prix']);
            $max = $max === null ? $r['prix'] : max($max, $r['prix']);
        }
    }

    return [
        'retenus'  => $retenus,
        'marques'  => $marques,
        'rayons'   => $rayons,
        'en_stock' => $enStock,
        'prix'     => $min === null ? null : ['min' => (float) $min, 'max' => (float) $max],
    ];
}

/** Le tri des résultats : pertinence (défaut), prix croissant ou décroissant. */
function recherche_trier(array $resultats, string $tri): array
{
    usort($resultats, static function (array $a, array $b) use ($tri): int {
        if ($tri === 'prix_asc' && $a['prix'] !== $b['prix']) {
            return $a['prix'] <=> $b['prix'];
        }
        if ($tri === 'prix_desc' && $a['prix'] !== $b['prix']) {
            return $b['prix'] <=> $a['prix'];
        }
        return [$b['score'], $a['nom']] <=> [$a['score'], $b['nom']];
    });
    return $resultats;
}

/**
 * Un rayon d'ACCESSOIRES que la saisie ne demande pas : il recule dans les
 * rayons proposés, comme un accessoire recule dans les produits.
 */
function recherche_rayon_accessoire(array $mots, string $nom): bool
{
    $motsPlies = array_map(static fn ($m) => recherche_plier((string) $m), $mots);
    return array_intersect(recherche_jetons($nom), RECHERCHE_ACCESSOIRES) !== []
        && array_intersect($motsPlies, RECHERCHE_ACCESSOIRES) === [];
}

/**
 * Les rayons proposés : les rayons d'accessoires non demandés après les
 * autres, puis du mieux fourni au moins fourni.
 *
 * @param list<array{name: string, count: int}> $rayons
 */
function recherche_trier_rayons(array $mots, array $rayons): array
{
    usort($rayons, static function (array $a, array $b) use ($mots): int {
        return [recherche_rayon_accessoire($mots, $a['name']), $b['count']]
            <=> [recherche_rayon_accessoire($mots, $b['name']), $a['count']];
    });
    return $rayons;
}

/**
 * Les noms qui correspondent à TOUS les mots — pour proposer un rayon ou une
 * marque au-dessus des produits.
 */
function recherche_nom_correspond(array $mots, string $nom): bool
{
    $jetons = recherche_jetons($nom);
    foreach ($mots as $mot) {
        if (!recherche_debut_de_jeton(recherche_plier((string) $mot), $jetons)) {
            return false;
        }
    }
    return $mots !== [];
}
