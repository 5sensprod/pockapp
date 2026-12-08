// backend/reports/z_cartes_test.go
//
// Gardiens du contrat schema_version 9 — les cartes cadeaux dans le Z
// (z_cartes.go). Une journée complète, au centime :
//
//	vente d'une carte de 50 € en espèces ............ ligne 5, encaissé +50
//	ticket T1, 30 € payé ENTIÈREMENT par la carte ... ligne 1, encaissé  0
//	ticket T2, 40 € dont 15 € par la carte, 25 € CB . ligne 1, encaissé +25
//	avoir de T1, 30 € RECRÉDITÉS sur la carte ....... ligne 4, encaissé  0
//
// L'argent réellement entré ce jour-là : 50 € d'espèces + 25 € de CB = 75 €.
package reports

import (
	"testing"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/models"
	"github.com/pocketbase/pocketbase/models/schema"
	"github.com/pocketbase/pocketbase/tools/types"
)

// journalDesCartes crée `gift_card_movements` avec une VRAIE relation vers
// `invoices` : le Z la traverse (`invoice.session`).
func journalDesCartes(t *testing.T, app *pocketbase.PocketBase) {
	t.Helper()
	invoices, err := app.Dao().FindCollectionByNameOrId("invoices")
	if err != nil {
		t.Fatal(err)
	}
	col := &models.Collection{Name: "gift_card_movements", Type: models.CollectionTypeBase}
	col.Schema = schema.NewSchema(
		&schema.SchemaField{Name: "gift_card", Type: schema.FieldTypeText},
		&schema.SchemaField{Name: "kind", Type: schema.FieldTypeText},
		&schema.SchemaField{Name: "amount", Type: schema.FieldTypeNumber},
		&schema.SchemaField{
			Name: "invoice", Type: schema.FieldTypeRelation,
			Options: &schema.RelationOptions{CollectionId: invoices.Id, MaxSelect: types.Pointer(1)},
		},
	)
	if err := app.Dao().SaveCollection(col); err != nil {
		t.Fatal(err)
	}
}

func TestLesCartesCadeauxDansLeZ(t *testing.T) {
	app := nouvelleAppDeTest(t)
	caisse, session, jour := caisseEtSessionDuJour(t, app)
	journalDesCartes(t, app)

	doc := func(v map[string]any) *models.Record {
		v["owner_company"] = societeDeTest
		v["session"] = session.Id
		v["status"] = "validated"
		v["date"] = jour + " 10:00:00.000Z"
		return creerEnregistrement(t, app, "invoices", v)
	}
	mouvement := func(kind string, montant float64, document string) {
		creerEnregistrement(t, app, "gift_card_movements", map[string]any{
			"gift_card": "carte1", "kind": kind, "amount": montant, "invoice": document,
		})
	}

	doc(map[string]any{
		"invoice_type": "gift_card_sale", "number": "CAD-2026-000001",
		"is_pos_ticket": false, "is_paid": true, "paid_at": jour + " 10:00:00.000Z",
		"total_ht": 0.0, "total_tva": 0.0, "total_ttc": 50.0,
		"payment_method": "especes", "payment_method_label": "Espèces",
	})
	t1 := doc(map[string]any{
		"invoice_type": "invoice", "number": "TIK-1", "is_pos_ticket": true,
		"total_ht": 25.0, "total_tva": 5.0, "total_ttc": 30.0,
		"payment_method": "autre", "payment_method_label": "Carte cadeau",
	})
	mouvement("utilisation", -30, t1.Id)
	t2 := doc(map[string]any{
		"invoice_type": "invoice", "number": "TIK-2", "is_pos_ticket": true,
		"total_ht": 33.33, "total_tva": 6.67, "total_ttc": 40.0,
		"payment_method": "multi", "payment_method_label": "Carte cadeau + Carte bancaire",
	})
	mouvement("utilisation", -15, t2.Id)
	a1 := doc(map[string]any{
		"invoice_type": "credit_note", "number": "AVO-1", "is_pos_ticket": true,
		"original_invoice_id": t1.Id, "total_ttc": -30.0,
		"refund_method": "autre", "payment_method_label": "Carte cadeau",
	})
	mouvement("recredit", 30, a1.Id)

	// Le X est l'aperçu du Z : il doit présenter le même argent de la même
	// façon. Il est lu AVANT le Z, qui consomme la session.
	x, err := GenerateRapportX(app, session.Id)
	if err != nil {
		t.Fatal(err)
	}
	if x.Sales.CollectedTTC != 75 || x.Sales.GiftCardsSoldTTC != 50 ||
		x.Sales.GiftCardsRedeemedTTC != 45 || x.Sales.GiftCardsRecreditedTTC != 30 {
		t.Fatalf("X : encaissé %.2f, vendues %.2f, réglé %.2f, recrédité %.2f",
			x.Sales.CollectedTTC, x.Sales.GiftCardsSoldTTC,
			x.Sales.GiftCardsRedeemedTTC, x.Sales.GiftCardsRecreditedTTC)
	}

	z := genererZ(t, app, caisse.Id, jour)

	if z.SchemaVersion != ZSchemaCartesCadeaux {
		t.Fatalf("schema_version = %d, attendu %d", z.SchemaVersion, ZSchemaCartesCadeaux)
	}
	// Ligne 1 : les deux tickets ENTIERS, avec leur TVA. La carte vendue n'y
	// est pas : ce n'est pas du chiffre d'affaires.
	if z.TotalTTC != 70 || z.TotalHT != 58.33 || z.TotalTVA != 11.67 {
		t.Fatalf("ligne 1 = %.2f HT + %.2f TVA = %.2f TTC, attendu 58,33 + 11,67 = 70",
			z.TotalHT, z.TotalTVA, z.TotalTTC)
	}
	// Ligne 5 : la carte vendue, TTC seul.
	if z.GiftCardsSoldTTC != 50 || z.GiftCardsSold.Count != 1 {
		t.Fatalf("ligne 5 = %d carte(s), %.2f €, attendu 1 et 50", z.GiftCardsSold.Count, z.GiftCardsSoldTTC)
	}
	if z.GiftCardsRedeemedTTC != 45 || z.GiftCardsRecreditedTTC != 30 {
		t.Fatalf("réglé par cartes %.2f (attendu 45), recrédité %.2f (attendu 30)",
			z.GiftCardsRedeemedTTC, z.GiftCardsRecreditedTTC)
	}
	// L'avoir reste un avoir : il diminue le CA net.
	if z.CreditNotesTotal != 30 {
		t.Fatalf("avoirs = %.2f, attendu 30", z.CreditNotesTotal)
	}
	// L'encaissé est l'argent réellement entré : 50 € d'espèces, 25 € de CB.
	if z.CollectedTTC != 75 {
		t.Fatalf("encaissé = %.2f, attendu 75 (50 espèces + 25 CB)", z.CollectedTTC)
	}
	somme := 0.0
	for _, v := range z.CollectedByMethod {
		somme += v
	}
	if roundAmount(somme) != z.CollectedTTC {
		t.Fatalf("la ventilation de l'encaissé (%.2f) n'égale pas l'encaissé (%.2f) : %v",
			somme, z.CollectedTTC, z.CollectedByMethod)
	}
	if z.CollectedByMethod["Espèces"] != 50 || z.CollectedByMethod["Carte cadeau"] != 0 {
		t.Fatalf("ventilation : %v", z.CollectedByMethod)
	}
	// Le journal des ventes, qui prend les documents par leur JOUR, dit la
	// même chose que le Z ; ses ventilations égalent son encaissé.
	jours, totaux, err := JournalDesVentes(app, societeDeTest, jour, jour)
	if err != nil || len(jours) != 1 {
		t.Fatalf("journal : %d jour(s), %v", len(jours), err)
	}
	if totaux.CartesVendues != 50 || totaux.RegleParCartes != 45 ||
		totaux.RecrediteSurCartes != 30 || totaux.Encaisse != 75 || totaux.VentesDuJour != 70 {
		t.Fatalf("journal : ventes %.2f, cartes %.2f, réglé %.2f, recrédité %.2f, encaissé %.2f",
			totaux.VentesDuJour, totaux.CartesVendues, totaux.RegleParCartes,
			totaux.RecrediteSurCartes, totaux.Encaisse)
	}
	parMoyen, parVendeur := 0.0, 0.0
	for _, v := range jours[0].ParMoyen {
		parMoyen += v
	}
	for _, v := range totaux.ParVendeur {
		parVendeur += v.Encaisse
	}
	if roundAmount(parMoyen) != 75 || roundAmount(parVendeur) != 75 {
		t.Fatalf("journal : par moyen %.2f, par vendeur %.2f, attendu 75 et 75", parMoyen, parVendeur)
	}
	carteCitee := false
	for _, d := range jours[0].Documents {
		carteCitee = carteCitee || (d.Number == "CAD-2026-000001" && d.Nature == "carte_cadeau")
	}
	if !carteCitee {
		t.Fatal("le journal ne cite pas la vente de la carte")
	}

	// La vente de la carte est citée parmi les pièces du Z, en ligne 5.
	trouvee := false
	for _, d := range z.SalesDocuments {
		if d.Number == "CAD-2026-000001" {
			trouvee = d.Line == LigneCartesCadeaux.String() && d.TotalHT == 0 && d.TotalTTC == 50
		}
	}
	if !trouvee {
		t.Fatal("la vente de la carte n'est pas citée en ligne 5 parmi les pièces du Z")
	}
}

// Un Z ANTÉRIEUR au contrat 9 garde son empreinte : les champs des cartes
// n'entrent dans le hash qu'à partir de cette version.
func TestLesCartesNEntrentDansLeHashQuAPartirDuContrat9(t *testing.T) {
	rapport := func(version int, vendues float64) *RapportZ {
		return &RapportZ{
			Number:      "Z-1",
			DailyTotals: DailyTotalsSummary{SchemaVersion: version, GiftCardsSoldTTC: vendues},
		}
	}
	h8a, _ := computeZReportHash(rapport(8, 0))
	h8b, _ := computeZReportHash(rapport(8, 50))
	if h8a != h8b {
		t.Fatal("un Z en version 8 change d'empreinte avec les champs des cartes")
	}
	h9a, _ := computeZReportHash(rapport(9, 0))
	h9b, _ := computeZReportHash(rapport(9, 50))
	if h9a == h9b {
		t.Fatal("en version 9, la ligne 5 n'est pas scellée par le hash")
	}
}
