// backend/giftcards/emails_test.go
// Gardiens des e-mails et de la tâche des cartes (09-cartes-cadeaux.md, §8).
package giftcards

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/models"
)

type boite struct{ recus []Message }

func (b *boite) envoyer(m Message) error { b.recus = append(b.recus, m); return nil }

func enPanne(Message) error { return errors.New("serveur injoignable") }

func carteAvecEmail(t *testing.T, app *pocketbase.PocketBase, societe string, montant float64) *models.Record {
	t.Helper()
	carte := emettre(t, app, societe, montant)
	carte.Set("buyer_email", "client@exemple.fr")
	if err := app.Dao().SaveRecord(carte); err != nil {
		t.Fatal(err)
	}
	return carte
}

// Le code complet part dans l'e-mail de VENTE, et dans lui seul (décision du
// propriétaire) : relevé et rappel le masquent — une carte est au porteur.
func TestEmailMasqueLeCode(t *testing.T) {
	app, societe := banc(t)
	carte := carteAvecEmail(t, app, societe, 50)
	var b boite
	for _, nature := range []string{MailVente, MailReleve, MailRappel} {
		if err := Envoyer(app.Dao(), carte.Id, nature, b.envoyer); err != nil {
			t.Fatalf("%s : %v", nature, err)
		}
	}
	code := carte.GetString("code")
	if !strings.Contains(b.recus[0].HTML, Afficher(code)) {
		t.Fatal("l'e-mail de vente ne donne pas le code complet")
	}
	for _, m := range b.recus[1:] {
		if strings.Contains(m.HTML, code) || strings.Contains(m.HTML, Afficher(code)) ||
			strings.Contains(m.Sujet, code) {
			t.Fatalf("le code complet part dans l'e-mail « %s »", m.Sujet)
		}
		if !strings.Contains(m.HTML, Masquer(code)) || m.A != "client@exemple.fr" {
			t.Fatalf("e-mail « %s » : code masqué absent ou mauvais destinataire", m.Sujet)
		}
	}
	if !strings.Contains(b.recus[1].HTML, "50,00 €") {
		t.Fatal("le relevé ne donne pas le solde")
	}
}

func TestEnvoiSansAdresseEtEchec(t *testing.T) {
	app, societe := banc(t)
	sans := emettre(t, app, societe, 20)
	var b boite
	if err := Envoyer(app.Dao(), sans.Id, MailVente, b.envoyer); err != nil || len(b.recus) != 0 {
		t.Fatalf("carte sans adresse : %v, %d envoi(s)", err, len(b.recus))
	}

	avec := carteAvecEmail(t, app, societe, 20)
	if err := Envoyer(app.Dao(), avec.Id, MailVente, enPanne); err == nil {
		t.Fatal("un échec d'envoi doit être rendu")
	}
	relue, _ := app.Dao().FindRecordById("gift_cards", avec.Id)
	if relue.GetString("last_email_error") == "" || relue.GetDateTime("last_email_at").IsZero() {
		t.Fatal("l'échec d'envoi n'est pas écrit sur la carte")
	}
	if err := Envoyer(app.Dao(), avec.Id, MailVente, b.envoyer); err != nil {
		t.Fatal(err)
	}
	relue, _ = app.Dao().FindRecordById("gift_cards", avec.Id)
	if relue.GetString("last_email_error") != "" {
		t.Fatal("un envoi réussi n'efface pas l'erreur précédente")
	}
}

// Carte émise le 2026-12-08, fin le 2027-12-07.
func TestTacheRappelPuisExpiration(t *testing.T) {
	app, societe := banc(t)
	carte := carteAvecEmail(t, app, societe, 50)
	maintenant := time.Date(2027, 11, 10, 9, 0, 0, 0, time.UTC)

	// Plus de 30 jours avant : rien.
	var b boite
	if _, n, _ := Passer(app.Dao(), "2027-11-01", maintenant, b.envoyer); n != 0 {
		t.Fatalf("%d rappel(s) à 36 jours de la fin", n)
	}
	// À 27 jours : un rappel, puis plus jamais.
	if _, n, err := Passer(app.Dao(), "2027-11-10", maintenant, b.envoyer); n != 1 || err != nil {
		t.Fatalf("rappel : %d, %v", n, err)
	}
	if _, n, _ := Passer(app.Dao(), "2027-11-11", maintenant, b.envoyer); n != 0 {
		t.Fatal("le rappel est reparti")
	}
	if len(b.recus) != 1 || !strings.Contains(b.recus[0].Sujet, "07/12/2027") {
		t.Fatalf("rappels reçus : %v", b.recus)
	}

	// Le jour de la fin, la carte vit encore ; le lendemain, elle expire et
	// son solde est ramené à zéro par un mouvement.
	if e, _, _ := Passer(app.Dao(), "2027-12-07", maintenant, b.envoyer); e != 0 {
		t.Fatal("carte expirée le jour même de sa fin")
	}
	if e, _, _ := Passer(app.Dao(), "2027-12-08", maintenant, b.envoyer); e != 1 {
		t.Fatal("carte non expirée le lendemain de sa fin")
	}
	relue, _ := app.Dao().FindRecordById("gift_cards", carte.Id)
	if relue.GetString("status") != StatutExpiree || sommeDesMouvements(t, app, carte.Id) != 0 {
		t.Fatalf("après expiration : statut %s, solde %.2f", relue.GetString("status"), relue.GetFloat("balance"))
	}
}

// Un rappel en échec n'est pas retenté avant le lendemain.
func TestRappelEnEchecRetenteUneFoisParJour(t *testing.T) {
	app, societe := banc(t)
	carteAvecEmail(t, app, societe, 30)
	envois := 0
	compteur := func(Message) error { envois++; return errors.New("panne") }
	premier := time.Now()
	Passer(app.Dao(), "2027-11-10", premier, compteur)
	Passer(app.Dao(), "2027-11-10", premier.Add(time.Hour), compteur)
	if envois != 1 {
		t.Fatalf("%d tentatives dans l'heure, attendu 1", envois)
	}
	Passer(app.Dao(), "2027-11-11", premier.Add(21*time.Hour), compteur)
	if envois != 2 {
		t.Fatalf("%d tentatives le lendemain, attendu 2", envois)
	}
}

// Un débit passé PENDANT l'envoi n'est pas écrasé par le solde lu avant :
// l'issue de l'e-mail s'écrit sur une carte relue.
func TestEnvoiNEcrasePasUnDebitConcurrent(t *testing.T) {
	app, societe := banc(t)
	carte := carteAvecEmail(t, app, societe, 50)
	pendantLEnvoi := func(Message) error {
		_, err := Debiter(app.Dao(), societe, carte.GetString("code"), 20, "", "", "2026-12-10")
		return err
	}
	if err := Envoyer(app.Dao(), carte.Id, MailReleve, pendantLEnvoi); err != nil {
		t.Fatal(err)
	}
	if solde := sommeDesMouvements(t, app, carte.Id); solde != 30 {
		t.Fatalf("solde %.2f après un débit de 20 pendant l'envoi, attendu 30", solde)
	}
}
