// backend/giftcards/cartes_test.go
// Gardiens du solde d'une carte cadeau (09-cartes-cadeaux.md, §3 et §4).
package giftcards

import (
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/daos"
	pbmigrations "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/models"
	"github.com/pocketbase/pocketbase/models/schema"
	"github.com/pocketbase/pocketbase/tools/migrate"

	"pocket-react/backend/migrations"
)

// ── Le code ────────────────────────────────────────────────────────────────

func TestCodeAllerRetour(t *testing.T) {
	for i := 0; i < 200; i++ {
		code, err := Generer()
		if err != nil {
			t.Fatal(err)
		}
		for _, saisie := range []string{
			code,
			strings.ToLower(code),
			Afficher(code),
			Contenu(code),
			" " + strings.ToLower(Afficher(code)) + " ",
		} {
			got, err := Normaliser(saisie)
			if err != nil || got != code {
				t.Fatalf("Normaliser(%q) = %q, %v ; attendu %q", saisie, got, err, code)
			}
		}
	}
}

func TestCodeCorrigeLesLettresConfondues(t *testing.T) {
	// Un code dont l'aléa porte 0 et 1, saisi avec O, I et L.
	corps := "0001AB1CDEF0"
	code := corps + string(alphabet[controle(corps)])
	saisie := strings.ReplaceAll(code, "0", "O")
	saisie = strings.Replace(saisie, "1", "L", 1)
	saisie = strings.ReplaceAll(saisie, "1", "i")
	if got, err := Normaliser(saisie); err != nil || got != code {
		t.Fatalf("Normaliser(%q) = %q, %v ; attendu %q", saisie, got, err, code)
	}
}

// Une faute sur UN caractère, quel qu'il soit, est toujours détectée.
func TestCodeDetecteToutCaractereFaux(t *testing.T) {
	code, _ := Generer()
	for i := 0; i < LongueurCode; i++ {
		for j := 0; j < len(alphabet); j++ {
			if alphabet[j] == code[i] {
				continue
			}
			faux := code[:i] + string(alphabet[j]) + code[i+1:]
			if _, err := Normaliser(faux); err == nil {
				t.Fatalf("%q accepté alors que %q est le vrai code", faux, code)
			}
		}
	}
}

func TestCodeRefuseLesFormesEtrangeres(t *testing.T) {
	for _, s := range []string{"", "AXE", "123", "AXE-0000-0000-0000", "UUUUUUUUUUUUU"} {
		if _, err := Normaliser(s); err == nil {
			t.Errorf("Normaliser(%q) accepté", s)
		}
	}
}

func TestMasquerNeLaissePasLeCode(t *testing.T) {
	code, _ := Generer()
	m := Masquer(code)
	if _, err := Normaliser(m); err == nil {
		t.Fatalf("le code masqué %q est encore utilisable", m)
	}
	if !strings.HasSuffix(m, code[8:12]+"-"+code[12:]) {
		t.Fatalf("Masquer(%q) = %q : la fin doit rester lisible", code, m)
	}
}

func TestEcheanceParDefaut(t *testing.T) {
	cas := map[string]string{
		"2026-12-08": "2027-12-07",
		"2026-01-01": "2026-12-31",
		"2028-02-29": "2029-02-28",
	}
	for jour, attendu := range cas {
		if got, _ := EcheanceParDefaut(jour); got != attendu {
			t.Errorf("EcheanceParDefaut(%s) = %s, attendu %s", jour, got, attendu)
		}
	}
}

// ── Le banc PocketBase ───────────────────────────────────────────────────────

func banc(t *testing.T) (*pocketbase.PocketBase, string) {
	t.Helper()
	app := pocketbase.NewWithConfig(pocketbase.Config{DefaultDataDir: t.TempDir()})
	if err := app.Bootstrap(); err != nil {
		t.Fatalf("bootstrap: %v", err)
	}
	t.Cleanup(func() { app.ResetBootstrapState() })
	runner, err := migrate.NewRunner(app.DB(), pbmigrations.AppMigrations)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := runner.Up(); err != nil {
		t.Fatal(err)
	}
	for _, nom := range []string{"companies", "customers", "invoices"} {
		col := &models.Collection{Name: nom, Type: models.CollectionTypeBase}
		col.Schema = schema.NewSchema(&schema.SchemaField{Name: "name", Type: schema.FieldTypeText})
		if err := app.Dao().SaveCollection(col); err != nil {
			t.Fatal(err)
		}
	}
	if err := migrations.EnsureGiftCardsCollections(app); err != nil {
		t.Fatalf("migration: %v", err)
	}
	for _, m := range []func(*pocketbase.PocketBase) error{
		migrations.AddSellerNameToGiftCards, migrations.AddEmailStateToGiftCards,
		migrations.AddGiftCardOptions,
	} {
		if err := m(app); err != nil {
			t.Fatalf("migration: %v", err)
		}
	}
	col, _ := app.Dao().FindCollectionByNameOrId("companies")
	societe := models.NewRecord(col)
	societe.Set("name", "Magasin")
	if err := app.Dao().SaveRecord(societe); err != nil {
		t.Fatal(err)
	}
	return app, societe.Id
}

func emettre(t *testing.T, app *pocketbase.PocketBase, societe string, montant float64) *models.Record {
	t.Helper()
	var carte *models.Record
	err := app.Dao().RunInTransaction(func(tx *daos.Dao) error {
		var err error
		carte, err = Emettre(tx, Emission{
			OwnerCompany: societe, Montant: montant, Jour: "2026-12-08", Origine: "vente",
		})
		return err
	})
	if err != nil {
		t.Fatalf("émission: %v", err)
	}
	return carte
}

func codeRefus(err error) string {
	if e, ok := EstErreur(err); ok {
		return e.Code
	}
	if err == nil {
		return ""
	}
	return "erreur:" + err.Error()
}

// sommeDesMouvements vérifie l'invariant du journal et rend le solde relu.
func sommeDesMouvements(t *testing.T, app *pocketbase.PocketBase, carteID string) float64 {
	t.Helper()
	carte, err := app.Dao().FindRecordById("gift_cards", carteID)
	if err != nil {
		t.Fatal(err)
	}
	mvts, err := app.Dao().FindRecordsByFilter("gift_card_movements", "gift_card = {:c}", "created", 0, 0,
		map[string]any{"c": carteID})
	if err != nil {
		t.Fatal(err)
	}
	somme := 0.0
	for _, m := range mvts {
		somme += m.GetFloat("amount")
	}
	if arrondi(somme) != arrondi(carte.GetFloat("balance")) {
		t.Fatalf("journal = %.2f €, solde = %.2f € : le solde n'est plus la somme des mouvements",
			somme, carte.GetFloat("balance"))
	}
	return carte.GetFloat("balance")
}

// ── Les règles ───────────────────────────────────────────────────────────────

func TestEmissionBornes(t *testing.T) {
	app, societe := banc(t)
	for _, m := range []float64{0, 4.99, 500.01} {
		_, err := Emettre(app.Dao(), Emission{OwnerCompany: societe, Montant: m, Jour: "2026-12-08", Origine: "vente"})
		if codeRefus(err) != "montant_hors_bornes" {
			t.Errorf("montant %.2f : %v", m, err)
		}
	}
	carte := emettre(t, app, societe, 50)
	if carte.GetString("expires_on") != "2027-12-07" || carte.GetString("status") != StatutActive {
		t.Fatalf("carte émise : fin %s, statut %s", carte.GetString("expires_on"), carte.GetString("status"))
	}
	if sommeDesMouvements(t, app, carte.Id) != 50 {
		t.Fatal("solde initial faux")
	}
}

func TestDebitEtRefus(t *testing.T) {
	app, societe := banc(t)
	carte := emettre(t, app, societe, 50)
	code := carte.GetString("code")
	dao := app.Dao()

	if _, err := Debiter(dao, societe, Afficher(code), 30, "", "", "2026-12-10"); err != nil {
		t.Fatalf("débit : %v", err)
	}
	_, err := Debiter(dao, societe, code, 25, "", "", "2026-12-10")
	if e, ok := EstErreur(err); !ok || e.Code != "solde_insuffisant" || e.Solde != 20 {
		t.Fatalf("attendu solde_insuffisant avec 20 € restants, reçu %v", err)
	}
	if codeRefus(func() error { _, err := Debiter(dao, "autre-societe", code, 1, "", "", "2026-12-10"); return err }()) != "carte_inconnue" {
		t.Fatal("une carte se lit hors de son entreprise")
	}
	// Le jour de l'échéance est inclus, le lendemain non.
	if _, err := Debiter(dao, societe, code, 5, "", "", "2027-12-07"); err != nil {
		t.Fatalf("débit le dernier jour : %v", err)
	}
	if codeRefus(func() error { _, err := Debiter(dao, societe, code, 5, "", "", "2027-12-08"); return err }()) != "carte_expiree" {
		t.Fatal("débit accepté après l'échéance")
	}
	carte, _ = Debiter(dao, societe, code, 15, "", "", "2026-12-11")
	if carte.GetString("status") != StatutEpuisee {
		t.Fatalf("carte à zéro en statut %s", carte.GetString("status"))
	}
	if codeRefus(func() error { _, err := Debiter(dao, societe, code, 1, "", "", "2026-12-11"); return err }()) != "carte_epuisee" {
		t.Fatal("débit accepté sur une carte épuisée")
	}
	carte, err = Recrediter(dao, carte.Id, 10, "", "")
	if err != nil || carte.GetString("status") != StatutActive {
		t.Fatalf("recrédit : %v, statut %s", err, carte.GetString("status"))
	}
	if sommeDesMouvements(t, app, carte.Id) != 10 {
		t.Fatal("solde après recrédit faux")
	}
	if _, err := Annuler(dao, carte.Id, "perdue", ""); err != nil {
		t.Fatal(err)
	}
	if codeRefus(func() error { _, err := Debiter(dao, societe, code, 1, "", "", "2026-12-11"); return err }()) != "carte_annulee" {
		t.Fatal("débit accepté sur une carte annulée")
	}
	if sommeDesMouvements(t, app, carte.Id) != 0 {
		t.Fatal("une carte annulée garde un solde")
	}
}

func TestProlongationRendUtilisable(t *testing.T) {
	app, societe := banc(t)
	carte := emettre(t, app, societe, 20)
	dao := app.Dao()
	if _, err := Prolonger(dao, carte.Id, "2028-06-30", "", "", "2028-01-10"); codeRefus(err) != "motif_absent" {
		t.Fatalf("prolongation sans motif : %v", err)
	}
	if _, err := Prolonger(dao, carte.Id, "2028-06-30", "geste commercial", "", "2028-01-10"); err != nil {
		t.Fatal(err)
	}
	if _, err := Debiter(dao, societe, carte.GetString("code"), 5, "", "", "2028-01-10"); err != nil {
		t.Fatalf("débit après prolongation : %v", err)
	}
	sommeDesMouvements(t, app, carte.Id)
}

// Deux postes qui débitent la même carte en même temps ne s'écrasent pas :
// sur une carte de 100 €, vingt débits de 10 € en donnent dix, pas plus.
func TestDebitsConcurrentsNeSEcrasentPas(t *testing.T) {
	app, societe := banc(t)
	carte := emettre(t, app, societe, 100)
	code := carte.GetString("code")

	var reussis, refuses int32
	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			err := app.Dao().RunInTransaction(func(tx *daos.Dao) error {
				_, err := Debiter(tx, societe, code, 10, "", "", "2026-12-10")
				return err
			})
			switch codeRefus(err) {
			case "":
				atomic.AddInt32(&reussis, 1)
			case "solde_insuffisant", "carte_epuisee":
				atomic.AddInt32(&refuses, 1)
			default:
				t.Errorf("débit : %v", err)
			}
		}()
	}
	wg.Wait()

	if reussis != 10 || refuses != 10 {
		t.Fatalf("%d débits passés et %d refusés, attendu 10 et 10", reussis, refuses)
	}
	if solde := sommeDesMouvements(t, app, carte.Id); solde != 0 {
		t.Fatalf("solde final %.2f €, attendu 0", solde)
	}
}
