<?php
/**
 * Tests de `lib/vignettes.php`, en ligne de commande :
 *
 *     php server/tests/vignettes-test.php
 *
 * Demande GD avec WebP sur le poste (c'est le cas du PHP de développement).
 *
 * ⚠️ NE PAS DÉPOSER sur le mutualisé : ce dossier ne sert qu'au poste de
 * développement. Le garde ci-dessous le rend muet en HTTP, par précaution.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../lib/vignettes.php';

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

$capacites = vignettes_capacites();
if (!$capacites['webp']) {
    fwrite(STDERR, "GD avec WebP est requis pour ces tests.\n");
    exit(1);
}

$dir = sys_get_temp_dir() . '/vignettes-test-' . bin2hex(random_bytes(4));
mkdir($dir);

/** Une photo de synthèse : moitié gauche rouge, moitié droite bleue, du bruit. */
function photo(int $l, int $h, bool $bruit = true)
{
    $im = imagecreatetruecolor($l, $h);
    imagefilledrectangle($im, 0, 0, intdiv($l, 2) - 1, $h - 1, imagecolorallocate($im, 220, 30, 30));
    imagefilledrectangle($im, intdiv($l, 2), 0, $l - 1, $h - 1, imagecolorallocate($im, 30, 30, 220));
    // Du détail, pour que la compression ait du travail comme sur une vraie photo.
    if (!$bruit) {
        return $im;
    }
    mt_srand(42);
    for ($i = 0; $i < 3000; $i++) {
        imageellipse($im, mt_rand(0, $l), mt_rand(0, $h), mt_rand(4, 60), mt_rand(4, 60),
            imagecolorallocate($im, mt_rand(0, 255), mt_rand(0, 255), mt_rand(0, 255)));
    }
    return $im;
}

/** Insère un segment APP1 EXIF portant l'orientation `$o`, en petit-boutiste. */
function avec_orientation(string $jpeg, int $o): string
{
    $ifd = pack('v', 1) . pack('vvVvv', 0x0112, 3, 1, $o, 0) . pack('V', 0);
    $tiff = 'II' . pack('v', 42) . pack('V', 8) . $ifd;
    $charge = "Exif\0\0" . $tiff;
    $segment = "\xFF\xE1" . pack('n', strlen($charge) + 2) . $charge;
    return substr($jpeg, 0, 2) . $segment . substr($jpeg, 2);
}

/** Couleur dominante d'un pixel : 'r', 'b' ou '?'. */
function teinte($im, int $x, int $y): string
{
    $c = imagecolorsforindex($im, imagecolorat($im, $x, $y));
    if ($c['red'] > 150 && $c['blue'] < 100) {
        return 'r';
    }
    if ($c['blue'] > 150 && $c['red'] < 100) {
        return 'b';
    }
    return '?';
}

// ── Dimensions ───────────────────────────────────────────────────────────────
verifier(vignette_dimensions(4000, 3000, 320) === [320, 240], 'paysage : le plus grand côté à 320');
verifier(vignette_dimensions(1000, 2000, 640) === [320, 640], 'portrait : la hauteur à 640');
verifier(vignette_dimensions(200, 100, 320) === [200, 100], 'petite image : jamais agrandie');
verifier(vignette_dimensions(320, 320, 320) === [320, 320], 'déjà à la taille : inchangée');
verifier(vignette_dimensions(5000, 7, 320) === [320, 1], 'bandeau extrême : au moins 1 px');

// ── Noms et colonne ──────────────────────────────────────────────────────────
verifier(vignette_nom(0, 320) === '0-320.webp', 'nom calculé');
verifier(
    vignettes_colonne('products', 'pa_x', [320 => '0-320.webp', 640 => '0-640.webp'])
        === '{"320":"products/pa_x/0-320.webp","640":"products/pa_x/0-640.webp"}',
    'colonne : objet JSON par taille'
);
verifier(vignettes_colonne('products', 'pa_x', null) === null, 'colonne : null sans vignette');
verifier(vignettes_colonne('products', 'pa_x', []) === null, 'colonne : null si vide');

// ── Lecture des URL ──────────────────────────────────────────────────────────
$base = 'https://axemusique.shop/media/catalog/';
$colonne = '{"320":"products/pa_x/0-320.webp","640":"products/pa_x/0-640.webp"}';
$urls = vignettes_urls($base, $colonne);
verifier($urls !== null && $urls['320'] === $base . 'products/pa_x/0-320.webp', 'URL 320 complète');
verifier($urls !== null && $urls['640'] === $base . 'products/pa_x/0-640.webp', 'URL 640 complète');
verifier(json_encode($urls, JSON_UNESCAPED_SLASHES) === '{"320":"' . $base . 'products/pa_x/0-320.webp","640":"' . $base . 'products/pa_x/0-640.webp"}', 'rendue en OBJET JSON, pas en liste');
$versionnees = vignettes_urls($base, $colonne, '?v=3f786850e387');
verifier($versionnees !== null && $versionnees['320'] === $base . 'products/pa_x/0-320.webp?v=3f786850e387', 'version au bout de la 320');
verifier($versionnees !== null && $versionnees['640'] === $base . 'products/pa_x/0-640.webp?v=3f786850e387', 'version au bout de la 640');
verifier(vignettes_urls('', $colonne) === null, 'sans préfixe : null');
verifier(vignettes_urls($base, null) === null, 'colonne NULL : null');
verifier(vignettes_urls($base, '') === null, 'colonne vide : null');
verifier(vignettes_urls($base, '{}') === null, 'objet vide : null');
verifier(vignettes_urls($base, 'pas du json') === null, 'JSON illisible : null');
verifier(vignettes_urls($base, '["products/pa_x/0-320.webp"]') === null, 'liste au lieu d\'objet : null');
verifier(vignettes_urls($base, '{"320":"../../config/config.php"}') === null, 'chemin qui remonte : null');
verifier(vignettes_urls($base, '{"320":42}') === null, 'chemin non texte : null');
verifier(vignettes_urls($base, '{"grand":"products/pa_x/0-320.webp"}') === null, 'taille non numérique : null');

// ── Mémoire ──────────────────────────────────────────────────────────────────
verifier(vignettes_octets('128M') === 134217728, '128M');
verifier(vignettes_octets('1G') === 1073741824, '1G');
verifier(vignettes_octets('-1') === -1, 'illimité');

// ── Fabrication : un JPEG paysage lourd ─────────────────────────────────────
$im = photo(3000, 2000);
imagejpeg($im, $dir . '/0.jpg', 95);
imagedestroy($im);
$noms = vignettes_fabriquer($dir . '/0.jpg', $dir, 0, $erreur);
verifier($noms === [320 => '0-320.webp', 640 => '0-640.webp'], 'JPEG : deux vignettes nommées');
verifier($erreur === null, 'JPEG : aucune erreur');
$i320 = getimagesize($dir . '/0-320.webp');
$i640 = getimagesize($dir . '/0-640.webp');
verifier($i320 !== false && $i320[0] === 320 && $i320[1] === 213 && $i320[2] === IMAGETYPE_WEBP, 'JPEG : 320×213 en WebP');
verifier($i640 !== false && $i640[0] === 640 && $i640[1] === 427, 'JPEG : 640×427');
verifier(glob($dir . '/*.tmp') === [], 'aucun temporaire laissé');
printf("  (poids : original %d Ko, 320 %d Ko, 640 %d Ko)\n",
    intdiv(filesize($dir . '/0.jpg'), 1024),
    intdiv(filesize($dir . '/0-320.webp'), 1024),
    intdiv(filesize($dir . '/0-640.webp'), 1024));

// ── Orientation EXIF : 6 = tourner de 90° dans le sens horaire ──────────────
$im = photo(400, 200, false);
ob_start();
imagejpeg($im, null, 90);
$jpeg = (string) ob_get_clean();
imagedestroy($im);
verifier(vignette_orientation_tiff('') === 1, 'TIFF vide : 1');
file_put_contents($dir . '/sans.jpg', $jpeg);
verifier(vignette_orientation($dir . '/sans.jpg') === 1, 'sans EXIF : 1');
file_put_contents($dir . '/0.jpg', avec_orientation($jpeg, 6));
verifier(vignette_orientation($dir . '/0.jpg') === 6, 'EXIF lu sans l\'extension exif : 6');
$noms = vignettes_fabriquer($dir . '/0.jpg', $dir, 0);
$v = imagecreatefromwebp($dir . '/0-320.webp');
verifier(imagesx($v) === 160 && imagesy($v) === 320, 'orientation 6 : la vignette est DEBOUT');
// Un quart de tour horaire envoie la moitié gauche (rouge) en haut.
verifier(teinte($v, 80, 40) === 'r', 'orientation 6 : le rouge en haut');
verifier(teinte($v, 80, 280) === 'b', 'orientation 6 : le bleu en bas');
imagedestroy($v);
file_put_contents($dir . '/0.jpg', avec_orientation($jpeg, 8));
vignettes_fabriquer($dir . '/0.jpg', $dir, 0);
$v = imagecreatefromwebp($dir . '/0-320.webp');
verifier(imagesx($v) === 160 && imagesy($v) === 320, 'orientation 8 : debout aussi');
verifier(teinte($v, 80, 280) === 'r', 'orientation 8 : le rouge en bas');
imagedestroy($v);
file_put_contents($dir . '/0.jpg', avec_orientation($jpeg, 3));
vignettes_fabriquer($dir . '/0.jpg', $dir, 0);
$v = imagecreatefromwebp($dir . '/0-320.webp');
verifier(imagesx($v) === 320 && imagesy($v) === 160, 'orientation 3 : reste couchée');
verifier(teinte($v, 260, 80) === 'r', 'orientation 3 : le rouge à droite');
imagedestroy($v);

// ── PNG transparent : la transparence survit ────────────────────────────────
$im = imagecreatetruecolor(800, 800);
imagealphablending($im, false);
imagesavealpha($im, true);
imagefill($im, 0, 0, imagecolorallocatealpha($im, 0, 0, 0, 127));
imagefilledellipse($im, 400, 400, 300, 300, imagecolorallocatealpha($im, 30, 200, 30, 0));
imagepng($im, $dir . '/0.png');
imagedestroy($im);
$noms = vignettes_fabriquer($dir . '/0.png', $dir, 0);
verifier($noms !== null, 'PNG : vignettes fabriquées');
$v = imagecreatefromwebp($dir . '/0-320.webp');
$coin = imagecolorsforindex($v, imagecolorat($v, 2, 2));
$centre = imagecolorsforindex($v, imagecolorat($v, 160, 160));
verifier($coin['alpha'] >= 120, 'PNG : le coin reste transparent');
verifier($centre['alpha'] === 0 && $centre['green'] > 150, 'PNG : le centre reste opaque et vert');
imagedestroy($v);

// ── Petite image : jamais agrandie ──────────────────────────────────────────
$im = photo(150, 100);
imagewebp($im, $dir . '/0.webp', 90);
imagedestroy($im);
vignettes_fabriquer($dir . '/0.webp', $dir, 0);
$i = getimagesize($dir . '/0-640.webp');
verifier($i !== false && $i[0] === 150 && $i[1] === 100, 'petite image : 640 garde 150×100');

// ── Échecs : null, et jamais d'exception ────────────────────────────────────
file_put_contents($dir . '/0.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
verifier(vignettes_fabriquer($dir . '/0.svg', $dir, 0, $erreur) === null && $erreur === 'illisible', 'SVG : pas de vignette');
file_put_contents($dir . '/casse.jpg', "\xFF\xD8\xFF\xE0" . str_repeat('x', 200));
verifier(vignettes_fabriquer($dir . '/casse.jpg', $dir, 0, $erreur) === null, 'JPEG tronqué : null');
verifier(vignettes_fabriquer($dir . '/absent.jpg', $dir, 0, $erreur) === null && $erreur === 'illisible', 'fichier absent : null');
$im = photo(400, 300);
imagejpeg($im, $dir . '/ok.jpg', 80);
imagedestroy($im);
verifier(vignettes_fabriquer($dir . '/ok.jpg', $dir . '/inexistant', 0, $erreur) === null && $erreur === 'ecriture', 'dossier absent : null, erreur d\'écriture');
verifier(vignette_orientation($dir . '/absent.jpg') === 1, 'orientation d\'un fichier absent : 1');

// ── Ménage du dossier temporaire ────────────────────────────────────────────
foreach ((array) glob($dir . '/*') as $f) {
    @unlink((string) $f);
}
@rmdir($dir);

if ($echecs > 0) {
    fwrite(STDERR, "$echecs échec(s) sur $total vérifications\n");
    exit(1);
}
echo "$total vérifications passées\n";
