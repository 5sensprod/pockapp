<?php
/**
 * Tests de `lib/web-stats.php`, en ligne de commande :
 *
 *     php server/tests/web-stats-test.php
 *
 * ⚠️ NE PAS DÉPOSER sur le mutualisé.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../lib/web-stats.php';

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

$site = ['axemusique.shop'];

// ── Le corps du hit ─────────────────────────────────────────────────────────
verifier(web_stats_lire_hit('{"chemin":"/shop","referrer":"https://www.google.com/"}') === ['chemin' => '/shop', 'referrer' => 'https://www.google.com/'], 'un hit complet');
verifier(web_stats_lire_hit('{"chemin":"/shop"}') === ['chemin' => '/shop', 'referrer' => ''], 'sans referrer : vide');
verifier(web_stats_lire_hit('{"chemin":"/shop","referrer":null}')['referrer'] === '', 'referrer null : vide');
verifier(web_stats_lire_hit('{"chemin":"/","x":1}') !== null, 'une clé inconnue est ignorée');
verifier(web_stats_lire_hit('') === null, 'corps vide refusé');
verifier(web_stats_lire_hit('pas du json') === null, 'JSON invalide refusé');
verifier(web_stats_lire_hit('"/shop"') === null, 'une chaîne seule est refusée');
verifier(web_stats_lire_hit('{"referrer":""}') === null, 'sans chemin refusé');
verifier(web_stats_lire_hit('{"chemin":"shop"}') === null, 'un chemin sans / initial est refusé');
verifier(web_stats_lire_hit('{"chemin":"//evil.example/x"}') === null, 'un chemin // est refusé');
verifier(web_stats_lire_hit('{"chemin":["/"]}') === null, 'un chemin en tableau est refusé');
verifier(web_stats_lire_hit('{"chemin":"/' . str_repeat('a', 600) . '"}') === null, 'un chemin démesuré est refusé');
verifier(web_stats_lire_hit('{"chemin":"/","referrer":42}') === null, 'un referrer non textuel est refusé');
verifier(web_stats_lire_hit(str_repeat(' ', 5000) . '{"chemin":"/"}') === null, 'un corps trop gros est refusé');

// ── La page ─────────────────────────────────────────────────────────────────
verifier(web_stats_page('/') === ['kind' => 'accueil', 'slug' => ''], 'accueil');
verifier(web_stats_page('/?utm_source=fb') === ['kind' => 'accueil', 'slug' => ''], 'la requête est ignorée');
verifier(web_stats_page('/shop/') === ['kind' => 'boutique', 'slug' => ''], 'boutique, barre finale');
verifier(web_stats_page('/mentions-legales') === ['kind' => 'mentions', 'slug' => ''], 'mentions');
verifier(web_stats_page('/categorie-produit/guitares/folk?page=3') === ['kind' => 'rayon', 'slug' => 'folk'], 'un rayon : dernier segment, page ignorée');
verifier(web_stats_page('/produit/guitare-folk-som-50') === ['kind' => 'produit', 'slug' => 'guitare-folk-som-50'], 'un produit');
verifier(web_stats_page('/produit/caf%C3%A9') === ['kind' => 'produit', 'slug' => 'café'], 'slug décodé');
verifier(web_stats_page('/categorie-produit/') === ['kind' => 'autre', 'slug' => ''], 'rayon sans slug : autre');
verifier(web_stats_page('/produit/a/b') === ['kind' => 'autre', 'slug' => ''], 'route inconnue : autre');
verifier(web_stats_page('/wp-admin/') === ['kind' => 'autre', 'slug' => ''], 'ancienne page : autre');
verifier(web_stats_page('/produit/' . str_repeat('é', 200)) === ['kind' => 'autre', 'slug' => ''], 'slug au-delà de 191 caractères : autre');
verifier(web_stats_page('/produit/%FF%FE') === ['kind' => 'autre', 'slug' => ''], 'slug non UTF-8 : autre');
verifier(web_stats_chemin('produit', 'café') === '/produit/caf%C3%A9', 'chemin public d\'un produit');
verifier(web_stats_chemin('accueil', '') === '/' && web_stats_chemin('autre', '') === null, 'chemins fixes');
verifier(web_stats_libelle_page('mentions') === 'Mentions légales', 'libellé de page');

// ── La source ───────────────────────────────────────────────────────────────
verifier(web_stats_source('', $site) === 'direct', 'sans referrer : direct');
verifier(web_stats_source('https://axemusique.shop/shop', $site) === 'interne', 'le site : interne');
verifier(web_stats_source('https://WWW.Axemusique.shop./', $site) === 'interne', 'www, casse et point final : interne');
verifier(web_stats_source('https://axemusique.shop.evil.com/', $site) === 'axemusique.shop.evil.com', 'un faux sous-domaine n\'est pas interne');
verifier(web_stats_source('https://notaxemusique.shop/', $site) === 'notaxemusique.shop', 'un hôte qui finit pareil n\'est pas interne');
verifier(web_stats_source('https://www.google.com/', $site) === 'google', 'google.com');
verifier(web_stats_source('https://www.google.fr/search?q=guitare', $site) === 'google', 'google.fr, recherche non gardée');
verifier(web_stats_source('https://www.google.co.uk/', $site) === 'google', 'google.co.uk');
verifier(web_stats_source('https://google.com.evil.net/', $site) === 'google.com.evil.net', 'un faux google est un domaine');
verifier(web_stats_source('https://www.bing.com/search?q=x', $site) === 'bing', 'bing');
verifier(web_stats_source('https://l.facebook.com/l.php?u=x', $site) === 'facebook', 'facebook, lien sortant');
verifier(web_stats_source('https://m.facebook.com/', $site) === 'facebook', 'facebook mobile');
verifier(web_stats_source('https://l.instagram.com/', $site) === 'facebook', 'instagram compte avec facebook');
verifier(web_stats_source('android-app://com.google.android.googlequicksearchbox/', $site) === 'google', 'application Google');
verifier(web_stats_source('android-app://com.facebook.katana/', $site) === 'facebook', 'application Facebook');
verifier(web_stats_source('android-app://com.example.mail/', $site) === 'application', 'autre application');
verifier(web_stats_source('https://www.leboncoin.fr/annonce/123?id=9', $site) === 'leboncoin.fr', 'un autre site : domaine seul, sans www ni chemin');
verifier(web_stats_source('http://forum.audiofanzine.com/x', $site) === 'forum.audiofanzine.com', 'un sous-domaine est gardé');
verifier(web_stats_source('https://192.168.1.10/', $site) === 'autre', 'une adresse IP n\'est pas gardée');
verifier(web_stats_source('https://localhost:5174/', $site) === 'autre', 'un hôte sans point : autre');
verifier(web_stats_source('pas une adresse', $site) === 'autre', 'illisible : autre');
verifier(web_stats_source('javascript:alert(1)', $site) === 'autre', 'schéma exotique : autre');
verifier(web_stats_source('https://' . str_repeat('a', 70) . '.com/', $site) === 'autre', 'domaine démesuré : autre');
verifier(!web_stats_est_entree('interne') && web_stats_est_entree('direct') && web_stats_est_entree('google'), 'entrée = tout sauf interne');
verifier(web_stats_libelle_source('facebook') === 'Facebook / Instagram' && web_stats_libelle_source('leboncoin.fr') === 'leboncoin.fr', 'libellés de source');

// ── Robots et appareils ─────────────────────────────────────────────────────
$iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1';
$android = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
$tabAndroid = 'Mozilla/5.0 (Linux; Android 13; SM-X200) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
$ipad = 'Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
$windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
$googlebot = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/120.0 Safari/537.36';
$bingbot = 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)';

verifier(web_stats_appareil($iphone) === 'mobile', 'iPhone : mobile');
verifier(web_stats_appareil($android) === 'mobile', 'Android Mobile : mobile');
verifier(web_stats_appareil($tabAndroid) === 'tablette', 'Android sans Mobile : tablette');
verifier(web_stats_appareil($ipad) === 'tablette', 'iPad : tablette');
verifier(web_stats_appareil($windows) === 'ordinateur', 'Windows : ordinateur');
verifier(web_stats_appareil('') === 'ordinateur', 'inconnu : ordinateur');

verifier(!web_stats_est_robot($iphone) && !web_stats_est_robot($windows) && !web_stats_est_robot($tabAndroid), 'les navigateurs ne sont pas des robots');
verifier(web_stats_est_robot($googlebot), 'Googlebot');
verifier(web_stats_est_robot($bingbot), 'bingbot');
verifier(web_stats_est_robot('facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'), 'Facebook');
verifier(web_stats_est_robot('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/120.0 Safari/537.36'), 'Chrome sans tête');
verifier(web_stats_est_robot('Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36 Chrome-Lighthouse'), 'Lighthouse');
verifier(web_stats_est_robot('curl/8.4.0'), 'curl');
verifier(web_stats_est_robot('Go-http-client/1.1'), 'client Go');
verifier(web_stats_est_robot(''), 'sans User-Agent : robot');

// ── L'origine ───────────────────────────────────────────────────────────────
verifier(web_stats_origine_admise('https://axemusique.shop', $site), 'origine du site');
verifier(web_stats_origine_admise('https://www.axemusique.shop', $site), 'origine www');
verifier(!web_stats_origine_admise('http://axemusique.shop', $site), 'http refusé');
verifier(!web_stats_origine_admise('https://evil.example', $site), 'autre origine refusée');
verifier(!web_stats_origine_admise('', $site), 'sans origine refusé');
verifier(!web_stats_origine_admise('null', $site), 'origine « null » refusée');

// ── La période ──────────────────────────────────────────────────────────────
verifier(web_stats_periode(null, null, '2026-12-16') === ['from' => '2026-11-17', 'to' => '2026-12-16'], 'par défaut : 30 jours, aujourd\'hui compris');
verifier(web_stats_periode('2026-12-01', '2026-12-16', '2026-12-16') === ['from' => '2026-12-01', 'to' => '2026-12-16'], 'période explicite');
verifier(web_stats_periode('2026-12-16', '2026-12-16', '2026-12-16') === ['from' => '2026-12-16', 'to' => '2026-12-16'], 'un seul jour');
verifier(is_string(web_stats_periode('2026-12-17', '2026-12-16', '2026-12-16')), 'from après to refusé');
verifier(is_string(web_stats_periode('2026-02-30', null, '2026-12-16')), 'jour inexistant refusé');
verifier(is_string(web_stats_periode('16/12/2026', null, '2026-12-16')), 'format refusé');
verifier(is_string(web_stats_periode('2024-01-01', '2026-12-16', '2026-12-16')), 'période trop longue refusée');
verifier(!is_string(web_stats_periode('2025-12-16', '2026-12-16', '2026-12-16')), '366 jours acceptés');
verifier(web_stats_jours('2026-12-30', '2027-01-02') === ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'], 'les jours, à cheval sur l\'année');

// ── Les parts ───────────────────────────────────────────────────────────────
$parts = web_stats_parts(['mobile' => 2, 'ordinateur' => 1]);
verifier(array_column($parts, 'device') === ['mobile', 'tablette', 'ordinateur'], 'les trois appareils, dans l\'ordre');
verifier($parts[0]['share'] === 66.7 && $parts[1]['share'] === 0.0 && $parts[2]['share'] === 33.3, 'parts à une décimale');
verifier(web_stats_parts([])[0]['share'] === 0.0, 'aucune vue : parts nulles');

echo "$total cas, $echecs échec(s)\n";
exit($echecs === 0 ? 0 : 1);
