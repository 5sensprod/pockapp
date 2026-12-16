<?php
/**
 * Les VIGNETTES des images du catalogue (16 décembre 2026).
 *
 * Incluse par `api/images-sync.php` (à la réception), `api/vignettes.php` (le
 * rattrapage des images déjà en ligne) et `api/catalog.php` (la lecture). Les
 * trois se déposent AVEC elle. Gardien : `tests/vignettes-test.php`.
 *
 * ─── CE QUI A ÉTÉ MESURÉ ──────────────────────────────────────────────────
 * Lighthouse sur la production, ce jour : `/shop` téléchargeait 26 Mo
 * d'images, dont des JPEG ORIGINAUX de 3,7 Mo affichés dans des cartes
 * d'environ 300 px ; la page rayon « guitares-basses » 7,4 Mo, et 9,2 s de
 * tâche longue en mobile, faite surtout de décodage. Le chargement différé
 * réduit le NOMBRE d'images chargées, pas le poids de chacune.
 *
 * ─── CE QUE FAIT CE FICHIER ───────────────────────────────────────────────
 * Il réduit le rang 0 d'une entité — la photo des grilles — en deux WebP, dont
 * le plus grand côté vaut 320 et 640 px. Une carte fait ~300 px CSS : 320 sert
 * l'écran ordinaire, 640 l'écran à double densité. Le site les annonce en
 * `srcset` et le navigateur choisit.
 *
 * ─── TROIS RÈGLES ─────────────────────────────────────────────────────────
 * 1. **Le nom est CALCULÉ**, comme celui de l'original (§4.1 de la
 *    conception) : `<kind>/<legacy_id>/<rang>-<taille>.webp`, dans le MÊME
 *    dossier que l'original. Le ménage d'`images-sync.php` les voit donc, et
 *    efface celles qu'aucune liste ne désigne plus.
 * 2. **La colonne `thumb_paths` fait foi**, jamais le répertoire — même règle
 *    qu'`image_paths`. Elle n'est écrite qu'APRÈS les octets.
 * 3. **Une vignette manquée n'est jamais une erreur.** GD absent, photo
 *    illisible, mémoire trop courte : la colonne reste NULL et le site montre
 *    l'original, comme avant. L'envoi de l'original, lui, a réussi — refuser
 *    ici annoncerait un échec après une réussite.
 *
 * ⚠️ Le nom ne change pas quand la photo change : le cache du navigateur
 * revalide par ETag, comme pour les originaux. JAMAIS `immutable` ici.
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

/** Les plus grands côtés produits, du plus petit au plus grand. */
const VIGNETTES_TAILLES = [320, 640];

/**
 * Qualité WebP. Mesuré à 78 le 16 décembre 2026 sur 50 photos du catalogue :
 * 25 Ko en moyenne pour la 640, 45 sur 50 sous 50 Ko, 90 Ko au pire
 * (`16-conception-images.md`, §10). Changer ce nombre, c'est relancer le
 * rattrapage avec `force=1`.
 */
const VIGNETTES_QUALITE = 78;

/**
 * Au-delà, on ne décode pas : GD tient ~5 octets par pixel en mémoire, et une
 * photo de 40 Mpx en demanderait 200 Mo sur un mutualisé.
 */
const VIGNETTES_PIXELS_MAX = 40000000;

/** Les types (au sens des fichiers rangés par le miroir) qui ont une vignette. */
const VIGNETTES_KINDS = ['products', 'categories'];

/**
 * Ce que le serveur sait faire, pour l'état du rattrapage. Rien d'autre ne
 * décide sur cette base : `vignettes_fabriquer` rend null si GD manque.
 *
 * @return array{gd:bool,webp:bool,avif:bool}
 */
function vignettes_capacites(): array
{
    $gd = function_exists('imagecreatetruecolor') && function_exists('imagecopyresampled');
    $webp = $gd && function_exists('imagewebp') && (imagetypes() & IMG_WEBP) !== 0;
    return [
        'gd'   => $gd,
        'webp' => $webp,
        'avif' => $gd && function_exists('imagecreatefromavif'),
    ];
}

/**
 * Relève `memory_limit` à 256 Mo s'il est plus bas. Un JPEG de 12 Mpx tient
 * ~60 Mo décodé ; le défaut de beaucoup d'hébergeurs (128 Mo) suffit, mais pas
 * toujours avec une seconde image en mémoire. Sans effet si l'hébergeur
 * l'interdit — la vignette échouera alors proprement.
 */
function vignettes_preparer_memoire(): void
{
    $actuel = vignettes_octets((string) ini_get('memory_limit'));
    if ($actuel !== -1 && $actuel < 256 * 1024 * 1024) {
        @ini_set('memory_limit', '256M');
    }
}

/** `128M` → octets ; -1 pour « illimité ». */
function vignettes_octets(string $valeur): int
{
    $valeur = trim($valeur);
    if ($valeur === '' || $valeur === '-1') {
        return -1;
    }
    $unite = strtolower(substr($valeur, -1));
    $nombre = (int) $valeur;
    switch ($unite) {
        case 'g':
            return $nombre * 1024 * 1024 * 1024;
        case 'm':
            return $nombre * 1024 * 1024;
        case 'k':
            return $nombre * 1024;
        default:
            return $nombre;
    }
}

/** Le nom de base d'une vignette : `0-320.webp`. */
function vignette_nom(int $rang, int $taille): string
{
    return $rang . '-' . $taille . '.webp';
}

/**
 * Les dimensions d'une vignette : le plus grand côté ramené à `$taille`,
 * JAMAIS agrandi.
 *
 * @return array{0:int,1:int}
 */
function vignette_dimensions(int $largeur, int $hauteur, int $taille): array
{
    $cote = max($largeur, $hauteur);
    if ($cote <= $taille) {
        return [$largeur, $hauteur];
    }
    $echelle = $taille / $cote;
    return [
        max(1, (int) round($largeur * $echelle)),
        max(1, (int) round($hauteur * $echelle)),
    ];
}

/**
 * L'orientation EXIF d'un JPEG (1 à 8), lue sans l'extension `exif`, qui
 * manque sur bien des hébergements. 1 si absente ou illisible.
 *
 * Nécessaire parce que GD IGNORE l'EXIF alors que le navigateur l'applique :
 * sans elle, une photo de téléphone prise en portrait s'afficherait couchée en
 * vignette et debout en original.
 */
function vignette_orientation(string $fichier): int
{
    $f = @fopen($fichier, 'rb');
    if ($f === false) {
        return 1;
    }
    $debut = (string) fread($f, 131072);
    fclose($f);

    if (strncmp($debut, "\xFF\xD8", 2) !== 0) {
        return 1;
    }

    // Parcours des segments jusqu'à APP1 « Exif ».
    $pos = 2;
    $n = strlen($debut);
    while ($pos + 4 <= $n) {
        if ($debut[$pos] !== "\xFF") {
            return 1;
        }
        $marqueur = ord($debut[$pos + 1]);
        if ($marqueur === 0xDA || $marqueur === 0xD9) {
            return 1; // début des données d'image : pas d'EXIF avant
        }
        $longueur = (ord($debut[$pos + 2]) << 8) | ord($debut[$pos + 3]);
        if ($longueur < 2) {
            return 1;
        }
        if ($marqueur === 0xE1 && substr($debut, $pos + 4, 6) === "Exif\0\0") {
            return vignette_orientation_tiff(substr($debut, $pos + 10, $longueur - 8));
        }
        $pos += 2 + $longueur;
    }
    return 1;
}

/** Le tag 0x0112 de l'IFD0 d'un bloc TIFF. */
function vignette_orientation_tiff(string $tiff): int
{
    if (strlen($tiff) < 8) {
        return 1;
    }
    $ordre = substr($tiff, 0, 2);
    if ($ordre === 'II') {
        $u16 = 'v';
        $u32 = 'V';
    } elseif ($ordre === 'MM') {
        $u16 = 'n';
        $u32 = 'N';
    } else {
        return 1;
    }
    $ifd = unpack($u32, substr($tiff, 4, 4))[1];
    if ($ifd + 2 > strlen($tiff)) {
        return 1;
    }
    $entrees = unpack($u16, substr($tiff, $ifd, 2))[1];
    for ($i = 0; $i < $entrees; $i++) {
        $o = $ifd + 2 + $i * 12;
        if ($o + 12 > strlen($tiff)) {
            return 1;
        }
        $tag = unpack($u16, substr($tiff, $o, 2))[1];
        if ($tag === 0x0112) {
            $valeur = unpack($u16, substr($tiff, $o + 8, 2))[1];
            return ($valeur >= 1 && $valeur <= 8) ? $valeur : 1;
        }
    }
    return 1;
}

/**
 * Applique une orientation EXIF à une image GD. Rend l'image redressée (une
 * nouvelle ressource si elle a tourné).
 *
 * @param resource|\GdImage $image
 * @return resource|\GdImage
 */
function vignette_redresser($image, int $orientation)
{
    // imagerotate tourne dans le sens TRIGONOMÉTRIQUE (anti-horaire).
    switch ($orientation) {
        case 2:
            imageflip($image, IMG_FLIP_HORIZONTAL);
            return $image;
        case 3:
            return imagerotate($image, 180, 0) ?: $image;
        case 4:
            imageflip($image, IMG_FLIP_VERTICAL);
            return $image;
        case 5:
            imageflip($image, IMG_FLIP_HORIZONTAL);
            return imagerotate($image, 90, 0) ?: $image;
        case 6:
            return imagerotate($image, -90, 0) ?: $image;
        case 7:
            imageflip($image, IMG_FLIP_HORIZONTAL);
            return imagerotate($image, -90, 0) ?: $image;
        case 8:
            return imagerotate($image, 90, 0) ?: $image;
        default:
            return $image;
    }
}

/**
 * Fabrique les vignettes du fichier `$source`, rang `$rang`, dans `$dir`.
 *
 * Rend les NOMS DE BASE écrits, par taille — `[320 => '0-320.webp', 640 => …]`
 * —, ou null si UNE SEULE a échoué : une liste à moitié écrite ne serait pas
 * annoncée par la colonne, et le site retomberait sur l'original. `$erreur`
 * dit pourquoi, pour le journal et le rattrapage.
 *
 * Écriture par temporaire puis `rename`, dans le même dossier : un visiteur ne
 * lit jamais une vignette à moitié écrite. Un temporaire laissé par une
 * coupure est repris par le ménage d'`images-sync.php`.
 *
 * @return array<int,string>|null
 */
function vignettes_fabriquer(string $source, string $dir, int $rang, ?string &$erreur = null): ?array
{
    $erreur = null;
    $capacites = vignettes_capacites();
    if (!$capacites['webp']) {
        $erreur = 'gd_ou_webp_absent';
        return null;
    }

    $infos = @getimagesize($source);
    if ($infos === false) {
        $erreur = 'illisible';
        return null;
    }
    [$largeur, $hauteur, $type] = $infos;
    if ($largeur < 1 || $hauteur < 1) {
        $erreur = 'illisible';
        return null;
    }
    if ($largeur * $hauteur > VIGNETTES_PIXELS_MAX) {
        $erreur = 'trop_grande';
        return null;
    }

    $image = false;
    try {
        switch ($type) {
            case IMAGETYPE_JPEG:
                $image = @imagecreatefromjpeg($source);
                break;
            case IMAGETYPE_PNG:
                $image = @imagecreatefrompng($source);
                break;
            case IMAGETYPE_GIF:
                $image = @imagecreatefromgif($source);
                break;
            case IMAGETYPE_WEBP:
                $image = @imagecreatefromwebp($source);
                break;
            default:
                if (defined('IMAGETYPE_AVIF') && $type === IMAGETYPE_AVIF && $capacites['avif']) {
                    $image = @imagecreatefromavif($source);
                }
        }
    } catch (\Throwable $e) {
        $image = false;
    }
    if ($image === false || $image === null) {
        $erreur = 'format_non_pris_en_charge';
        return null;
    }

    if ($type === IMAGETYPE_JPEG) {
        $image = vignette_redresser($image, vignette_orientation($source));
    }
    if (!imageistruecolor($image)) {
        imagepalettetotruecolor($image);
    }
    $largeur = imagesx($image);
    $hauteur = imagesy($image);

    $ecrits = [];
    $noms = [];
    foreach (VIGNETTES_TAILLES as $taille) {
        [$l, $h] = vignette_dimensions($largeur, $hauteur, $taille);
        $vignette = imagecreatetruecolor($l, $h);
        if ($vignette === false) {
            $erreur = 'memoire';
            break;
        }
        // La transparence d'un logo ou d'un PNG détouré survit en WebP.
        imagealphablending($vignette, false);
        imagesavealpha($vignette, true);
        imagefill($vignette, 0, 0, imagecolorallocatealpha($vignette, 255, 255, 255, 127));
        imagecopyresampled($vignette, $image, 0, 0, 0, 0, $l, $h, $largeur, $hauteur);

        $nom = vignette_nom($rang, $taille);
        $temporaire = $dir . '/' . $nom . '.tmp';
        $ok = @imagewebp($vignette, $temporaire, VIGNETTES_QUALITE);
        imagedestroy($vignette);
        if (!$ok || !@rename($temporaire, $dir . '/' . $nom)) {
            @unlink($temporaire);
            $erreur = 'ecriture';
            break;
        }
        @chmod($dir . '/' . $nom, 0644);
        $ecrits[] = $dir . '/' . $nom;
        $noms[$taille] = $nom;
    }
    imagedestroy($image);

    if ($erreur !== null) {
        return null;
    }
    return $noms;
}

/**
 * La valeur de la colonne `thumb_paths` : `{"320":"products/x/0-320.webp",…}`,
 * ou null.
 *
 * @param array<int,string>|null $noms  ce que rend `vignettes_fabriquer`
 */
function vignettes_colonne(string $kind, string $legacyId, ?array $noms): ?string
{
    if ($noms === null || $noms === []) {
        return null;
    }
    $chemins = [];
    foreach ($noms as $taille => $nom) {
        $chemins[(string) $taille] = $kind . '/' . $legacyId . '/' . $nom;
    }
    return json_encode($chemins, JSON_UNESCAPED_SLASHES | JSON_FORCE_OBJECT);
}

/**
 * Les URL publiques d'une colonne `thumb_paths` : `{"320":url,"640":url}`, ou
 * null. Même prudence que `medias_urls` : colonne mal formée, chemin qui
 * remonte, préfixe absent — null, et le site montre l'original.
 *
 * @return array<string,string>|null
 */
function vignettes_urls(string $base, ?string $thumbPaths, string $version = ''): ?array
{
    if ($thumbPaths === null || $thumbPaths === '' || $base === '') {
        return null;
    }
    $chemins = json_decode($thumbPaths, true);
    if (!is_array($chemins) || $chemins === []) {
        return null;
    }
    $urls = [];
    foreach ($chemins as $taille => $chemin) {
        if (preg_match('/^[1-9][0-9]{1,3}$/', (string) $taille) !== 1) {
            return null;
        }
        if (!is_string($chemin) || $chemin === '' || strpos($chemin, '..') !== false) {
            return null;
        }
        // `$version` : `medias_version()` de l'entité (lib/medias.php) — une
        // vignette se réécrit sous le même nom quand la photo change.
        $urls[(string) $taille] = $base . ltrim($chemin, '/') . $version;
    }
    return $urls;
}
