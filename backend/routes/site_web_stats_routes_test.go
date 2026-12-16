// backend/routes/site_web_stats_routes_test.go
// ═══════════════════════════════════════════════════════════════════════════
// GARDIEN — lecture des statistiques de visites du site (lot W3)
// ═══════════════════════════════════════════════════════════════════════════
//
// Contre un faux `web-stats.php` (httptest, TLS) : la clé part dans l'en-tête
// avec un User-Agent explicite, jamais hors HTTPS ; la réponse est relue dans
// une forme fermée ; la clé ne revient jamais au renderer ; les erreurs ont un
// code nommé.

package routes

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
)

const cleStatsDeTest = "cle-de-lecture-des-stats-0123456789"

const reponseStatsDeTest = `{
  "ok": true, "from": "2026-12-10", "to": "2026-12-11",
  "totals": {"views": 12, "entries": 5},
  "days": [{"day":"2026-12-10","views":4,"entries":2},{"day":"2026-12-11","views":8,"entries":3}],
  "pages": [
    {"kind":"produit","slug":"casio-cdp110","name":"Casio CDP110","path":"/produit/casio-cdp110","views":6,"entries":3},
    {"kind":"autre","slug":"","name":"Autres pages","path":null,"views":2,"entries":0},
    {"kind":"rayon","slug":"x","name":"Piège","path":"//evil.example/x","views":1,"entries":0}
  ],
  "sources": [{"source":"google","label":"Google","views":5,"entries":4}],
  "devices": [{"device":"mobile","views":9,"share":75.0},{"device":"tablette","views":0,"share":0},{"device":"ordinateur","views":3,"share":25.0}],
  "secret_inattendu": "` + cleStatsDeTest + `"
}`

type fauxStats struct {
	serveur   *httptest.Server
	appels    int
	cleRecue  string
	agentRecu string
	requete   string
}

func nouveauFauxStats(t *testing.T, statut int, corps string) *fauxStats {
	t.Helper()
	f := &fauxStats{}
	f.serveur = httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.appels++
		f.cleRecue = r.Header.Get("X-API-Key")
		f.agentRecu = r.Header.Get("User-Agent")
		f.requete = r.URL.RawQuery
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(statut)
		_, _ = w.Write([]byte(corps))
	}))
	t.Cleanup(f.serveur.Close)
	return f
}

func (a *appAdmin) brancherStats(chemin string, f *fauxStats, cle, endpoint string) {
	client := http.DefaultClient
	if f != nil {
		client = f.serveur.Client()
		if endpoint == "" {
			endpoint = f.serveur.URL + "/server/api/web-stats.php"
		}
	}
	deps := statsWebDeps{
		cle:      func() (string, error) { return cle, nil },
		endpoint: func() string { return endpoint },
		client:   client,
	}
	a.routeur.GET(chemin, func(c echo.Context) error { return traiterStatsWeb(c, deps) })
	a.routeur.GET(chemin+"/etat", func(c echo.Context) error { return traiterEtatStatsWeb(c, deps) })
}

func codeErreur(t *testing.T, corps string) string {
	t.Helper()
	var e struct {
		Code string `json:"code"`
	}
	_ = json.Unmarshal([]byte(corps), &e)
	return e.Code
}

func TestStatsWeb_SansSessionRienNePart(t *testing.T) {
	a := nouvelleAppAdmin(t)
	f := nouveauFauxStats(t, http.StatusOK, reponseStatsDeTest)
	a.brancherStats("/api/test/stats", f, cleStatsDeTest, "")

	jetons := a.jetonsFabriques(t)
	jetons["aucun jeton"] = ""
	for nom, jeton := range jetons {
		if code, _ := a.lire("/api/test/stats", jeton); code != http.StatusUnauthorized {
			t.Errorf("%s : %d, attendu 401", nom, code)
		}
	}
	RegisterSiteWebStatsRoutes(a.app, a.routeur)
	if code, _ := a.lire("/api/site/web-stats", ""); code != http.StatusUnauthorized {
		t.Errorf("vraie route sans session : %d, attendu 401", code)
	}
	if f.appels != 0 {
		t.Errorf("le site a été appelé %d fois sans session", f.appels)
	}
}

func TestStatsWeb_LectureEnFormeFermee(t *testing.T) {
	a := nouvelleAppAdmin(t)
	f := nouveauFauxStats(t, http.StatusOK, reponseStatsDeTest)
	a.brancherStats("/api/test/stats", f, cleStatsDeTest, "")

	code, rendu := a.lire("/api/test/stats?from=2026-12-10&to=2026-12-11", a.vraiJeton(t, a.vendeur))
	if code != http.StatusOK {
		t.Fatalf("%d, attendu 200 (%s)", code, rendu)
	}
	if f.cleRecue != cleStatsDeTest {
		t.Errorf("clé reçue par le site : %q", f.cleRecue)
	}
	if f.agentRecu == "" || strings.HasPrefix(f.agentRecu, "Go-http-client") {
		t.Errorf("User-Agent %q : la couche anti-bot le rejetterait", f.agentRecu)
	}
	if f.requete != "from=2026-12-10&to=2026-12-11" {
		t.Errorf("requête %q", f.requete)
	}
	if strings.Contains(rendu, cleStatsDeTest) || strings.Contains(rendu, "secret_inattendu") {
		t.Errorf("un champ hors contrat (ou la clé) atteint le renderer : %s", rendu)
	}

	var r statsWebReponse
	if err := json.Unmarshal([]byte(rendu), &r); err != nil {
		t.Fatalf("réponse illisible : %v", err)
	}
	if r.Totals.Views != 12 || r.Totals.Entries != 5 || len(r.Days) != 2 || len(r.Devices) != 3 {
		t.Errorf("agrégats mal relus : %+v", r)
	}
	if r.SiteURL != f.serveur.URL {
		t.Errorf("site_url %q, attendu %q", r.SiteURL, f.serveur.URL)
	}
	if r.Pages[0].Path == nil || *r.Pages[0].Path != "/produit/casio-cdp110" || r.Pages[0].Name != "Casio CDP110" {
		t.Errorf("page produit : %+v", r.Pages[0])
	}
	if r.Pages[1].Path != nil {
		t.Errorf("« autre » doit rester sans chemin")
	}
	if r.Pages[2].Path != nil {
		t.Errorf("un chemin `//hote` doit être remis à null : %q", *r.Pages[2].Path)
	}
}

func TestStatsWeb_SansBornesLeSiteChoisit(t *testing.T) {
	a := nouvelleAppAdmin(t)
	f := nouveauFauxStats(t, http.StatusOK, reponseStatsDeTest)
	a.brancherStats("/api/test/stats", f, cleStatsDeTest, "")
	if code, _ := a.lire("/api/test/stats", a.vraiJeton(t, a.vendeur)); code != http.StatusOK {
		t.Fatalf("%d", code)
	}
	if f.requete != "" {
		t.Errorf("sans bornes, rien ne doit partir en paramètre : %q", f.requete)
	}
}

func TestStatsWeb_BornesInvalidesRienNePart(t *testing.T) {
	a := nouvelleAppAdmin(t)
	f := nouveauFauxStats(t, http.StatusOK, reponseStatsDeTest)
	a.brancherStats("/api/test/stats", f, cleStatsDeTest, "")
	for _, q := range []string{"from=hier", "to=2026-12-11%26limit=999", "from=2026-1-1"} {
		code, corps := a.lire("/api/test/stats?"+q, a.vraiJeton(t, a.vendeur))
		if code != http.StatusBadRequest || codeErreur(t, corps) != "periode_invalide" {
			t.Errorf("%s : %d %s", q, code, corps)
		}
	}
	if f.appels != 0 {
		t.Errorf("le site a été appelé %d fois", f.appels)
	}
}

func TestStatsWeb_SansCleRienNePart(t *testing.T) {
	a := nouvelleAppAdmin(t)
	f := nouveauFauxStats(t, http.StatusOK, reponseStatsDeTest)
	a.brancherStats("/api/test/stats", f, "", "")
	code, corps := a.lire("/api/test/stats", a.vraiJeton(t, a.vendeur))
	if code != http.StatusPreconditionFailed || codeErreur(t, corps) != "cle_absente" {
		t.Errorf("sans clé : %d %s", code, corps)
	}
	if f.appels != 0 {
		t.Errorf("le site a été appelé %d fois sans clé", f.appels)
	}
}

func TestStatsWeb_ErreursNommees(t *testing.T) {
	cas := []struct {
		nom    string
		statut int
		corps  string
		code   string
		rendu  int
	}{
		{"clé refusée", http.StatusUnauthorized, `{"ok":false,"error":"Clé API absente ou invalide."}`, "cle_refusee", http.StatusBadGateway},
		{"période refusée", http.StatusBadRequest, `{"ok":false,"error":"Période trop longue : 366 jours au plus."}`, "periode_invalide", http.StatusBadRequest},
		{"panne", http.StatusInternalServerError, `{"ok":false,"error":"Lecture des statistiques impossible."}`, "serveur_en_echec", http.StatusBadGateway},
		{"anti-bot", http.StatusOK, `<html>The page is temporarily unavailable</html>`, "reponse_illisible", http.StatusBadGateway},
	}
	for _, c := range cas {
		a := nouvelleAppAdmin(t)
		f := nouveauFauxStats(t, c.statut, c.corps)
		a.brancherStats("/api/test/stats", f, cleStatsDeTest, "")
		code, corps := a.lire("/api/test/stats", a.vraiJeton(t, a.vendeur))
		if code != c.rendu || codeErreur(t, corps) != c.code {
			t.Errorf("%s : %d %s, attendu %d %s", c.nom, code, corps, c.rendu, c.code)
		}
		if strings.Contains(corps, cleStatsDeTest) {
			t.Errorf("%s : la clé est dans l'erreur", c.nom)
		}
		if c.code == "periode_invalide" && !strings.Contains(corps, "366 jours") {
			t.Errorf("le message du site doit être relayé : %s", corps)
		}
	}
}

func TestStatsWeb_Injoignable(t *testing.T) {
	a := nouvelleAppAdmin(t)
	f := nouveauFauxStats(t, http.StatusOK, reponseStatsDeTest)
	endpoint := f.serveur.URL + "/server/api/web-stats.php"
	f.serveur.Close()
	a.brancherStats("/api/test/stats", f, cleStatsDeTest, endpoint)
	code, corps := a.lire("/api/test/stats", a.vraiJeton(t, a.vendeur))
	if code != http.StatusBadGateway || codeErreur(t, corps) != "injoignable" {
		t.Errorf("injoignable : %d %s", code, corps)
	}
}

func TestStatsWeb_RefuseHorsHTTPS(t *testing.T) {
	a := nouvelleAppAdmin(t)
	clair := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("la clé est partie en clair : %q", r.Header.Get("X-API-Key"))
	}))
	t.Cleanup(clair.Close)
	a.brancherStats("/api/test/stats", nil, cleStatsDeTest, clair.URL+"/web-stats.php")
	code, corps := a.lire("/api/test/stats", a.vraiJeton(t, a.vendeur))
	if code != http.StatusPreconditionFailed || codeErreur(t, corps) != "https_requis" {
		t.Errorf("hors HTTPS : %d %s", code, corps)
	}
}

func TestStatsWeb_LEtatNeRendJamaisLaCle(t *testing.T) {
	a := nouvelleAppAdmin(t)
	a.brancherStats("/api/test/stats", nil, cleStatsDeTest, "https://exemple.test/web-stats.php")
	code, corps := a.lire("/api/test/stats/etat", a.vraiJeton(t, a.admin))
	if code != http.StatusOK || !strings.Contains(corps, `"configured":true`) {
		t.Errorf("état : %d %s", code, corps)
	}
	if strings.Contains(corps, cleStatsDeTest) {
		t.Errorf("la clé est dans l'état : %s", corps)
	}
}
