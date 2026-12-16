<?php
/**
 * Compteur de visites du site — réception d'une page vue (lot W1,
 * 16 décembre 2026).
 *
 * Appelé par le site à chaque page affichée, par `navigator.sendBeacon`
 * (lot W2) :
 *
 *     POST /server/api/hit.php
 *     {"chemin": "/produit/guitare-folk", "referrer": "https://www.google.com/"}
 *
 * `referrer` : à la PREMIÈRE page, `document.referrer` ; à un changement de
 * route de la SPA, l'adresse de la page précédente du site — sans quoi chaque
 * navigation compterait comme une entrée « directe ».
 *
 * ─── PUBLIC, SANS CLÉ, ET N'ÉCRIT QUE DES COMPTEURS ────────────────────────
 * Son appelant est le bundle public : une clé y serait lisible de tous (la
 * faille 3.1, qu'on ne reproduit pas). La protection est la PORTÉE : ce script
 * n'écrit que trois compteurs par jour (`ax_web_pages`, `ax_web_sources`,
 * `ax_web_devices`, voir `sql/web-stats.sql`) et ne lit rien qu'il rende.
 *
 * Aucune IP, aucun cookie, aucun User-Agent ni referrer complet, aucun
 * identifiant n'est écrit — ni en base, ni dans un journal : ce script n'en a
 * pas. C'est ce qui dispense le site de bannière (exemption CNIL).
 *
 * Pas de CORS : le site et ce script partagent l'origine. Un hit dont
 * l'`Origin` n'est pas le site n'est pas compté (`web_stats_origine_admise`).
 *
 * Réponses : `204` et un en-tête `X-Hit` (`compte`, `robot`, `prechargement`)
 * — sendBeacon ne lit rien, l'en-tête sert à vérifier à la main ; `400`, `403`,
 * `405`, `413` pour un hit refusé ; `503` si la base manque. Aucun corps.
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

require_once __DIR__ . '/../lib/promo.php';
require_once __DIR__ . '/../lib/web-stats.php';

function hit_fin(int $status, string $etat = ''): void
{
    http_response_code($status);
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    if ($etat !== '') {
        header('X-Hit: ' . $etat);
    }
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    hit_fin(405);
}

// ── Configuration (seulement `db`, `table_prefix`, `site_hosts`) ────────────
$configFile = __DIR__ . '/../config/config.php';
if (!is_file($configFile)) {
    hit_fin(503, 'config');
}
/** @var array<string,mixed> $config */
$config = require $configFile;
$config = array_merge(
    ['db' => [], 'table_prefix' => 'ax_', 'site_hosts' => ['axemusique.shop']],
    is_array($config) ? $config : []
);
$hotesDuSite = array_values(array_filter(
    is_array($config['site_hosts']) ? $config['site_hosts'] : [],
    'is_string'
));

// ── D'où vient le hit ───────────────────────────────────────────────────────
if (!web_stats_origine_admise((string) ($_SERVER['HTTP_ORIGIN'] ?? ''), $hotesDuSite)) {
    hit_fin(403);
}

$userAgent = (string) ($_SERVER['HTTP_USER_AGENT'] ?? '');
if (web_stats_est_robot($userAgent)) {
    hit_fin(204, 'robot');
}
$purpose = strtolower((string) ($_SERVER['HTTP_SEC_PURPOSE'] ?? $_SERVER['HTTP_PURPOSE'] ?? ''));
if (strpos($purpose, 'prefetch') !== false || strpos($purpose, 'prerender') !== false) {
    hit_fin(204, 'prechargement');
}

// ── Le corps, borné AVANT d'être lu en entier ───────────────────────────────
if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > WEB_STATS_CORPS_MAX) {
    hit_fin(413);
}
$flux = fopen('php://input', 'rb');
$corps = $flux === false ? '' : (string) stream_get_contents($flux, WEB_STATS_CORPS_MAX + 1);
if ($flux !== false) {
    fclose($flux);
}
if (strlen($corps) > WEB_STATS_CORPS_MAX) {
    hit_fin(413);
}

$hit = web_stats_lire_hit($corps);
if ($hit === null) {
    hit_fin(400);
}

$page = web_stats_page($hit['chemin']);
$source = web_stats_source($hit['referrer'], $hotesDuSite);
$entree = web_stats_est_entree($source) ? 1 : 0;
$appareil = web_stats_appareil($userAgent);
$jour = promo_jour_paris();

// ── La base ─────────────────────────────────────────────────────────────────
$db = is_array($config['db']) ? $config['db'] : [];
foreach (['host', 'name', 'user', 'pass'] as $needed) {
    if (!isset($db[$needed]) || !is_string($db[$needed])) {
        hit_fin(503, 'config');
    }
}
$prefix = (string) $config['table_prefix'];
if (preg_match('/^[A-Za-z0-9_]*$/', $prefix) !== 1) {
    hit_fin(503, 'config');
}

try {
    $pdo = new PDO(
        sprintf('mysql:host=%s;dbname=%s;charset=utf8mb4', $db['host'], $db['name']),
        $db['user'],
        $db['pass'],
        [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]
    );

    // Un slug n'est écrit que s'il désigne une ligne du catalogue : un
    // endpoint public n'écrit pas un texte choisi par l'appelant. Un produit
    // doit être publié — c'est la règle de la page, qui rend 404 sinon.
    if ($page['kind'] === 'produit') {
        $st = $pdo->prepare(sprintf("SELECT 1 FROM `%sproducts` WHERE slug = ? AND status = 'published' LIMIT 1", $prefix));
        $st->execute([$page['slug']]);
        if ($st->fetchColumn() === false) {
            $page = ['kind' => 'autre', 'slug' => ''];
        }
    } elseif ($page['kind'] === 'rayon') {
        $st = $pdo->prepare(sprintf('SELECT 1 FROM `%scategories` WHERE slug = ? LIMIT 1', $prefix));
        $st->execute([$page['slug']]);
        if ($st->fetchColumn() === false) {
            $page = ['kind' => 'autre', 'slug' => ''];
        }
    }

    $pdo->beginTransaction();

    $pdo->prepare(sprintf(
        'INSERT INTO `%sweb_pages` (`day`, `kind`, `slug`, `views`, `entries`) VALUES (?, ?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE `views` = `views` + 1, `entries` = `entries` + VALUES(`entries`)',
        $prefix
    ))->execute([$jour, $page['kind'], $page['slug'], $entree]);

    $pdo->prepare(sprintf(
        'INSERT INTO `%sweb_sources` (`day`, `source`, `views`, `entries`) VALUES (?, ?, 1, ?)
         ON DUPLICATE KEY UPDATE `views` = `views` + 1, `entries` = `entries` + VALUES(`entries`)',
        $prefix
    ))->execute([$jour, $source, $entree]);

    $pdo->prepare(sprintf(
        'INSERT INTO `%sweb_devices` (`day`, `device`, `views`) VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE `views` = `views` + 1',
        $prefix
    ))->execute([$jour, $appareil]);

    $pdo->commit();
} catch (Throwable $e) {
    if (isset($pdo) && $pdo instanceof PDO && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    // Le SEUL code SQLSTATE (5 caractères : 42S02 table absente, 42000
    // syntaxe ou droit refusé, HY000 général…), jamais le message, qui porte
    // hôte, utilisateur ou noms de tables. Sans lui, un 503 ne se diagnostique
    // pas depuis l'extérieur : constaté le 16 décembre 2026.
    $etat = $e instanceof PDOException ? (string) $e->getCode() : 'php';
    hit_fin(503, 'base-' . (preg_match('/^[A-Za-z0-9]{1,5}$/', $etat) === 1 ? $etat : 'inconnu'));
}

hit_fin(204, 'compte');
