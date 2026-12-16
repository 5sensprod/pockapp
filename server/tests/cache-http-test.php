<?php
/**
 * Tests de `lib/cache-http.php`, en ligne de commande :
 *
 *     php server/tests/cache-http-test.php
 *
 * ⚠️ NE PAS DÉPOSER sur le mutualisé : ce dossier ne sert qu'au poste de
 * développement. Le garde ci-dessous le rend muet en HTTP, par précaution.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require __DIR__ . '/../lib/cache-http.php';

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

// ── Cache-Control ────────────────────────────────────────────────────────────
verifier(cache_http_controle(200) === 'public, max-age=300, stale-while-revalidate=3600', '200 : cinq minutes, puis une heure en revalidation');
verifier(cache_http_controle(404) === 'public, max-age=300, stale-while-revalidate=3600', '404 : un produit inconnu le reste cinq minutes');
verifier(cache_http_controle(500) === 'no-store', '500 : jamais en cache');
verifier(cache_http_controle(503) === 'no-store', '503 : jamais en cache');

// ── ETag ─────────────────────────────────────────────────────────────────────
$etag = cache_http_etag('{"ok":true}');
verifier(preg_match('/^"[0-9a-f]{20}"$/', $etag) === 1, 'ETag fort, entre guillemets');
verifier($etag === cache_http_etag('{"ok":true}'), 'même corps, même ETag');
verifier($etag !== cache_http_etag('{"ok":false}'), 'corps différent, ETag différent');

// ── If-None-Match ────────────────────────────────────────────────────────────
$nu = trim($etag, '"');
verifier(cache_http_correspond($etag, $etag), 'ETag identique');
verifier(cache_http_correspond('"' . $nu . '-gzip"', $etag), 'suffixe -gzip de mod_deflate retiré');
verifier(cache_http_correspond('"' . $nu . '-br"', $etag), 'suffixe -br retiré');
verifier(cache_http_correspond('W/"' . $nu . '"', $etag), 'ETag faible accepté (GET)');
verifier(cache_http_correspond('"autre", "' . $nu . '-gzip"', $etag), 'liste : le second correspond');
verifier(cache_http_correspond('*', $etag), 'joker');
verifier(!cache_http_correspond('', $etag), 'en-tête absent');
verifier(!cache_http_correspond('"autre"', $etag), 'autre ETag');
verifier(!cache_http_correspond($nu, $etag), 'sans guillemets : pas un ETag');
verifier(!cache_http_correspond('"' . $nu . '-gzipx"', $etag), 'suffixe inconnu non retiré');

if ($echecs > 0) {
    fwrite(STDERR, "$echecs échec(s) sur $total vérifications\n");
    exit(1);
}
echo "$total vérifications passées\n";
