// backend/routes/site_web_stats_routes.go
// ═══════════════════════════════════════════════════════════════════════════
// STATISTIQUES DE VISITES DU SITE — lues par le Go, jamais par le renderer
// ═══════════════════════════════════════════════════════════════════════════
//
// Lot W3 du compteur de visites d'axemusique.shop (16 décembre 2026). Le site
// compte ses pages vues sans cookie ni IP (`server/api/hit.php`, lot W1) ; ce
// fichier relaie la LECTURE des agrégats, `server/api/web-stats.php`, dont le
// contrat fait foi : `GET ?from=AAAA-MM-JJ&to=AAAA-MM-JJ`, en-tête `X-API-Key`.
//
//   GET    /api/site/web-stats?from=…&to=…   → les agrégats (session vérifiée)
//   GET    /api/settings/site-stats/status   → « clé renseignée / absente » + URL
//   POST   /api/settings/site-stats          → enregistrer clé et/ou URL (admin)
//   DELETE /api/settings/site-stats          → supprimer la clé (admin)
//
// ─── Ce qui sort, ce qui entre ─────────────────────────────────────────────
// Sort : une période (deux jours) et la clé de LECTURE `stats_api_key`, dans un
// en-tête. Entre : des compteurs agrégés par jour, page, source et appareil —
// aucune donnée personnelle, le serveur n'en a pas.
//
// ─── La réponse est relue dans une FORME FERMÉE ────────────────────────────
// Le JSON du PHP n'est pas retransmis tel quel : il est décodé dans les
// structures ci-dessous puis réencodé. Un champ que le contrat ne porte pas
// n'atteint jamais le renderer, et un `path` qui ne serait pas un chemin du
// site (il finit dans un `href`) est remis à null.
//
// ─── Aucune route ne rend la clé ───────────────────────────────────────────
// Règle de CLAUDE.md (gardien : credits_routes_test.go). L'état des réglages
// dit « renseignée / absente », jamais la valeur. Gardien de ce fichier :
// site_web_stats_routes_test.go.
//
// C'est la QUINZIÈME sortie réseau de PocketApp. Inscrite dans CLAUDE.md.
// ═══════════════════════════════════════════════════════════════════════════

package routes

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"pocket-react/backend/secrets"

	"github.com/labstack/echo/v5"
	"github.com/pocketbase/pocketbase"
)

// DefaultSiteStatsURL est l'adresse de lecture quand le réglage est vide.
const DefaultSiteStatsURL = "https://axemusique.shop/server/api/web-stats.php"

// Le mutualisé est lent, mais la lecture n'écrit rien : au-delà, on rend la main.
const siteStatsTimeout = 20 * time.Second

// 366 jours, 200 pages et quelques dizaines de sources tiennent largement.
const siteStatsMaxBytes = 2 * 1024 * 1024

// La couche anti-bot d'axemusique.shop rejette « Go-http-client/1.1 » (503,
// page HTML, PHP jamais atteint). Voir CLAUDE.md.
const siteStatsUserAgent = "PocketApp/1.0 (statistiques du site)"

var jourStatsRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)

// ── La forme fermée de la réponse ───────────────────────────────────────────

type statsCompte struct {
	Views   int `json:"views"`
	Entries int `json:"entries"`
}

type statsJour struct {
	Day     string `json:"day"`
	Views   int    `json:"views"`
	Entries int    `json:"entries"`
}

type statsPage struct {
	Kind    string  `json:"kind"`
	Slug    string  `json:"slug"`
	Name    string  `json:"name"`
	Path    *string `json:"path"`
	Views   int     `json:"views"`
	Entries int     `json:"entries"`
}

type statsSource struct {
	Source  string `json:"source"`
	Label   string `json:"label"`
	Views   int    `json:"views"`
	Entries int    `json:"entries"`
}

type statsAppareil struct {
	Device string  `json:"device"`
	Views  int     `json:"views"`
	Share  float64 `json:"share"`
}

type statsWebReponse struct {
	From    string          `json:"from"`
	To      string          `json:"to"`
	SiteURL string          `json:"site_url"`
	Totals  statsCompte     `json:"totals"`
	Days    []statsJour     `json:"days"`
	Pages   []statsPage     `json:"pages"`
	Sources []statsSource   `json:"sources"`
	Devices []statsAppareil `json:"devices"`
}

// ── Les dépendances, remplaçables par le test ───────────────────────────────

type statsWebDeps struct {
	cle      func() (string, error)
	endpoint func() string
	client   *http.Client
}

// erreurStats porte un code NOMMÉ, que l'écran traduit, et le statut rendu.
type erreurStats struct {
	statut  int
	code    string
	message string
}

func (e *erreurStats) Error() string { return e.message }

func echecStats(statut int, code, message string) *erreurStats {
	return &erreurStats{statut: statut, code: code, message: message}
}

// origineSite rend « https://hote » depuis l'URL de lecture : les chemins des
// pages (`/produit/x`) sont relatifs au site, et l'écran en fait des liens.
func origineSite(endpoint string) string {
	u, err := url.Parse(endpoint)
	if err != nil || u.Host == "" {
		return ""
	}
	return u.Scheme + "://" + u.Host
}

// cheminDuSite : un chemin absolu du site, jamais `//hote` ni une adresse.
func cheminDuSite(p *string) *string {
	if p == nil {
		return nil
	}
	v := *p
	if !strings.HasPrefix(v, "/") || strings.HasPrefix(v, "//") || strings.ContainsAny(v, "\\ \t\r\n") {
		return nil
	}
	return &v
}

// lireStatsWeb appelle web-stats.php et rend la réponse dans sa forme fermée.
func lireStatsWeb(ctx context.Context, deps statsWebDeps, cle, from, to string) (*statsWebReponse, error) {
	endpoint := strings.TrimSpace(deps.endpoint())
	if endpoint == "" {
		endpoint = DefaultSiteStatsURL
	}
	if !strings.HasPrefix(endpoint, "https://") {
		// La clé voyage dans un en-tête : en clair, le réseau du magasin la lit.
		return nil, echecStats(http.StatusPreconditionFailed, "https_requis",
			"L'adresse des statistiques doit être en https://.")
	}

	params := url.Values{}
	if from != "" {
		params.Set("from", from)
	}
	if to != "" {
		params.Set("to", to)
	}
	cible := endpoint
	if len(params) > 0 {
		sep := "?"
		if strings.Contains(cible, "?") {
			sep = "&"
		}
		cible += sep + params.Encode()
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, cible, nil)
	if err != nil {
		return nil, echecStats(http.StatusPreconditionFailed, "url_invalide",
			"Adresse des statistiques invalide.")
	}
	req.Header.Set("X-API-Key", cle)
	req.Header.Set("User-Agent", siteStatsUserAgent)
	req.Header.Set("Accept", "application/json")

	resp, err := deps.client.Do(req)
	if err != nil {
		// L'erreur du transport peut citer l'adresse, jamais la clé (en-tête).
		log.Printf("❌ Statistiques du site : %v", err)
		if errors.Is(err, context.DeadlineExceeded) || strings.Contains(err.Error(), "Timeout") {
			return nil, echecStats(http.StatusGatewayTimeout, "delai_depasse",
				"Le site n'a pas répondu à temps.")
		}
		return nil, echecStats(http.StatusBadGateway, "injoignable",
			"Le site est injoignable.")
	}
	defer resp.Body.Close()

	corps, err := io.ReadAll(io.LimitReader(resp.Body, siteStatsMaxBytes+1))
	if err != nil || len(corps) > siteStatsMaxBytes {
		return nil, echecStats(http.StatusBadGateway, "reponse_illisible",
			"Réponse du site illisible.")
	}

	switch {
	case resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden:
		return nil, echecStats(http.StatusBadGateway, "cle_refusee",
			"Le site refuse la clé de lecture des statistiques (stats_api_key).")
	case resp.StatusCode == http.StatusBadRequest:
		// La période refusée par le PHP : son message est fait pour être lu.
		var refus struct {
			Error string `json:"error"`
		}
		_ = json.Unmarshal(corps, &refus)
		message := strings.TrimSpace(refus.Error)
		if message == "" || len(message) > 200 {
			message = "Période refusée par le site."
		}
		return nil, echecStats(http.StatusBadRequest, "periode_invalide", message)
	case resp.StatusCode < 200 || resp.StatusCode >= 300:
		log.Printf("⚠️ Statistiques du site : HTTP %d : %.200s", resp.StatusCode, corps)
		return nil, echecStats(http.StatusBadGateway, "serveur_en_echec",
			"Le site n'a pas pu lire ses statistiques.")
	}

	var brut struct {
		OK bool `json:"ok"`
		statsWebReponse
	}
	if err := json.Unmarshal(corps, &brut); err != nil || !brut.OK {
		log.Printf("⚠️ Statistiques du site : réponse inattendue : %.200s", corps)
		return nil, echecStats(http.StatusBadGateway, "reponse_illisible",
			"Réponse du site inattendue.")
	}

	rendu := brut.statsWebReponse
	rendu.SiteURL = origineSite(endpoint)
	if rendu.Days == nil {
		rendu.Days = []statsJour{}
	}
	if rendu.Pages == nil {
		rendu.Pages = []statsPage{}
	}
	for i := range rendu.Pages {
		rendu.Pages[i].Path = cheminDuSite(rendu.Pages[i].Path)
	}
	if rendu.Sources == nil {
		rendu.Sources = []statsSource{}
	}
	if rendu.Devices == nil {
		rendu.Devices = []statsAppareil{}
	}
	return &rendu, nil
}

func traiterStatsWeb(c echo.Context, deps statsWebDeps) error {
	// La session est celle que PocketBase a VÉRIFIÉE (signature comprise).
	if utilisateurVerifie(c) == nil {
		return c.JSON(http.StatusUnauthorized, map[string]interface{}{
			"error": "Non authentifié",
			"code":  "non_authentifie",
		})
	}

	from := strings.TrimSpace(c.QueryParam("from"))
	to := strings.TrimSpace(c.QueryParam("to"))
	for _, jour := range []string{from, to} {
		if jour != "" && !jourStatsRe.MatchString(jour) {
			return c.JSON(http.StatusBadRequest, map[string]interface{}{
				"error": "Les bornes doivent être des jours AAAA-MM-JJ.",
				"code":  "periode_invalide",
			})
		}
	}

	cle, err := deps.cle()
	if err != nil || strings.TrimSpace(cle) == "" {
		return c.JSON(http.StatusPreconditionFailed, map[string]interface{}{
			"error": "Clé de lecture des statistiques non renseignée. Réglages > Clés API.",
			"code":  "cle_absente",
		})
	}

	ctx, annuler := context.WithTimeout(c.Request().Context(), siteStatsTimeout)
	defer annuler()

	rendu, err := lireStatsWeb(ctx, deps, cle, from, to)
	if err != nil {
		var e *erreurStats
		if errors.As(err, &e) {
			return c.JSON(e.statut, map[string]interface{}{"error": e.message, "code": e.code})
		}
		return c.JSON(http.StatusBadGateway, map[string]interface{}{
			"error": "Statistiques indisponibles.",
			"code":  "injoignable",
		})
	}
	return c.JSON(http.StatusOK, rendu)
}

// traiterEtatStatsWeb : « renseignée / absente » et l'URL. JAMAIS la clé.
func traiterEtatStatsWeb(c echo.Context, deps statsWebDeps) error {
	cle, err := deps.cle()
	return c.JSON(http.StatusOK, map[string]interface{}{
		"configured":   err == nil && strings.TrimSpace(cle) != "",
		"endpoint_url": strings.TrimSpace(deps.endpoint()),
		"default_url":  DefaultSiteStatsURL,
	})
}

// RegisterSiteWebStatsRoutes enregistre la lecture et les réglages.
func RegisterSiteWebStatsRoutes(pb *pocketbase.PocketBase, router *echo.Echo) {
	sm := secrets.NewSecretManager(pb)
	requireAdmin := createAdminMiddleware(pb)

	deps := statsWebDeps{
		cle: func() (string, error) { return sm.GetSecret(secrets.KeySiteStatsAPI) },
		endpoint: func() string {
			v, err := sm.GetSetting(secrets.SettingSiteStatsURL)
			if err != nil {
				return ""
			}
			return v
		},
		client: &http.Client{Timeout: siteStatsTimeout},
	}

	router.GET("/api/site/web-stats", func(c echo.Context) error {
		return traiterStatsWeb(c, deps)
	})

	router.GET("/api/settings/site-stats/status", func(c echo.Context) error {
		return traiterEtatStatsWeb(c, deps)
	}, requireAdmin)

	router.POST("/api/settings/site-stats", func(c echo.Context) error {
		var req struct {
			APIKey      string `json:"api_key"`
			EndpointURL string `json:"endpoint_url"`
		}
		if err := c.Bind(&req); err != nil {
			return c.JSON(http.StatusBadRequest, map[string]interface{}{"error": "Données invalides"})
		}
		req.APIKey = strings.TrimSpace(req.APIKey)
		req.EndpointURL = strings.TrimSpace(req.EndpointURL)
		if req.APIKey == "" && req.EndpointURL == "" {
			return c.JSON(http.StatusBadRequest, map[string]interface{}{
				"error": "Renseignez au moins la clé ou l'URL",
			})
		}
		if req.EndpointURL != "" {
			if !strings.HasPrefix(req.EndpointURL, "https://") {
				return c.JSON(http.StatusBadRequest, map[string]interface{}{
					"error": "L'URL des statistiques doit commencer par https://",
				})
			}
			if err := sm.SetSetting(secrets.SettingSiteStatsURL, req.EndpointURL); err != nil {
				log.Printf("❌ Error saving site stats URL: %v", err)
				return c.JSON(http.StatusInternalServerError, map[string]interface{}{
					"error": "Erreur lors de la sauvegarde de l'URL",
				})
			}
		}
		if req.APIKey != "" {
			if err := sm.SetSecret(secrets.KeySiteStatsAPI, req.APIKey); err != nil {
				log.Printf("❌ Error saving site stats key: %v", err)
				return c.JSON(http.StatusInternalServerError, map[string]interface{}{
					"error": "Erreur lors de la sauvegarde de la clé",
				})
			}
		}
		return c.JSON(http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Paramètres des statistiques du site enregistrés",
		})
	}, requireAdmin)

	router.DELETE("/api/settings/site-stats", func(c echo.Context) error {
		if err := sm.DeleteSecret(secrets.KeySiteStatsAPI); err != nil {
			return c.JSON(http.StatusNotFound, map[string]interface{}{"error": "Clé non trouvée"})
		}
		return c.JSON(http.StatusOK, map[string]interface{}{
			"success": true,
			"message": "Clé de lecture des statistiques supprimée",
		})
	}, requireAdmin)
}
