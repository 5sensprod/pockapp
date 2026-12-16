<?php
/**
 * L'arbre des rayons — UNE seule lecture, pour `catalog.php` ET le rendu
 * serveur des pages (`seo/page.php`, `seo/sitemap.php`).
 *
 * Extrait de `catalog.php` le 16 décembre 2026, quand le référencement a eu
 * besoin de désigner LA MÊME catégorie que la page du site. Le départage d'un
 * slug porté par plusieurs lignes (constaté le 2026-09-09, voir catalog.php)
 * est une règle : si le serveur de pages en avait une copie, la balise
 * canonique et la page affichée finiraient par parler de deux rayons
 * différents. D'où ce fichier, inclus par les trois.
 *
 * Les fonctions sont PURES sauf `rayons_lire_arbre`, `rayons_paires_publiees`
 * et `rayons_choisir`, qui lisent la base : le reste se teste sans MySQL
 * (`tests/rayons-test.php`).
 *
 * PHP 7.4+ (MySQL 5.7 du mutualisé : pas de CTE, d'où l'arbre en PHP).
 */

declare(strict_types=1);

/**
 * Indexe des lignes `legacy_id, parent, …` : le nœud par identifiant, et les
 * enfants de chaque parent. Les identifiants sont des CHAÎNES partout.
 *
 * @param array<int,array<string,mixed>> $lignes
 * @return array{noeuds: array<string,array<string,mixed>>, enfants: array<string,list<string>>}
 */
function rayons_arbre(array $lignes): array
{
    $noeuds = [];
    $enfants = [];
    foreach ($lignes as $ligne) {
        $id = (string) $ligne['legacy_id'];
        $noeuds[$id] = $ligne;

        $parent = $ligne['parent'] ?? null;
        if ($parent === null || $parent === '') {
            continue;
        }
        $enfants[(string) $parent][] = $id;
    }

    return ['noeuds' => $noeuds, 'enfants' => $enfants];
}

/**
 * L'arbre entier en une lecture — 463 catégories.
 *
 * @return array{noeuds: array<string,array<string,mixed>>, enfants: array<string,list<string>>}
 */
function rayons_lire_arbre(PDO $pdo, string $tCategories): array
{
    return rayons_arbre($pdo->query(sprintf(
        'SELECT legacy_id, parent, name, slug FROM `%s`',
        $tCategories
    ))->fetchAll());
}

/**
 * Identifiants d'une branche, racine comprise.
 *
 * Le jeu des visités n'est pas décoratif : `parent` est une colonne libre,
 * rien n'interdit un cycle, et sans lui la descente tournerait indéfiniment.
 *
 * @param array<string,list<string>> $enfants
 * @return list<string>
 */
function rayons_branche(array $enfants, string $racine): array
{
    $vus = [$racine => true];
    $pile = [$racine];

    while ($pile !== []) {
        $courant = (string) array_pop($pile);
        foreach ($enfants[$courant] ?? [] as $enfant) {
            if (!isset($vus[$enfant])) {
                $vus[$enfant] = true;
                $pile[] = $enfant;
            }
        }
    }

    // `array_keys` rendrait un ENTIER pour un identifiant tout en chiffres.
    return array_map('strval', array_keys($vus));
}

/**
 * Les ancêtres d'une catégorie, de la RACINE vers le parent direct — l'ordre
 * dans lequel un fil d'Ariane se lit. La catégorie elle-même n'y figure pas.
 *
 * Garde-fou sur les visités, comme pour la descente.
 *
 * @param array<string,array<string,mixed>> $noeuds
 * @return list<array{id: string, name: string, slug: ?string}>
 */
function rayons_ancetres(array $noeuds, string $depart): array
{
    $chaine = [];
    $vus = [];
    $courant = $noeuds[$depart]['parent'] ?? null;

    while ($courant !== null && $courant !== '' && isset($noeuds[(string) $courant])) {
        $cle = (string) $courant;
        if (isset($vus[$cle])) {
            break;
        }
        $vus[$cle] = true;

        $noeud = $noeuds[$cle];
        array_unshift($chaine, [
            'id'   => (string) $noeud['legacy_id'],
            'name' => (string) $noeud['name'],
            'slug' => $noeud['slug'] !== null ? (string) $noeud['slug'] : null,
        ]);

        $courant = $noeud['parent'];
    }

    return $chaine;
}

/**
 * Produits PUBLIÉS distincts d'une branche — un produit rattaché à deux
 * catégories sœurs ne compte qu'une fois dans leur ancêtre.
 *
 * @param list<string> $branche
 * @param array<string,list<string>> $produitsParCategorie
 */
function rayons_compter(array $branche, array $produitsParCategorie): int
{
    $vus = [];
    foreach ($branche as $categorie) {
        foreach ($produitsParCategorie[$categorie] ?? [] as $produit) {
            $vus[$produit] = true;
        }
    }
    return count($vus);
}

/**
 * Les couples (catégorie → produits publiés) pour une liste de catégories,
 * ou pour TOUTES si la liste est `null`.
 *
 * @param list<string>|null $categories
 * @return array<string,list<string>>
 */
function rayons_paires_publiees(PDO $pdo, string $tProdcat, string $tProducts, ?array $categories): array
{
    if ($categories === []) {
        return [];
    }

    $filtre = $categories === null
        ? ''
        : sprintf(' AND pc.category_legacy_id IN (%s)', implode(',', array_fill(0, count($categories), '?')));

    $st = $pdo->prepare(sprintf(
        'SELECT pc.category_legacy_id, pc.product_legacy_id
           FROM `%s` pc
           JOIN `%s` p ON p.legacy_id = pc.product_legacy_id
          WHERE p.status = \'published\'%s',
        $tProdcat,
        $tProducts,
        $filtre
    ));
    $st->execute($categories === null ? [] : array_values($categories));

    $parCategorie = [];
    foreach ($st->fetchAll() as $paire) {
        $parCategorie[(string) $paire['category_legacy_id']][] = (string) $paire['product_legacy_id'];
    }
    return $parCategorie;
}

/**
 * Parmi des lignes qui partagent un slug, celle dont la BRANCHE porte le plus
 * de produits publiés. À égalité, la première ligne : deux branches également
 * fournies ne se départagent par rien de plus honnête. Pure.
 *
 * @param list<array<string,mixed>> $candidates   non vide
 * @param array<string,list<string>> $enfants
 * @param array<string,list<string>> $produitsParCategorie
 * @return array<string,mixed>
 */
function rayons_mieux_fourni(array $candidates, array $enfants, array $produitsParCategorie): array
{
    $meilleure = $candidates[0];
    $meilleurCompte = -1;
    foreach ($candidates as $candidate) {
        $compte = rayons_compter(
            rayons_branche($enfants, (string) $candidate['legacy_id']),
            $produitsParCategorie
        );
        // Strictement supérieur : à égalité, la première ligne gagne.
        if ($compte > $meilleurCompte) {
            $meilleurCompte = $compte;
            $meilleure = $candidate;
        }
    }
    return $meilleure;
}

/**
 * La catégorie que désigne un slug porté par une ou plusieurs lignes.
 *
 * Un seul aller-retour, et seulement dans le cas ambigu : les couples de
 * l'union des branches candidates.
 *
 * @param list<array<string,mixed>> $candidates   non vide
 * @param array<string,list<string>> $enfants
 * @return array<string,mixed>
 */
function rayons_choisir(PDO $pdo, array $enfants, array $candidates, string $tProdcat, string $tProducts): array
{
    if (count($candidates) < 2) {
        return $candidates[0];
    }

    $union = [];
    foreach ($candidates as $candidate) {
        foreach (rayons_branche($enfants, (string) $candidate['legacy_id']) as $categorie) {
            $union[$categorie] = true;
        }
    }

    return rayons_mieux_fourni(
        $candidates,
        $enfants,
        rayons_paires_publiees($pdo, $tProdcat, $tProducts, array_map('strval', array_keys($union)))
    );
}

/**
 * Les rayons EN LIGNE : ceux dont la branche porte au moins un produit publié.
 * C'est la règle `total > 0` de la page catégorie, calculée pour tout l'arbre
 * d'un coup — chaque catégorie qui porte un produit allume ses ancêtres. Pure.
 *
 * @param array<string,array<string,mixed>> $noeuds
 * @param array<string,list<string>> $produitsParCategorie
 * @return array<string,true>
 */
function rayons_en_ligne(array $noeuds, array $produitsParCategorie): array
{
    $allumes = [];
    foreach ($produitsParCategorie as $categorie => $produits) {
        $courant = (string) $categorie;
        // Garde-fou : un cycle s'arrête sur un nœud déjà allumé.
        while ($produits !== [] && isset($noeuds[$courant]) && !isset($allumes[$courant])) {
            $allumes[$courant] = true;
            $parent = $noeuds[$courant]['parent'] ?? null;
            if ($parent === null || $parent === '') {
                break;
            }
            $courant = (string) $parent;
        }
    }
    return $allumes;
}
