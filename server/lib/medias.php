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
 * Le suffixe de version des URL d'une entité, `?v=<12 caractères>`, ou ''.
 *
 * ─── POURQUOI (16 décembre 2026) ───────────────────────────────────────────
 * Le nom d'une image est CALCULÉ (`<kind>/<legacy_id>/<rang>.<ext>`, et
 * `<rang>-<taille>.webp` pour une vignette) : remplacer la photo réécrit le
 * MÊME nom. Les médias n'ayant aucun `Cache-Control`, un navigateur qui avait
 * vu l'ancienne photo la gardait par son cache HEURISTIQUE — environ 10 % de
 * l'âge du fichier, soit des jours pour une photo vieille de quelques mois.
 *
 * `image_checksum` (écrit par images-sync.php, SHA-1 de la liste ordonnée des
 * SHA-256 des octets) change dès qu'une image de l'entité change, s'ajoute,
 * s'en va ou change de rang : le mettre dans l'URL fait de toute nouvelle
 * photo une NOUVELLE adresse. Une seule version pour toutes les images d'une
 * entité : réordonner une galerie fait recharger ses images une fois, rien de
 * plus. Sans empreinte (colonne vide), pas de suffixe — l'URL d'avant.
 *
 * Ce n'est pas une raison de figer les médias (`immutable`) dans le
 * `.htaccess` : une URL sans suffixe reste possible.
 */
function medias_version(?string $imageChecksum): string
{
    $propre = preg_replace('/[^A-Za-z0-9]/', '', (string) $imageChecksum) ?? '';
    return $propre === '' ? '' : '?v=' . substr($propre, 0, 12);
}

/**
 * @param string $base     le résultat de `medias_base()`
 * @param string $version  le résultat de `medias_version()`, '' par défaut
 * @return list<string>
 */
function medias_urls(string $base, ?string $imagePaths, string $version = ''): array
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
        $urls[] = $base . ltrim($chemin, '/') . $version;
    }
    return $urls;
}
