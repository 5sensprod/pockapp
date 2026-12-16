<?php
/**
 * Les URL publiques d'une colonne `image_paths` — partagées par `catalog.php`
 * et le rendu serveur des pages (`seo/page.php`, `seo/sitemap.php`).
 *
 * Extrait de `catalog.php` le 16 décembre 2026, avec la même règle : la colonne
 * fait foi, jamais le répertoire ; l'ordre est le sens (rang 0 = principale) ;
 * on s'arrête au premier trou ; sans préfixe configuré, aucune URL. La raison
 * de chacune est écrite au-dessus de `media_urls()`, dans `catalog.php`.
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

/**
 * Le préfixe public des médias, barre finale garantie, ou '' s'il manque.
 *
 * @param mixed $valeur  `media_base_url` tel que lu dans config.php
 */
function medias_base($valeur): string
{
    return is_string($valeur) && $valeur !== '' ? rtrim($valeur, '/') . '/' : '';
}

/**
 * @param string $base  le résultat de `medias_base()`
 * @return list<string>
 */
function medias_urls(string $base, ?string $imagePaths): array
{
    if ($imagePaths === null || $imagePaths === '' || $base === '') {
        return [];
    }

    $chemins = json_decode($imagePaths, true);
    if (!is_array($chemins)) {
        return [];
    }

    // Une LISTE, pas un objet : la clé EST le rang (`array_is_list` demande
    // PHP 8.1).
    if ($chemins !== [] && array_keys($chemins) !== range(0, count($chemins) - 1)) {
        return [];
    }

    $urls = [];
    foreach ($chemins as $chemin) {
        if (!is_string($chemin) || $chemin === '' || strpos($chemin, '..') !== false) {
            break;
        }
        $urls[] = $base . ltrim($chemin, '/');
    }
    return $urls;
}
