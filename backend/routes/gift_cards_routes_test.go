// backend/routes/gift_cards_routes_test.go
// Gardien de bout en bout : vendre une carte, payer un ticket avec, et un
// ticket que la carte refuse n'est PAS écrit (09-cartes-cadeaux.md, §5).
package routes

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/labstack/echo/v5"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	pbmigrations "github.com/pocketbase/pocketbase/migrations"
	"github.com/pocketbase/pocketbase/models"
	"github.com/pocketbase/pocketbase/tokens"
	"github.com/pocketbase/pocketbase/tools/migrate"

	appmigrations "pocket-react/backend/migrations"
)

type bancCartes struct {
	app     *pocketbase.PocketBase
	routeur *echo.Echo
	jeton   string
	societe string
	caisse  string
	client  string
}

func nouveauBancCartes(t *testing.T) *bancCartes {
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
	// Le VRAI schéma : toutes les migrations du dépôt.
	if err := appmigrations.RunMigrations(app); err != nil {
		t.Fatalf("migrations: %v", err)
	}

	creer := func(collection string, champs map[string]any) *models.Record {
		col, err := app.Dao().FindCollectionByNameOrId(collection)
		if err != nil {
			t.Fatalf("collection %s: %v", collection, err)
		}
		rec := models.NewRecord(col)
		for k, v := range champs {
			rec.Set(k, v)
		}
		if collection == "users" {
			_ = rec.SetPassword("motdepasse-de-test")
		}
		if err := app.Dao().SaveRecord(rec); err != nil {
			t.Fatalf("%s: %v", collection, err)
		}
		return rec
	}

	societe := creer("companies", map[string]any{"name": "Magasin"})
	vendeur := creer("users", map[string]any{"email": "vendeur@test.local", "username": "vendeur", "role": "user"})
	caisse := creer("cash_registers", map[string]any{"name": "Caisse 1", "owner_company": societe.Id, "is_active": true})
	client := creer("customers", map[string]any{"name": "Client comptoir", "owner_company": societe.Id})

	routeur, err := apis.InitApi(app)
	if err != nil {
		t.Fatal(err)
	}
	RegisterPosRoutes(app, routeur)
	RegisterGiftCardRoutes(app, routeur)
	RegisterCashRoutes(app, routeur)

	jeton, err := tokens.NewRecordAuthToken(app, vendeur)
	if err != nil {
		t.Fatal(err)
	}
	return &bancCartes{app: app, routeur: routeur, jeton: jeton,
		societe: societe.Id, caisse: caisse.Id, client: client.Id}
}

func (b *bancCartes) post(t *testing.T, chemin string, corps any) (int, map[string]any) {
	t.Helper()
	brut, _ := json.Marshal(corps)
	req := httptest.NewRequest(http.MethodPost, chemin, strings.NewReader(string(brut)))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", b.jeton)
	rec := httptest.NewRecorder()
	b.routeur.ServeHTTP(rec, req)
	var rep map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &rep)
	return rec.Code, rep
}

func (b *bancCartes) ticket(code string, total, parCarte float64) map[string]any {
	paiements := []map[string]any{{
		"method_code": "gift_card", "method_label": "Carte cadeau",
		"accounting_category": "gift_card", "amount": parCarte, "gift_card_code": code,
	}}
	if total > parCarte {
		paiements = append(paiements, map[string]any{
			"method_code": "card", "method_label": "Carte bancaire",
			"accounting_category": "card", "amount": total - parCarte,
		})
	}
	return map[string]any{
		"owner_company": b.societe, "cash_register": b.caisse, "customer_id": b.client,
		"items":    []map[string]any{{"name": "Médiator", "quantity": 1, "unit_price_ttc": total, "tva_rate": 20}},
		"payments": paiements,
	}
}

func (b *bancCartes) compter(t *testing.T, filtre string) int {
	t.Helper()
	recs, err := b.app.Dao().FindRecordsByFilter("invoices", filtre, "", 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	return len(recs)
}

func TestCarteCadeauDeBoutEnBout(t *testing.T) {
	b := nouveauBancCartes(t)

	// 1. Vendre une carte de 50 €, en espèces, 60 € reçus.
	statut, rep := b.post(t, "/api/gift-cards/sell", map[string]any{
		"owner_company": b.societe, "cash_register": b.caisse, "customer_id": b.client,
		"amount": 50,
		"payment": map[string]any{"method_code": "cash", "method_label": "Espèces",
			"accounting_category": "cash", "amount_received": 60},
	})
	if statut != http.StatusCreated {
		t.Fatalf("vente : %d %v", statut, rep)
	}
	carte := rep["card"].(map[string]any)
	code := carte["code_affiche"].(string)
	if carte["balance"].(float64) != 50 || rep["change"].(float64) != 10 {
		t.Fatalf("vente : solde %v, monnaie %v", carte["balance"], rep["change"])
	}
	// Le vendeur est gardé SUR la carte : la règle de `users` ne laisse pas
	// un collègue lire son compte.
	enCarte, err := b.app.Dao().FindRecordById("gift_cards", carte["id"].(string))
	if err != nil || enCarte.GetString("seller_name") != "vendeur@test.local" {
		t.Fatalf("vendeur gardé : %q (%v)", enCarte.GetString("seller_name"), err)
	}
	doc, err := b.app.Dao().FindRecordById("invoices", rep["document_id"].(string))
	if err != nil {
		t.Fatal(err)
	}
	if doc.GetString("invoice_type") != "gift_card_sale" || doc.GetBool("is_pos_ticket") ||
		doc.GetFloat("total_ht") != 0 || doc.GetFloat("total_tva") != 0 || doc.GetString("hash") == "" {
		t.Fatalf("document de vente mal formé : type %s, ticket %v, HT %v, TVA %v",
			doc.GetString("invoice_type"), doc.GetBool("is_pos_ticket"), doc.GetFloat("total_ht"), doc.GetFloat("total_tva"))
	}

	// 2. Un ticket de 30 € payé entièrement par la carte.
	statut, rep = b.post(t, "/api/pos/ticket", b.ticket(code, 30, 30))
	if statut != http.StatusCreated {
		t.Fatalf("ticket payé par carte : %d %v", statut, rep)
	}
	ticketCarte := rep["ticket"].(map[string]any)["id"].(string)

	// 2 bis. Le détail des paiements est GARDÉ sur le ticket. Jusqu'au
	//        8 décembre 2026, le champ n'existait pas au schéma et PocketBase
	//        l'ignorait sans erreur (migrations/invoices_payments.go).
	enregistre, err := b.app.Dao().FindRecordById("invoices", ticketCarte)
	if err != nil {
		t.Fatal(err)
	}
	var lignes []map[string]any
	if err := enregistre.UnmarshalJSONField("payments", &lignes); err != nil || len(lignes) != 1 ||
		lignes[0]["gift_card_code"] == "" || lignes[0]["amount"].(float64) != 30 ||
		lignes[0]["accounting_category"] != "gift_card" {
		t.Fatalf("détail des paiements perdu : %v (%v)", lignes, err)
	}

	// 3. Un ticket de 40 € dont 25 € par la carte : il n'en reste que 20.
	statut, rep = b.post(t, "/api/pos/ticket", b.ticket(code, 40, 25))
	if statut != http.StatusConflict || rep["code"] != "solde_insuffisant" || rep["solde"].(float64) != 20 {
		t.Fatalf("solde insuffisant attendu : %d %v", statut, rep)
	}
	if n := b.compter(t, "number ~ 'TIK-'"); n != 1 {
		t.Fatalf("%d tickets écrits, attendu 1 : un ticket refusé par la carte a été gardé", n)
	}

	// 4. Un code faux est refusé et aucun ticket n'est écrit. Depuis les
	//    numéros saisis (11 décembre 2026), un code PocketApp mal tapé peut se
	//    lire comme un numéro de carte imprimée : il est alors INCONNU, pas
	//    invalide. Une saisie impossible dans les deux formes reste invalide.
	statut, rep = b.post(t, "/api/pos/ticket", b.ticket("AXE-0000-0000-0000-1", 10, 10))
	if statut != http.StatusNotFound || rep["code"] != "carte_inconnue" {
		t.Fatalf("code inconnu attendu : %d %v", statut, rep)
	}
	statut, rep = b.post(t, "/api/pos/ticket", b.ticket("a/b", 10, 10))
	if statut != http.StatusBadRequest || rep["code"] != "code_invalide" {
		t.Fatalf("code invalide attendu : %d %v", statut, rep)
	}
	if n := b.compter(t, "number ~ 'TIK-'"); n != 1 {
		t.Fatalf("%d tickets écrits, attendu 1", n)
	}

	// 5. Une carte ne rend pas de monnaie.
	statut, rep = b.post(t, "/api/pos/ticket", b.ticket(code, 10, 15))
	if statut != http.StatusBadRequest || rep["code"] != "montant_invalide" {
		t.Fatalf("dépassement par carte attendu refusé : %d %v", statut, rep)
	}

	// 6. Le solde relu, et le journal qui le justifie.
	final, err := b.app.Dao().FindFirstRecordByData("gift_cards", "id", carte["id"])
	if err != nil {
		t.Fatal(err)
	}
	if final.GetFloat("balance") != 20 {
		t.Fatalf("solde final %.2f, attendu 20", final.GetFloat("balance"))
	}
	mvts, _ := b.app.Dao().FindRecordsByFilter("gift_card_movements", "gift_card = {:c}", "", 0, 0,
		map[string]any{"c": final.Id})
	if len(mvts) != 2 {
		t.Fatalf("%d mouvements, attendu 2 (émission, utilisation)", len(mvts))
	}

	// 7. Une carte ne se paie pas avec une carte.
	statut, rep = b.post(t, "/api/gift-cards/sell", map[string]any{
		"owner_company": b.societe, "cash_register": b.caisse, "customer_id": b.client, "amount": 20,
		"payment": map[string]any{"method_code": "gift_card", "method_label": "Carte cadeau",
			"accounting_category": "gift_card", "gift_card_code": code},
	})
	if statut != http.StatusBadRequest || rep["code"] != "moyen_refuse" {
		t.Fatalf("carte payée par carte : %d %v", statut, rep)
	}

	// 8. Un ticket payé en CB ne se rembourse pas sur une carte — et l'avoir
	//    refusé n'est pas écrit.
	ticketCBCorps := b.ticket(code, 12, 0)
	ticketCBCorps["payments"] = []map[string]any{{"method_code": "card", "method_label": "Carte bancaire",
		"accounting_category": "card", "amount": 12}}
	statut, rep = b.post(t, "/api/pos/ticket", ticketCBCorps)
	if statut != http.StatusCreated {
		t.Fatalf("ticket CB : %d %v", statut, rep)
	}
	ticketCB := rep["ticket"].(map[string]any)["id"].(string)
	statut, rep = b.post(t, "/api/pos/refund", map[string]any{
		"original_ticket_id": ticketCB, "refund_type": "full", "reason": "essai",
		"recredit_gift_card": true,
	})
	if statut != http.StatusConflict || rep["code"] != "recredit_impossible" {
		t.Fatalf("recrédit d'un ticket CB : %d %v", statut, rep)
	}
	if n := b.compter(t, "invoice_type = 'credit_note'"); n != 0 {
		t.Fatalf("%d avoirs écrits alors que le recrédit a été refusé", n)
	}

	// 9. L'avoir du ticket de 30 € payé par carte rend 30 € à la carte.
	statut, rep = b.post(t, "/api/pos/refund", map[string]any{
		"original_ticket_id": ticketCarte, "refund_type": "full", "reason": "retour",
		"recredit_gift_card": true,
	})
	if statut != http.StatusCreated {
		t.Fatalf("avoir recrédité : %d %v", statut, rep)
	}
	avoir := rep["credit_note"].(map[string]any)
	if avoir["refund_method"] != "autre" || avoir["payment_method_label"] != "Carte cadeau" {
		t.Fatalf("avoir : moyen %v, libellé %v", avoir["refund_method"], avoir["payment_method_label"])
	}
	final, _ = b.app.Dao().FindRecordById("gift_cards", final.Id)
	if final.GetFloat("balance") != 50 {
		t.Fatalf("solde après recrédit %.2f, attendu 50", final.GetFloat("balance"))
	}
	// 9 bis. Le filtre de recherche de la page /connect/gift-cards
	//        (useCartesCadeaux, frontend/lib/queries/gift-cards.ts) est
	//        accepté et retrouve la carte par un morceau de son code.
	trouvees, err := b.app.Dao().FindRecordsByFilter("gift_cards",
		"owner_company = {:societe} && status = 'active' && expires_on >= {:jour} && "+
			"(code ~ {:code} || customer.name ~ {:texte} || buyer_email ~ {:texte} || note ~ {:texte})",
		"-created", 200, 0,
		map[string]any{"societe": b.societe, "jour": "2026-01-01", "code": final.GetString("code")[:6], "texte": "x"})
	if err != nil || len(trouvees) != 1 {
		t.Fatalf("filtre de la page : %d cartes, %v", len(trouvees), err)
	}

	// 9 ter. Vendue depuis Connect, SANS caisse : la vente se range dans la
	//        session du jour de la caisse du magasin.
	statut, rep = b.post(t, "/api/gift-cards/sell", map[string]any{
		"owner_company": b.societe, "customer_id": b.client, "amount": 20,
		"payment": map[string]any{"method_code": "card", "method_label": "Carte bancaire",
			"accounting_category": "card"},
	})
	if statut != http.StatusCreated {
		t.Fatalf("vente sans caisse : %d %v", statut, rep)
	}
	sansCaisse, _ := b.app.Dao().FindRecordById("invoices", rep["document_id"].(string))
	if sansCaisse.GetString("cash_register") != b.caisse || sansCaisse.GetString("session") == "" {
		t.Fatalf("vente sans caisse rangée sur %q, session %q",
			sansCaisse.GetString("cash_register"), sansCaisse.GetString("session"))
	}

	// 10. L'encours relu par le serveur : deux cartes actives, 50 € et 20 €.
	req := httptest.NewRequest(http.MethodGet, "/api/gift-cards/summary?owner_company="+b.societe, nil)
	req.Header.Set("Authorization", b.jeton)
	enr := httptest.NewRecorder()
	b.routeur.ServeHTTP(enr, req)
	var encours map[string]any
	_ = json.Unmarshal(enr.Body.Bytes(), &encours)
	if enr.Code != http.StatusOK || encours["encours"].(float64) != 70 || encours["actives"].(float64) != 2 {
		t.Fatalf("encours : %d %v", enr.Code, encours)
	}

	// 11. Une carte déjà imprimée, associée à un client, non sécable : le
	//     document d'encaissement porte le client, la carte garde SON numéro,
	//     et son unique usage abandonne le reste.
	statut, rep = b.post(t, "/api/gift-cards/sell", map[string]any{
		"owner_company": b.societe, "cash_register": b.caisse, "customer_id": "inexistant",
		"card_customer_id": b.client, "card_code": "CARTE-0042", "single_use": true, "amount": 25,
		"payment": map[string]any{"method_code": "card", "method_label": "Carte bancaire",
			"accounting_category": "card"},
	})
	if statut != http.StatusCreated {
		t.Fatalf("vente avec options : %d %v", statut, rep)
	}
	imprimee := rep["card"].(map[string]any)
	if imprimee["code_affiche"] != "CARTE0042" || imprimee["single_use"] != true || imprimee["code_source"] != "saisi" {
		t.Fatalf("carte imprimée : %v", imprimee)
	}
	docOptions, _ := b.app.Dao().FindRecordById("invoices", rep["document_id"].(string))
	carteOptions, _ := b.app.Dao().FindRecordById("gift_cards", imprimee["id"].(string))
	if docOptions.GetString("customer") != b.client || carteOptions.GetString("customer") != b.client {
		t.Fatalf("client : document %q, carte %q", docOptions.GetString("customer"), carteOptions.GetString("customer"))
	}
	if statut, rep = b.post(t, "/api/pos/ticket", b.ticket("carte-0042", 10, 10)); statut != http.StatusCreated {
		t.Fatalf("ticket payé par la carte imprimée : %d %v", statut, rep)
	}
	carteOptions, _ = b.app.Dao().FindRecordById("gift_cards", imprimee["id"].(string))
	if carteOptions.GetFloat("balance") != 0 || carteOptions.GetString("status") != "epuisee" {
		t.Fatalf("carte non sécable après usage : %.2f, %s",
			carteOptions.GetFloat("balance"), carteOptions.GetString("status"))
	}
	// Un client d'une autre entreprise, ou inconnu, est refusé.
	statut, rep = b.post(t, "/api/gift-cards/sell", map[string]any{
		"owner_company": b.societe, "customer_id": b.client, "card_customer_id": "inconnu", "amount": 25,
		"payment": map[string]any{"method_code": "card", "method_label": "Carte bancaire",
			"accounting_category": "card"},
	})
	if statut != http.StatusBadRequest || rep["code"] != "client_inconnu" {
		t.Fatalf("client inconnu : %d %v", statut, rep)
	}
}
