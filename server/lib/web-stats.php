<?php
/**
 * Le compteur de visites du site — les RÈGLES, sans base ni HTTP.
 *
 * Lot W1, 16 décembre 2026. Inclus par `api/hit.php` (ce qu'un hit compte) et
 * par `api/web-stats.php` (période, libellés, parts). Tout est PUR et se teste
 * en ligne de commande (`tests/web-stats-test.php`).
 *
 * ─── CE QUI N'EST JAMAIS ÉCRIT ─────────────────────────────────────────────
 * Ni IP, ni cookie, ni User-Agent, ni referrer complet, ni identifiant. Le
 * User-Agent n'est lu que pour en tirer UN mot (robot ? mobile ? tablette ?) ;
 * le referrer, pour en tirer UNE source (google, direct, un domaine seul). Ce
 * qui sort de ces fonctions est tout ce que la base reçoit, et c'est ce qui
 * permet l'exemption CNIL : pas de bannière.
 *
 * ─── LES ROUTES SONT CELLES DU SITE ────────────────────────────────────────
 * `web_stats_page` ne réécrit pas la règle des routes : elle appelle
 * `seo_route` (`lib/seo.php`), qui suit `App.jsx`. Une seule copie.
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

require_once __DIR__ . '/seo.php';

/** Longueur maximale d'un chemin reçu. Au-delà, le hit est refusé. */
const WEB_STATS_CHEMIN_MAX = 512;

/** Longueur maximale d'un referrer reçu (lu, jamais écrit). */
const WEB_STATS_REFERRER_MAX = 2048;

/** Taille maximale du corps d'un hit, en octets. */
const WEB_STATS_CORPS_MAX = 4096;

/** Période maximale lisible d'un coup par `api/web-stats.php`, en jours. */
const WEB_STATS_PERIODE_MAX = 366;

/** Les sortes de page, dans l'ordre où l'écran les présente. */
const WEB_STATS_PAGES = ['accueil', 'boutique', 'mentions', 'rayon', 'produit', 'autre'];

/** Les appareils, dans l'ordre où l'écran les présente. */
const WEB_STATS_APPAREILS = ['mobile', 'tablette', 'ordinateur'];

// ---------------------------------------------------------------------------
// Le hit reçu
// ---------------------------------------------------------------------------

/**
 * Le corps d'un hit : `{"chemin": "/produit/x", "referrer": "https://…"}`.
 *
 * `chemin` est obligatoire et commence par `/` ; `referrer` est facultatif
 * (absent = vide = accès direct). Toute autre clé est ignorée. `null` si le
 * corps est inutilisable : le hit est refusé, rien n'est compté.
 *
 * @return array{chemin: string, referrer: string}|null
 */
function web_stats_lire_hit(string $corps): ?array
{
    if ($corps === '' || strlen($corps) > WEB_STATS_CORPS_MAX) {
        return null;
    }

    $donnees = json_decode($corps, true);
    if (!is_array($donnees)) {
        return null;
    }

    $chemin = $donnees['chemin'] ?? null;
    if (!is_string($chemin) || $chemin === '' || $chemin[0] !== '/' || strlen($chemin) > WEB_STATS_CHEMIN_MAX) {
        return null;
    }
    // `//hote/…` serait lu par parse_url comme une adresse, pas un chemin.
    if (strncmp($chemin, '//', 2) === 0) {
        return null;
    }

    $referrer = $donnees['referrer'] ?? '';
    if ($referrer === null) {
        $referrer = '';
    }
    if (!is_string($referrer) || strlen($referrer) > WEB_STATS_REFERRER_MAX) {
        return null;
    }

    return ['chemin' => $chemin, 'referrer' => $referrer];
}

// ---------------------------------------------------------------------------
// La page
// ---------------------------------------------------------------------------

/**
 * Ce que compte un chemin : sa sorte et, pour un rayon ou un produit, son slug.
 *
 * Seules les routes du site comptent pour ce qu'elles sont ; tout le reste —
 * ancienne page WordPress, URL tapée au hasard — compte en `autre`, sans slug.
 * La requête (`?page=3`, `?utm_…`) est ignorée : la page 3 d'un rayon est le
 * rayon. `hit.php` vérifie ensuite que le slug existe dans le catalogue.
 *
 * @return array{kind: string, slug: string}
 */
function web_stats_page(string $chemin): array
{
    $route = seo_route($chemin);

    switch ($route['type']) {
        case 'accueil':
        case 'boutique':
        case 'mentions':
            return ['kind' => $route['type'], 'slug' => ''];
        case 'rayon':
        case 'produit':
            // Une clé primaire MySQL en utf8mb4 tient 191 caractères.
            if ($route['slug'] === '' || mb_strlen($route['slug'], 'UTF-8') > 191 || !mb_check_encoding($route['slug'], 'UTF-8')) {
                return ['kind' => 'autre', 'slug' => ''];
            }
            return ['kind' => $route['type'], 'slug' => $route['slug']];
        default:
            return ['kind' => 'autre', 'slug' => ''];
    }
}

/** Le libellé d'une page sans nom propre (tout sauf rayon et produit). */
function web_stats_libelle_page(string $kind): string
{
    $libelles = [
        'accueil'  => 'Accueil',
        'boutique' => 'Boutique',
        'mentions' => 'Mentions légales',
        'rayon'    => 'Rayon',
        'produit'  => 'Produit',
        'autre'    => 'Autres pages',
    ];
    return $libelles[$kind] ?? $kind;
}

/** Le chemin public d'une page comptée, `null` pour `autre`. */
function web_stats_chemin(string $kind, string $slug): ?string
{
    switch ($kind) {
        case 'accueil':
            return '/';
        case 'boutique':
            return '/shop';
        case 'mentions':
            return '/mentions-legales';
        case 'rayon':
            return '/categorie-produit/' . rawurlencode($slug);
        case 'produit':
            return '/produit/' . rawurlencode($slug);
        default:
            return null;
    }
}

// ---------------------------------------------------------------------------
// La source
// ---------------------------------------------------------------------------

/** Un hôte en minuscules, sans point final ; vide s'il n'en a pas. */
function web_stats_hote(string $hote): string
{
    return rtrim(strtolower(trim($hote)), '.');
}

/**
 * Vrai si l'hôte est l'un de ceux du site, `www.` compris.
 *
 * @param list<string> $hotesDuSite
 */
function web_stats_hote_du_site(string $hote, array $hotesDuSite): bool
{
    $hote = web_stats_hote($hote);
    if ($hote === '') {
        return false;
    }
    foreach ($hotesDuSite as $site) {
        $site = web_stats_hote($site);
        if ($site !== '' && ($hote === $site || $hote === 'www.' . $site)) {
            return true;
        }
    }
    return false;
}

/**
 * La source d'une page vue, depuis le referrer.
 *
 * - vide → `direct` (favori, adresse tapée, lien d'un e-mail ou d'un PDF) ;
 * - le site lui-même → `interne` : navigation, PAS une entrée ;
 * - Google, Bing, Facebook/Instagram → leur nom ;
 * - une application Android (`android-app://`) → son éditeur, sinon
 *   `application` ;
 * - un autre site → son DOMAINE SEUL, sans `www.`, jamais le chemin ni la
 *   requête (qui peuvent porter une recherche, un identifiant) ;
 * - illisible → `autre`.
 *
 * @param list<string> $hotesDuSite
 */
function web_stats_source(string $referrer, array $hotesDuSite): string
{
    $referrer = trim($referrer);
    if ($referrer === '') {
        return 'direct';
    }

    $parties = parse_url($referrer);
    if (!is_array($parties) || !isset($parties['scheme'], $parties['host'])) {
        return 'autre';
    }
    $schema = strtolower((string) $parties['scheme']);
    $hote = web_stats_hote((string) $parties['host']);

    if ($schema === 'android-app') {
        if (preg_match('/^com\.google\./', $hote) === 1) {
            return 'google';
        }
        if (preg_match('/^com\.(facebook|instagram)\./', $hote) === 1) {
            return 'facebook';
        }
        return 'application';
    }

    if (($schema !== 'http' && $schema !== 'https') || $hote === '') {
        return 'autre';
    }

    if (web_stats_hote_du_site($hote, $hotesDuSite)) {
        return 'interne';
    }
    if (preg_match('/(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$/', $hote) === 1) {
        return 'google';
    }
    if (preg_match('/(^|\.)bing\.com$/', $hote) === 1) {
        return 'bing';
    }
    if (preg_match('/(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com)$/', $hote) === 1) {
        return 'facebook';
    }

    if (strncmp($hote, 'www.', 4) === 0) {
        $hote = substr($hote, 4);
    }
    // Un domaine lisible, avec au moins un point, pas une adresse IP.
    if (
        strlen($hote) > 64
        || preg_match('/^[a-z0-9-]+(\.[a-z0-9-]+)+$/', $hote) !== 1
        || preg_match('/^[0-9.]+$/', $hote) === 1
    ) {
        return 'autre';
    }
    return $hote;
}

/** Vrai si la source fait de la vue une ENTRÉE sur le site. */
function web_stats_est_entree(string $source): bool
{
    return $source !== 'interne';
}

/** Le libellé d'une source. Un domaine est son propre libellé. */
function web_stats_libelle_source(string $source): string
{
    $libelles = [
        'google'      => 'Google',
        'bing'        => 'Bing',
        'facebook'    => 'Facebook / Instagram',
        'direct'      => 'Accès direct',
        'interne'     => 'Navigation sur le site',
        'application' => 'Application mobile',
        'autre'       => 'Autre',
    ];
    return $libelles[$source] ?? $source;
}

// ---------------------------------------------------------------------------
// Le navigateur
// ---------------------------------------------------------------------------

/**
 * Vrai si le User-Agent est celui d'un robot, ou absent. Un robot ne compte
 * pas : Googlebot exécute le JavaScript et enverrait sinon des hits.
 */
function web_stats_est_robot(string $userAgent): bool
{
    $userAgent = trim($userAgent);
    if (strlen($userAgent) < 10) {
        return true;
    }
    return preg_match(
        '/bot\b|bot\/|crawl|spider|slurp|archiver|facebookexternalhit|facebookcatalog|meta-externalagent'
        . '|headless|lighthouse|pagespeed|google-inspectiontool|google-read-aloud|mediapartners|adsbot'
        . '|feedfetcher|python|curl\/|wget|go-http-client|java\/|okhttp|httpclient|libwww|scrapy'
        . '|phantomjs|selenium|puppeteer|playwright|preview|monitor|uptime|pingdom|validator/i',
        $userAgent
    ) === 1;
}

/**
 * L'appareil, depuis le User-Agent : `mobile`, `tablette` ou `ordinateur`.
 *
 * ⚠️ Un iPad récent (iPadOS 13+) se présente comme un Mac : il compte en
 * `ordinateur`. Limite connue, rien côté serveur ne la lève.
 */
function web_stats_appareil(string $userAgent): string
{
    if (preg_match('/iPad|Tablet|PlayBook|Kindle|Silk\//i', $userAgent) === 1) {
        return 'tablette';
    }
    if (preg_match('/Android/i', $userAgent) === 1 && preg_match('/Mobile/i', $userAgent) !== 1) {
        return 'tablette';
    }
    if (preg_match('/Mobi|iPhone|iPod|Android|Windows Phone|BlackBerry|Opera Mini/i', $userAgent) === 1) {
        return 'mobile';
    }
    return 'ordinateur';
}

// ---------------------------------------------------------------------------
// L'origine d'un hit
// ---------------------------------------------------------------------------

/**
 * Vrai si l'en-tête `Origin` désigne le site. `sendBeacon` en pose toujours
 * un sur un POST : un hit sans `Origin`, ou venu d'une autre origine, ne
 * vient pas du site et n'est pas compté. Ce n'est pas une sécurité — `curl`
 * pose ce qu'il veut —, c'est ce qui empêche une autre page de compter chez
 * nous depuis le navigateur de ses visiteurs.
 *
 * @param list<string> $hotesDuSite
 */
function web_stats_origine_admise(string $origine, array $hotesDuSite): bool
{
    $parties = parse_url(trim($origine));
    if (!is_array($parties) || ($parties['scheme'] ?? '') !== 'https' || !isset($parties['host'])) {
        return false;
    }
    if (isset($parties['path']) && $parties['path'] !== '' && $parties['path'] !== '/') {
        return false;
    }
    return web_stats_hote_du_site((string) $parties['host'], $hotesDuSite);
}

// ---------------------------------------------------------------------------
// La lecture
// ---------------------------------------------------------------------------

/** Vrai pour un jour « AAAA-MM-JJ » qui existe au calendrier. */
function web_stats_jour_valide(string $jour): bool
{
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $jour, $m) !== 1) {
        return false;
    }
    return checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
}

/**
 * La période demandée. Sans bornes : les 30 derniers jours, aujourd'hui
 * compris. Rend `['from' => …, 'to' => …]`, ou un MESSAGE d'erreur (chaîne).
 *
 * @return array{from: string, to: string}|string
 */
function web_stats_periode(?string $from, ?string $to, string $aujourdhui)
{
    $to = ($to === null || $to === '') ? $aujourdhui : $to;
    if (!web_stats_jour_valide($to)) {
        return '`to` doit être un jour AAAA-MM-JJ.';
    }
    if ($from === null || $from === '') {
        $from = (new DateTimeImmutable($to))->modify('-29 days')->format('Y-m-d');
    }
    if (!web_stats_jour_valide($from)) {
        return '`from` doit être un jour AAAA-MM-JJ.';
    }
    if ($from > $to) {
        return '`from` est après `to`.';
    }
    $jours = (int) (new DateTimeImmutable($from))->diff(new DateTimeImmutable($to))->days + 1;
    if ($jours > WEB_STATS_PERIODE_MAX) {
        return sprintf('Période trop longue : %d jours au plus.', WEB_STATS_PERIODE_MAX);
    }
    return ['from' => $from, 'to' => $to];
}

/**
 * Tous les jours de la période, bornes incluses.
 *
 * @return list<string>
 */
function web_stats_jours(string $from, string $to): array
{
    $jours = [];
    $jour = new DateTimeImmutable($from);
    $fin = new DateTimeImmutable($to);
    while ($jour <= $fin) {
        $jours[] = $jour->format('Y-m-d');
        $jour = $jour->modify('+1 day');
    }
    return $jours;
}

/**
 * La part de chaque appareil, en pourcentage à une décimale. Les trois
 * appareils sont toujours rendus, dans l'ordre de `WEB_STATS_APPAREILS`.
 *
 * @param array<string,int> $vuesParAppareil
 * @return list<array{device: string, views: int, share: float}>
 */
function web_stats_parts(array $vuesParAppareil): array
{
    $total = 0;
    foreach (WEB_STATS_APPAREILS as $appareil) {
        $total += (int) ($vuesParAppareil[$appareil] ?? 0);
    }
    $parts = [];
    foreach (WEB_STATS_APPAREILS as $appareil) {
        $vues = (int) ($vuesParAppareil[$appareil] ?? 0);
        $parts[] = [
            'device' => $appareil,
            'views'  => $vues,
            'share'  => $total > 0 ? round($vues * 100 / $total, 1) : 0.0,
        ];
    }
    return $parts;
}
