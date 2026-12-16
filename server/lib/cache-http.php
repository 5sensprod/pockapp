<?php
/**
 * Le cache HTTP des réponses JSON de `catalog.php` (16 décembre 2026).
 *
 * Inclus par `api/catalog.php` — À DÉPOSER AVEC LUI : absent, le catalogue
 * public tombe en erreur 500. Gardien : `tests/cache-http-test.php`.
 *
 * ─── CE QUI A ÉTÉ MESURÉ ──────────────────────────────────────────────────
 * `catalog.php` posait `public, max-age=300` et AUCUN validateur. Passé cinq
 * minutes, le navigateur retéléchargeait donc la réponse entière — jusqu'à
 * 130 Ko pour une page de rayon —, même identique. Et l'attente se payait :
 * une page ne s'affiche qu'une fois ses réponses arrivées.
 *
 * ─── CE QUE ÇA CHANGE ─────────────────────────────────────────────────────
 * - `ETag` : l'empreinte du corps. Une réponse inchangée revient en 304, sans
 *   corps. PHP et MySQL tournent quand même — on ne sait qu'elle est inchangée
 *   qu'après l'avoir calculée —, c'est le TRANSFERT qui est économisé.
 * - `stale-while-revalidate=3600` : dans l'heure qui suit l'expiration, le
 *   navigateur affiche aussitôt ce qu'il a, et revalide en arrière-plan. Le
 *   visiteur voit au pire UNE fois une réponse de plus de cinq minutes ; la
 *   suivante est fraîche. `max-age` ne bouge pas : un export reste visible en
 *   cinq minutes pour qui n'a rien en cache.
 * - Une erreur serveur (5xx) n'est JAMAIS mise en cache : avant, « Base de
 *   données indisponible » restait servie cinq minutes après le retour de la
 *   base.
 */

declare(strict_types=1);

/** L'en-tête `Cache-Control` d'une réponse du catalogue, selon son statut. */
function cache_http_controle(int $status): string
{
    if ($status >= 500) {
        return 'no-store';
    }
    return 'public, max-age=300, stale-while-revalidate=3600';
}

/** L'ETag (fort) d'un corps de réponse. */
function cache_http_etag(string $corps): string
{
    return '"' . substr(sha1($corps), 0, 20) . '"';
}

/**
 * Vrai si l'en-tête `If-None-Match` reçu désigne cet ETag.
 *
 * Deux détails, chacun constaté ailleurs avant d'être écrit ici :
 * - `mod_deflate` SUFFIXE l'ETag qu'il compresse (`"abc"` devient
 *   `"abc-gzip"`, réglage par défaut d'Apache 2.4) : c'est cette forme que le
 *   navigateur renvoie. Sans retirer le suffixe, aucune revalidation n'aboutit
 *   jamais à un 304.
 * - L'en-tête peut porter plusieurs ETags séparés par des virgules, faibles
 *   (`W/"…"`) compris, ou `*`. Une comparaison faible suffit pour un GET.
 */
function cache_http_correspond(string $ifNoneMatch, string $etag): bool
{
    $ifNoneMatch = trim($ifNoneMatch);
    if ($ifNoneMatch === '') {
        return false;
    }
    if ($ifNoneMatch === '*') {
        return true;
    }
    foreach (explode(',', $ifNoneMatch) as $candidat) {
        $candidat = trim($candidat);
        if (strncmp($candidat, 'W/', 2) === 0) {
            $candidat = substr($candidat, 2);
        }
        $candidat = preg_replace('/-(?:gzip|br|deflate)"$/', '"', $candidat) ?? $candidat;
        if ($candidat === $etag) {
            return true;
        }
    }
    return false;
}
