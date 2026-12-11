// backend/giftcards/options_test.go
// Gardiens des options du 11 décembre 2026 : numéro saisi, carte non sécable.
package giftcards

import (
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/models"
)

func TestNumeroSaisi(t *testing.T) {
	app, societe := banc(t)
	dao := app.Dao()
	emettreSaisi := func(numero string) (*models.Record, error) {
		return Emettre(dao, Emission{
			OwnerCompany: societe, Montant: 30, Jour: "2026-12-11", Origine: "vente",
			CodeSaisi: numero,
		})
	}

	carte, err := emettreSaisi("0001 234")
	if err != nil {
		t.Fatal(err)
	}
	if carte.GetString("code") != "0001234" || carte.GetString("code_source") != SourceSaisi {
		t.Fatalf("numéro stocké %q, source %q", carte.GetString("code"), carte.GetString("code_source"))
	}
	// Retrouvé au scan, avec ou sans espaces et tirets.
	for _, saisie := range []string{"0001234", "0001-234", " 0001 234 "} {
		if trouvee, err := Trouver(dao, societe, saisie); err != nil || trouvee.Id != carte.Id {
			t.Fatalf("Trouver(%q) : %v", saisie, err)
		}
	}
	// Un code PocketApp se retrouve toujours.
	generee := emettre(t, app, societe, 20)
	if trouvee, err := Trouver(dao, societe, Afficher(generee.GetString("code"))); err != nil || trouvee.Id != generee.Id {
		t.Fatalf("code généré non retrouvé : %v", err)
	}
	// Refus.
	if _, err := emettreSaisi("0001-234"); codeRefus(err) != "numero_deja_utilise" {
		t.Fatalf("doublon : %v", err)
	}
	if _, err := emettreSaisi("ab"); codeRefus(err) != "numero_invalide" {
		t.Fatalf("trop court : %v", err)
	}
	if _, err := emettreSaisi("12/34"); codeRefus(err) != "numero_invalide" {
		t.Fatalf("caractère interdit : %v", err)
	}
	if _, err := emettreSaisi(Afficher(generee.GetString("code"))); codeRefus(err) != "numero_ambigu" {
		t.Fatalf("numéro ayant la forme d'un code PocketApp : %v", err)
	}
	// Affichage, code-barres, masque.
	if AfficherCarte("0001234", SourceSaisi) != "0001234" ||
		ContenuCarte("0001234", SourceSaisi) != "0001234" ||
		MasquerCarte("0001234", SourceSaisi) != "••••1234" ||
		strings.Contains(MasquerCarte("0001234", SourceSaisi), "0001234") {
		t.Fatal("forme d'un numéro saisi")
	}
}

// Une carte non sécable ne sert qu'une fois : le reste est abandonné.
func TestCarteNonSecable(t *testing.T) {
	app, societe := banc(t)
	dao := app.Dao()
	carte, err := Emettre(dao, Emission{
		OwnerCompany: societe, Montant: 50, Jour: "2026-12-11", Origine: "vente", NonSecable: true,
	})
	if err != nil || !carte.GetBool("single_use") {
		t.Fatalf("émission : %v", err)
	}
	carte, err = Debiter(dao, societe, carte.GetString("code"), 30, "", "", "2026-12-12")
	if err != nil {
		t.Fatal(err)
	}
	if carte.GetFloat("balance") != 0 || carte.GetString("status") != StatutEpuisee {
		t.Fatalf("après usage : solde %.2f, statut %s", carte.GetFloat("balance"), carte.GetString("status"))
	}
	mvts, _ := dao.FindRecordsByFilter("gift_card_movements", "gift_card = {:c}", "created", 0, 0,
		map[string]any{"c": carte.Id})
	if len(mvts) != 3 || mvts[2].GetString("kind") != "abandon" || mvts[2].GetFloat("amount") != -20 {
		t.Fatalf("journal : %d mouvements", len(mvts))
	}
	sommeDesMouvements(t, app, carte.Id)
	if _, err := Debiter(dao, societe, carte.GetString("code"), 1, "", "", "2026-12-12"); codeRefus(err) != "carte_epuisee" {
		t.Fatalf("second usage : %v", err)
	}

	// Une carte sécable garde son reste.
	secable := emettre(t, app, societe, 50)
	secable, _ = Debiter(dao, societe, secable.GetString("code"), 30, "", "", "2026-12-12")
	if secable.GetFloat("balance") != 20 {
		t.Fatalf("carte sécable : solde %.2f, attendu 20", secable.GetFloat("balance"))
	}
}
