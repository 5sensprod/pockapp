<?php
/**
 * Rattrapage des VIGNETTES des images déjà en ligne (16 décembre 2026).
 *
 * `images-sync.php` fabrique les vignettes à la réception depuis cette date.
 * Les 2412 produits et les catégories envoyés AVANT n'en ont pas : leurs
 * originaux sont sur le disque, et ce script les réduit sur place, par lots,
 * sans que PocketApp ait rien à renvoyer. Mécanisme : `lib/vignettes.php` et
 * §10 de `16-conception-images.md`.
 *
 *   GET            → l'état : ce que le serveur sait faire (GD, WebP), ses
 *                    plafonds, et combien d'entités ont ou attendent leurs
 *                    vignettes. C'est AUSSI la sonde à lancer en premier.
 *   POST kind=…    → un lot : `kind` (products | categories), `after` (le
 *                    curseur rendu par l'appel précédent, vide au début),
 *                    `limit` (10 par défaut, 50 au plus), `force=1` pour
 *                    refaire celles qui existent déjà. Rend `next` et `done`.
 *
 * Même clé que le miroir (`catalog_api_key`) : même base, même portée
 * d'écriture. Le script n'écrit QUE `thumb_paths` et des fichiers
 * `<rang>-<taille>.webp` dans le dossier de l'entité.
 *
 * ─── Deux gardes ──────────────────────────────────────────────────────────
 * 1. **Le chemin lu en base n'est pas cru** : le rang 0 doit être exactement
 *    `<kind>/<legacy_id>/0.<ext>`, extension dans la liste fermée du miroir.
 *    Rien d'autre n'est ouvert.
 * 2. **L'UPDATE exige que `image_paths` n'ait pas bougé** pendant le calcul :
 *    si PocketApp a renvoyé l'entité entre-temps, `images-sync.php` a déjà
 *    écrit les bonnes vignettes, et ce lot ne les écrase pas d'une colonne
 *    périmée.
 *
 * Aucun secret ici : identifiants de base et clé API vivent dans
 * ../config/config.php, non versionné.
 *
 * PHP 7.4+.
 */

declare(strict_types=1);

require_once __DIR__ . '/../lib/vignettes.php';

/** @param array<string,mixed> $payload */
function respond(int $status, array $payload): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function reject(int $status, string $message): void
{
    respond($status, ['ok' => false, 'error' => $message]);
}

/** @param array<string,mixed> $config */
function vignettes_log(array $config, string $line): void
{
    if (empty($config['log_file'])) {
        return;
    }
    @file_put_contents(
        $config['log_file'],
        sprintf("%s\tvignettes\t%s\n", gmdate('c'), $line),
        FILE_APPEND | LOCK_EX
    );
}

// ---------------------------------------------------------------------------
// Configuration — la même que images-sync.php
// ---------------------------------------------------------------------------

$configFile = __DIR__ . '/../config/config.php';
if (!is_file($configFile)) {
    reject(500, 'Configuration absente sur le serveur.');
}

/** @var array<string,mixed> $config */
$config = require $configFile;
$config = array_merge([
    'catalog_api_key' => '',
    'db'              => [],
    'table_prefix'    => 'ax_',
    'media_root'      => null,
    'log_file'        => null,
], is_array($config) ? $config : []);

if (!is_string($config['catalog_api_key']) || strlen($config['catalog_api_key']) < 16) {
    reject(500, 'Configuration invalide sur le serveur : catalog_api_key.');
}
$mediaRoot = is_string($config['media_root']) ? rtrim($config['media_root'], '/\\') : '';
if ($mediaRoot === '') {
    reject(500, 'Configuration invalide sur le serveur : media_root.');
}
$db = is_array($config['db']) ? $config['db'] : [];
foreach (['host', 'name', 'user', 'pass'] as $needed) {
    if (!isset($db[$needed]) || !is_string($db[$needed])) {
        reject(500, sprintf('Configuration invalide sur le serveur : db.%s.', $needed));
    }
}
$prefix = (string) $config['table_prefix'];
if (preg_match('/^[A-Za-z0-9_]*$/', $prefix) !== 1) {
    reject(500, 'Configuration invalide sur le serveur : table_prefix.');
}

// ---------------------------------------------------------------------------
// Authentification — même contournement des en-têtes que images-sync.php
// ---------------------------------------------------------------------------

function read_api_key(): string
{
    if (isset($_SERVER['HTTP_X_API_KEY'])) {
        return (string) $_SERVER['HTTP_X_API_KEY'];
    }
    if (isset($_SERVER['REDIRECT_HTTP_X_API_KEY'])) {
        return (string) $_SERVER['REDIRECT_HTTP_X_API_KEY'];
    }
    if (function_exists('apache_request_headers')) {
        foreach (apache_request_headers() as $name => $value) {
            if (strcasecmp($name, 'X-API-Key') === 0) {
                return (string) $value;
            }
        }
    }
    return '';
}

$providedKey = read_api_key();
if ($providedKey === '' || !hash_equals((string) $config['catalog_api_key'], $providedKey)) {
    vignettes_log($config, 'refus auth');
    reject(401, 'Clé API absente ou invalide.');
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
} catch (PDOException $e) {
    vignettes_log($config, 'connexion SQL impossible : ' . $e->getMessage());
    reject(500, 'Connexion à la base impossible.');
}

$TABLES = [
    'products'   => $prefix . 'products',
    'categories' => $prefix . 'categories',
];

/** Lignes qui ont une image : la même clause partout. */
const AVEC_IMAGE = "image_paths IS NOT NULL AND image_paths NOT IN ('', '[]')";

$method = $_SERVER['REQUEST_METHOD'] ?? '';

// ---------------------------------------------------------------------------
// GET — l'état, et la sonde
// ---------------------------------------------------------------------------

if ($method === 'GET') {
    $etat = [];
    try {
        foreach ($TABLES as $kind => $table) {
            $row = $pdo->query(sprintf(
                'SELECT COUNT(*) AS avec_image, SUM(thumb_paths IS NOT NULL) AS avec_vignettes
                   FROM `%s` WHERE %s',
                $table,
                AVEC_IMAGE
            ))->fetch();
            $etat[$kind] = [
                'avecImage'     => (int) $row['avec_image'],
                'avecVignettes' => (int) $row['avec_vignettes'],
                'restantes'     => (int) $row['avec_image'] - (int) $row['avec_vignettes'],
            ];
        }
    } catch (PDOException $e) {
        vignettes_log($config, 'état impossible : ' . $e->getMessage());
        reject(500, 'Lecture impossible. La colonne thumb_paths est-elle en place (sql/vignettes.sql) ?');
    }

    respond(200, [
        'ok'         => true,
        'serveur'    => vignettes_capacites() + [
            'php'              => PHP_VERSION,
            'memoryLimit'      => (string) ini_get('memory_limit'),
            'maxExecutionTime' => (int) ini_get('max_execution_time'),
        ],
        'tailles'    => VIGNETTES_TAILLES,
        'qualite'    => VIGNETTES_QUALITE,
        'entites'    => $etat,
        'lu'         => gmdate('Y-m-d\TH:i:s\Z'),
    ]);
}

if ($method !== 'POST') {
    header('Allow: GET, POST');
    reject(405, 'Méthode non autorisée. GET ou POST.');
}

// ---------------------------------------------------------------------------
// POST — un lot
// ---------------------------------------------------------------------------

if (!vignettes_capacites()['webp']) {
    reject(501, 'GD avec WebP est absent sur ce serveur : aucune vignette ne peut être fabriquée.');
}

$kind = isset($_POST['kind']) ? (string) $_POST['kind'] : '';
if (!isset($TABLES[$kind])) {
    reject(422, 'kind inconnu. Attendu : products ou categories.');
}
$table = $TABLES[$kind];

$after = isset($_POST['after']) ? (string) $_POST['after'] : '';
if ($after !== '' && preg_match('/^[A-Za-z0-9_-]{1,64}$/', $after) !== 1) {
    reject(422, 'after de forme inacceptable.');
}
$limit = isset($_POST['limit']) ? (int) $_POST['limit'] : 10;
$limit = max(1, min(50, $limit));
$force = ($_POST['force'] ?? '') === '1';

vignettes_preparer_memoire();
@set_time_limit(120);
$debut = microtime(true);
// Le lot s'arrête de lui-même passé ce délai, même s'il reste des lignes : un
// mutualisé coupe un script trop long sans prévenir, et le curseur rendu
// permet de reprendre exactement là.
$BUDGET_SECONDES = 20.0;

try {
    $select = $pdo->prepare(sprintf(
        'SELECT legacy_id, image_paths FROM `%s`
          WHERE %s AND legacy_id > ? %s
          ORDER BY legacy_id
          LIMIT %d',
        $table,
        AVEC_IMAGE,
        $force ? '' : 'AND thumb_paths IS NULL',
        $limit
    ));
    $select->execute([$after]);
    $rows = $select->fetchAll();
} catch (PDOException $e) {
    vignettes_log($config, 'lecture du lot impossible : ' . $e->getMessage());
    reject(500, 'Lecture impossible. La colonne thumb_paths est-elle en place (sql/vignettes.sql) ?');
}

$update = $pdo->prepare(sprintf(
    'UPDATE `%s` SET thumb_paths = ? WHERE legacy_id = ? AND image_paths = ?',
    $table
));

$faites = 0;
$echecs = [];
$curseur = $after;
$coupe = false;

foreach ($rows as $row) {
    if (microtime(true) - $debut > $BUDGET_SECONDES) {
        $coupe = true;
        break;
    }
    $legacyId = (string) $row['legacy_id'];
    $imagePaths = (string) $row['image_paths'];
    $curseur = $legacyId;

    $chemins = json_decode($imagePaths, true);
    $rang0 = is_array($chemins) && isset($chemins[0]) && is_string($chemins[0]) ? $chemins[0] : '';
    $attendu = '/^' . preg_quote($kind . '/' . $legacyId . '/', '/') . '0\.(jpg|png|gif|webp|avif)$/';
    if (preg_match('/^[A-Za-z0-9_-]{1,64}$/', $legacyId) !== 1 || preg_match($attendu, $rang0) !== 1) {
        $echecs[] = ['id' => $legacyId, 'raison' => 'chemin_inattendu'];
        continue;
    }

    $dir = $mediaRoot . '/' . $kind . '/' . $legacyId;
    $source = $dir . '/' . basename($rang0);
    if (!is_file($source)) {
        $echecs[] = ['id' => $legacyId, 'raison' => 'original_absent'];
        continue;
    }

    $noms = vignettes_fabriquer($source, $dir, 0, $erreur);
    if ($noms === null) {
        $echecs[] = ['id' => $legacyId, 'raison' => (string) $erreur];
        continue;
    }

    try {
        $update->execute([vignettes_colonne($kind, $legacyId, $noms), $legacyId, $imagePaths]);
        $faites++;
    } catch (PDOException $e) {
        vignettes_log($config, 'update impossible : ' . $e->getMessage());
        $echecs[] = ['id' => $legacyId, 'raison' => 'update'];
    }
}

// Fini quand le lot n'était pas plein ET qu'on l'a parcouru jusqu'au bout.
$done = !$coupe && count($rows) < $limit;

vignettes_log($config, sprintf(
    '%s après « %s » : %d faite(s), %d échec(s), %.1f s',
    $kind,
    $after,
    $faites,
    count($echecs),
    microtime(true) - $debut
));

respond(200, [
    'ok'       => true,
    'kind'     => $kind,
    'faites'   => $faites,
    'echecs'   => $echecs,
    'next'     => $curseur,
    'done'     => $done,
    'secondes' => round(microtime(true) - $debut, 1),
]);
