package main

import (
	"embed"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	hashpkg "pocket-react/backend/hash"
	"time"

	"pocket-react/backend"
	"pocket-react/backend/backup"
	"pocket-react/backend/hooks"
	"pocket-react/backend/migrations"
	"pocket-react/backend/giftcards"
	"pocket-react/backend/promo"
	"pocket-react/backend/routes"

	"github.com/joho/godotenv"
	"github.com/labstack/echo/v5"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/logger"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:dist
var assets embed.FS

var logFile *os.File

const (
	appPort     = 8090
	serviceName = "PocketReact"

	// appVersion accompagne chaque snapshot dans son manifeste. Savoir quel
	// build a produit une base répond à la moitié des questions quand on
	// cherche à reproduire un bogue chez le client — le poste du magasin n'est
	// pas toujours à jour. À tenir aligné sur package.json.
	appVersion = "2.1.6"
)

// dossierJournaux rend le dossier où `debug.log` peut s'écrire. L'installateur
// pose l'exécutable dans Program Files, où un utilisateur ordinaire n'écrit
// pas : le journal n'y était jamais créé chez le client (15 décembre 2026). On
// garde le dossier de l'exécutable quand il est inscriptible — le poste de
// développement, `buildin` —, sinon `%LOCALAPPDATA%\PocketReact`, à côté de
// `pb_data`.
func dossierJournaux(baseDir string) string {
	essai := filepath.Join(baseDir, "debug.log")
	if f, err := os.OpenFile(essai, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644); err == nil {
		f.Close()
		return baseDir
	}
	if local := os.Getenv("LOCALAPPDATA"); local != "" {
		dossier := filepath.Join(local, "PocketReact")
		if err := os.MkdirAll(dossier, 0755); err == nil {
			return dossier
		}
	}
	return baseDir
}

func initLogging(logDir string) {
	var err error
	logPath := filepath.Join(logDir, "debug.log")
	logFile, err = os.OpenFile(logPath, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
	if err == nil {
		log.SetOutput(logFile)
		// Un panic Go s'écrit sur stderr, que l'exécutable fenêtré n'a pas :
		// l'application se fermait sans laisser de trace (15 décembre 2026,
		// photo ajoutée dans la fiche produit). La pile part désormais ici.
		if errCrash := debug.SetCrashOutput(logFile, debug.CrashOptions{}); errCrash != nil {
			log.Println("SetCrashOutput :", errCrash)
		}
	}
	log.Println("=== App started ===")
}

func loadEnvFile(baseDir, launchDir string) {
	envPaths := []string{
		filepath.Join(baseDir, ".env"),
		filepath.Join(launchDir, ".env"),
	}
	loaded := false
	seen := map[string]struct{}{}
	for _, path := range envPaths {
		path = filepath.Clean(path)
		if _, duplicate := seen[path]; duplicate {
			continue
		}
		seen[path] = struct{}{}
		if err := godotenv.Load(path); err == nil {
			log.Println("Loaded .env from:", path)
			loaded = true
		}
	}
	if !loaded {
		log.Println("No .env file found, using environment variables")
	}
}

func main() {
	launchDir, _ := os.Getwd()
	exe, _ := os.Executable()
	baseDir := filepath.Dir(exe)

	// En binaire, `.env` vit à côté de l'exécutable. En `wails dev`, celui-ci
	// peut être construit dans un dossier temporaire : on garde donc aussi le
	// dossier depuis lequel la commande a été lancée (`I:\pockapp`).
	loadEnvFile(baseDir, launchDir)
	_ = os.Chdir(baseDir)

	logDir := dossierJournaux(baseDir)
	initLogging(logDir)

	appDataDir := os.Getenv("LOCALAPPDATA")
	if appDataDir == "" {
		appDataDir = "."
	}
	dataDir := filepath.Join(appDataDir, "PocketReact", "pb_data")
	log.Println("Data dir:", dataDir)

	if err := os.MkdirAll(dataDir, 0755); err != nil {
		log.Println("MkdirAll error:", err)
	}

	// ⚠️ AVANT d'instancier PocketBase, et nulle part ailleurs.
	//
	// Si une restauration a été préparée par l'écran des réglages, c'est ICI
	// qu'elle est appliquée : c'est le seul instant où personne ne tient
	// `data.db`. Une fois PocketBase construit, le fichier est verrouillé et
	// l'échange devient impossible — sous Windows, il échouerait, ou pire,
	// réussirait à moitié.
	//
	// La fonction ne rend jamais d'erreur fatale : une restauration qui échoue
	// laisse démarrer sur la base existante. Un magasin qui ne peut plus
	// encaisser parce qu'une restauration a mal tourné serait un remède pire
	// que le mal.
	backup.AppliquerRestaurationEnAttente(dataDir)

	pb := pocketbase.NewWithConfig(pocketbase.Config{
		DefaultDataDir: dataDir,
	})

	hooks.RegisterAllHooks(pb)
	hooks.RegisterOrderHooks(pb)
	hooks.RegisterCompanyHooks(pb)
	hooks.RegisterCustomerNumberHook(pb)
	hooks.RegisterProductNameSortHook(pb)
	hooks.RegisterProductSearchTextHook(pb)

	app := NewApp(pb)

	go startPocketBaseNoCobra(pb, assets)

	waitForPocketBase()

	if err := backend.StartMDNS(appPort, serviceName); err != nil {
		log.Println("mDNS error:", err)
	}

	wails.Run(&options.App{
		Title: "Pocket App",
		// 1440 laisse au WebView plus que le breakpoint xl (1280 px), même une
		// fois les bordures Windows retirées. Le catalogue démarre ainsi avec son
		// explorateur catégories / marques / fournisseurs à gauche du tableau.
		Width:  1440,
		Height: 800,
		AssetServer: &assetserver.Options{
			Assets:  assets,
			Handler: NewAPIProxy("http://127.0.0.1:8090"),
		},
		BackgroundColour: &options.RGBA{R: 255, G: 255, B: 255, A: 1},
		// Les erreurs de Wails — dont le plantage du moteur WebView2 — partaient
		// sur stdout, que l'exécutable fenêtré n'a pas. Elles vont désormais à
		// côté de debug.log (15 décembre 2026).
		Logger:             logger.NewFileLogger(filepath.Join(logDir, "wails.log")),
		LogLevelProduction: logger.ERROR,
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		Bind:             []interface{}{app},
		Windows: &windows.Options{
			WebviewIsTransparent: false,
			WindowIsTranslucent:  false,
		},
	})

	backend.StopMDNS()
}

func startPocketBaseNoCobra(pb *pocketbase.PocketBase, embeddedAssets embed.FS) {
	log.Println("Starting PocketBase bootstrap...")

	if err := pb.Bootstrap(); err != nil {
		log.Println("Bootstrap ERROR:", err)
		return
	}
	log.Println("Bootstrap OK, DataDir:", pb.DataDir())

	logSmtpStatus(pb)

	if err := migrations.RunMigrations(pb); err != nil {
		log.Println("Migrations ERROR:", err)
	}

	distFS, err := fs.Sub(embeddedAssets, "dist")
	if err != nil {
		log.Println("fs.Sub error:", err)
		return
	}

	pb.OnBeforeServe().Add(func(e *core.ServeEvent) error {
		log.Println("OnBeforeServe called")

		migrations.MigrateAuditLogsAddTicketEntityType(pb)

		if err := hashpkg.RunFullChainMigration(pb); err != nil {
			log.Println("Hash migration ERROR:", err)
		}
		if err := hashpkg.RunTicketsMigration(pb, false); err != nil {
			log.Println("Tickets migration ERROR:", err)
		}

		// ── Routes API ────────────────────────────────────────────────────
		e.Router.GET("/api/health", func(c echo.Context) error {
			return c.JSON(200, map[string]string{"status": "ok"})
		})

		e.Router.GET("/api/network/info", func(c echo.Context) error {
			ip := backend.GetLocalIP()
			return c.JSON(200, map[string]interface{}{
				"ip":   ip,
				"port": appPort,
				"url":  "http://" + ip + ":8090",
			})
		})

		routes.RegisterSetupRoutes(pb, e.Router)
		routes.RegisterSmtpSettingsRoutes(pb, e.Router)
		routes.RegisterQuoteEmailRoutes(pb, e.Router)
		routes.RegisterInvoiceEmailRoutes(pb, e.Router)
		routes.RegisterCashRoutes(pb, e.Router)
		routes.RegisterJournalRoutes(pb, e.Router)
		routes.RegisterJournalEspecesRoutes(pb, e.Router)
		routes.RegisterInvoiceRefundRoutes(pb, e.Router)
		routes.RegisterPosRoutes(pb, e.Router)
		routes.RegisterGiftCardRoutes(pb, e.Router)
		routes.RegisterPosPrintRoutes(pb, e.Router)
		routes.RegisterLabelPrintRoutes(pb, e.Router)
		routes.RegisterScannerRoutes(pb, e.Router)
		routes.RegisterDisplayRoutes(pb, e.Router)
		routes.RegisterCompanyManagementRoutes(pb, e.Router)
		routes.RegisterUserManagementRoutes(pb, e.Router)
		routes.RegisterPaymentMethodsRoutes(pb, e.Router)
		routes.RegisterSecretsRoutes(pb, e.Router)
		routes.RegisterCreditsRoutes(pb, e.Router)
		routes.RegisterSitePublishRoutes(pb, e.Router)
		routes.RegisterSiteCatalogRoutes(pb, e.Router)
		routes.RegisterSiteWebStatsRoutes(pb, e.Router)
		routes.RegisterSiteImagesRoutes(pb, e.Router)
		routes.RegisterGeminiRoutes(pb, e.Router)
		routes.RegisterDetourageRoutes(pb, e.Router)
		routes.RegisterRetoucheRoutes(pb, e.Router)
		routes.RegisterPhotosRoutes(pb, e.Router)
		routes.RegisterFacebookRoutes(pb, e.Router)
		routes.RegisterPostFacebookRoutes(pb, e.Router)
		routes.RegisterAssistantCatalogueRoutes(pb, e.Router)
		routes.InitSecretManager(pb)
		routes.RegisterDepositRoutes(pb, e.Router)
		routes.RegisterInvoicePayRoutes(pb, e.Router)
		routes.RegisterConsignmentEmailRoutes(pb, e.Router)
		routes.RegisterOrderEmailRoutes(pb, e.Router)
		routes.RegisterPresenceRoutes(pb, e.Router)
		routes.RegisterSSERoutes(pb, e.Router) // ← AJOUT SSE
		routes.RegisterStockRoutes(pb, e.Router)
		routes.RegisterCatalogCountsRoutes(pb, e.Router)
		routes.RegisterStockStatisticsRoutes(pb, e.Router)
		routes.RegisterStockStatisticsDetailRoutes(pb, e.Router)
		routes.RegisterCatalogHealthRoutes(pb, e.Router)
		routes.RegisterProductDuplicatesRoutes(pb, e.Router)
		routes.RegisterProductBarcodeRoutes(pb, e.Router)
		routes.RegisterProductImageRoutes(pb, e.Router)
		routes.RegisterJourRoutes(pb, e.Router)
		routes.RegisterPolicesRoutes(pb, e.Router)

		// Une promo dont la date de fin est passée repasse seule en « Plein
		// tarif ». La caisse et le site n'en dépendent pas — ils lisent la
		// période eux-mêmes — : la tâche range la fiche, rien de plus.
		promo.DemarrerExpiration(pb)

		// Cartes cadeaux : expiration et rappel un mois avant la fin, par le
		// SMTP de PocketBase (frontend/modules/cash/PocketCash-docs/
		// 09-cartes-cadeaux.md, §8).
		giftcards.DemarrerTache(pb)

		// ── Sauvegarde distante ─────────────────────────────────────────────
		//
		// Le planificateur est construit ICI, dans le hook de démarrage du
		// serveur, et pas dans main() : il lit ses réglages par le
		// SecretManager, qui a besoin d'une base ouverte. Construit trop tôt,
		// il ne trouverait aucun réglage et se croirait non configuré.
		//
		// Une seule instance, partagée entre la boucle de fond et les routes :
		// c'est elle qui porte le verrou « une seule sauvegarde à la fois ».
		planificateurSauvegarde := backup.NouveauPlanificateur(pb, appVersion)
		routes.RegisterBackupRoutes(pb, e.Router, planificateurSauvegarde)
		planificateurSauvegarde.Demarrer()

		// Et une sauvegarde après chaque rapport Z. Le Z est le seul instant
		// où l'on SAIT qu'une journée est finie : la sauvegarde qui le suit
		// capture une journée entière, pas un instant choisi par une horloge.
		// Complément de la sauvegarde périodique, jamais son remplacement — un
		// poste dont la journée n'est jamais clôturée doit rester sauvegardé.
		planificateurSauvegarde.SurRapportZ(pb)

		// SPA handler (doit rester en dernier)
		e.Router.GET("/*", StaticSPAHandler(distFS))

		return nil
	})

	log.Println("Starting HTTP server on 0.0.0.0:8090...")
	_, err = apis.Serve(pb, apis.ServeConfig{
		HttpAddr:        "0.0.0.0:8090",
		ShowStartBanner: false,
	})
	if err != nil {
		log.Println("Serve ERROR:", err)
	}
}

func logSmtpStatus(pb *pocketbase.PocketBase) {
	settings := pb.Settings()
	if settings.Smtp.Enabled && settings.Smtp.Host != "" {
		log.Printf("SMTP configured: %s:%d (user: %s)",
			settings.Smtp.Host,
			settings.Smtp.Port,
			settings.Smtp.Username)
	} else {
		log.Println("SMTP not configured - configure via Settings in the app")
	}
}

func StaticSPAHandler(fsys fs.FS) echo.HandlerFunc {
	fileServer := http.FileServer(http.FS(fsys))

	return func(c echo.Context) error {
		path := c.Request().URL.Path
		if path == "/" {
			path = "/index.html"
		}

		f, err := fsys.Open(path[1:])
		if err != nil {
			f, err = fsys.Open("index.html")
			if err != nil {
				return c.String(404, "Not found")
			}
			f.Close()
			c.Request().URL.Path = "/index.html"
		} else {
			f.Close()
		}

		fileServer.ServeHTTP(c.Response(), c.Request())
		return nil
	}
}

func waitForPocketBase() {
	for i := 0; i < 50; i++ {
		resp, err := http.Get("http://127.0.0.1:8090/api/health")
		if err == nil {
			resp.Body.Close()
			log.Println("PocketBase ready!")
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	log.Println("PocketBase timeout!")
}
