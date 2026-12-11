// backend/migrations/gift_cards.go
// ═══════════════════════════════════════════════════════════════════════════
// CARTES CADEAUX — lot 1
// ═══════════════════════════════════════════════════════════════════════════
//
// Conception : frontend/modules/cash/PocketCash-docs/09-cartes-cadeaux.md.
//
// Deux collections, deux valeurs de select :
//
//   - `gift_cards` — une carte, son code, son solde, son échéance ;
//   - `gift_card_movements` — le journal de la carte, et la seule vérité :
//     le solde est la somme de ses mouvements (§3.2) ;
//   - `invoices.invoice_type` gagne `gift_card_sale`, le document qui encaisse
//     la vente d'une carte (§5.1) ;
//   - `payment_methods.accounting_category` gagne `gift_card` : c'est la
//     CATÉGORIE, pas le libellé, qui fait débiter une carte (§5.2).
//
// ⚠️ Aucune règle d'API n'ouvre l'ÉCRITURE de ces deux collections : le solde
// ne s'écrit que par les routes Go (backend/giftcards), dans une transaction,
// comme le stock. La lecture reste ouverte à une session.
package migrations

import (
	"log"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/models"
	"github.com/pocketbase/pocketbase/models/schema"
	"github.com/pocketbase/pocketbase/tools/types"
)

const indexCodeCarteCadeau = "CREATE UNIQUE INDEX `idx_gift_cards_code` ON `gift_cards` (`code`)"

// EnsureGiftCardsCollections crée `gift_cards` et `gift_card_movements`.
// Idempotente : une collection présente est conservée telle quelle.
func EnsureGiftCardsCollections(app *pocketbase.PocketBase) error {
	dao := app.Dao()

	companies, err := dao.FindCollectionByNameOrId("companies")
	if err != nil {
		return err
	}
	customers, err := dao.FindCollectionByNameOrId("customers")
	if err != nil {
		return err
	}
	invoices, err := dao.FindCollectionByNameOrId("invoices")
	if err != nil {
		return err
	}
	users, err := dao.FindCollectionByNameOrId("users")
	if err != nil {
		return err
	}

	relation := func(nom string, col *models.Collection, requis bool) *schema.SchemaField {
		return &schema.SchemaField{
			Name:     nom,
			Type:     schema.FieldTypeRelation,
			Required: requis,
			Options: &schema.RelationOptions{
				CollectionId: col.Id,
				MaxSelect:    types.Pointer(1),
			},
		}
	}
	lecture := types.Pointer("@request.auth.id != ''")

	cartes, _ := dao.FindCollectionByNameOrId("gift_cards")
	if cartes == nil {
		log.Println("📦 Création de la collection gift_cards...")
		cartes = &models.Collection{
			Name:     "gift_cards",
			Type:     models.CollectionTypeBase,
			ListRule: lecture,
			ViewRule: lecture,
			// Écriture : routes Go seulement.
			Schema: schema.NewSchema(
				relation("owner_company", companies, true),
				&schema.SchemaField{
					Name: "code", Type: schema.FieldTypeText, Required: true,
					Options: &schema.TextOptions{Max: types.Pointer(32)},
				},
				&schema.SchemaField{Name: "initial_amount", Type: schema.FieldTypeNumber, Options: &schema.NumberOptions{}},
				&schema.SchemaField{Name: "balance", Type: schema.FieldTypeNumber, Options: &schema.NumberOptions{}},
				// Dates calendaires « AAAA-MM-JJ », jour de Paris (backend/promo/jour.go).
				&schema.SchemaField{Name: "issued_on", Type: schema.FieldTypeText, Required: true, Options: &schema.TextOptions{Max: types.Pointer(10)}},
				&schema.SchemaField{Name: "expires_on", Type: schema.FieldTypeText, Required: true, Options: &schema.TextOptions{Max: types.Pointer(10)}},
				&schema.SchemaField{
					Name: "status", Type: schema.FieldTypeSelect, Required: true,
					Options: &schema.SelectOptions{MaxSelect: 1, Values: []string{"active", "epuisee", "expiree", "annulee"}},
				},
				// `vente` : encaissée par un document gift_card_sale.
				// `reprise` : carte papier vendue avant PocketApp, saisie par un
				// administrateur — l'argent a été reçu avant, aucun Z ne la porte.
				&schema.SchemaField{
					Name: "origin", Type: schema.FieldTypeSelect, Required: true,
					Options: &schema.SelectOptions{MaxSelect: 1, Values: []string{"vente", "reprise"}},
				},
				relation("customer", customers, false),
				&schema.SchemaField{Name: "buyer_email", Type: schema.FieldTypeEmail, Options: &schema.EmailOptions{}},
				relation("sale_document", invoices, false),
				&schema.SchemaField{Name: "reminder_sent_at", Type: schema.FieldTypeDate, Options: &schema.DateOptions{}},
				&schema.SchemaField{Name: "note", Type: schema.FieldTypeText, Options: &schema.TextOptions{Max: types.Pointer(500)}},
				relation("created_by", users, false),
			),
			Indexes: types.JsonArray[string]{indexCodeCarteCadeau},
		}
		if err := dao.SaveCollection(cartes); err != nil {
			return err
		}
	}

	if existe, _ := dao.FindCollectionByNameOrId("gift_card_movements"); existe == nil {
		log.Println("📦 Création de la collection gift_card_movements...")
		mouvements := &models.Collection{
			Name:     "gift_card_movements",
			Type:     models.CollectionTypeBase,
			ListRule: lecture,
			ViewRule: lecture,
			// Journal : ni création, ni modification, ni suppression par l'API.
			Schema: schema.NewSchema(
				relation("gift_card", cartes, true),
				relation("owner_company", companies, true),
				&schema.SchemaField{
					Name: "kind", Type: schema.FieldTypeSelect, Required: true,
					Options: &schema.SelectOptions{MaxSelect: 1, Values: []string{
						"emission", "utilisation", "recredit", "expiration",
						"annulation", "ajustement", "prolongation",
					}},
				},
				// Signé : + crédite, − débite. Zéro pour une prolongation.
				&schema.SchemaField{Name: "amount", Type: schema.FieldTypeNumber, Options: &schema.NumberOptions{}},
				&schema.SchemaField{Name: "balance_after", Type: schema.FieldTypeNumber, Options: &schema.NumberOptions{}},
				relation("invoice", invoices, false),
				&schema.SchemaField{Name: "reason", Type: schema.FieldTypeText, Options: &schema.TextOptions{Max: types.Pointer(500)}},
				relation("created_by", users, false),
			),
		}
		if err := dao.SaveCollection(mouvements); err != nil {
			return err
		}
	}

	return nil
}

// AddGiftCardSelectValues ajoute `gift_card_sale` aux types de document et
// `gift_card` aux catégories comptables des moyens de paiement. Idempotente.
//
// Elle NE requalifie AUCUN moyen existant : le moyen « Carte cadeau » d'une
// entreprise reste en `other` tant qu'un administrateur ne le passe pas en
// « Carte cadeau » — geste qui rend obligatoire le code d'une vraie carte.
func AddGiftCardSelectValues(app *pocketbase.PocketBase) error {
	dao := app.Dao()
	cibles := []struct{ collection, champ, valeur string }{
		{"invoices", "invoice_type", "gift_card_sale"},
		{"payment_methods", "accounting_category", "gift_card"},
	}
	for _, c := range cibles {
		col, err := dao.FindCollectionByNameOrId(c.collection)
		if err != nil {
			return err
		}
		champ := col.Schema.GetFieldByName(c.champ)
		if champ == nil {
			continue
		}
		if err := champ.InitOptions(); err != nil {
			return err
		}
		opts, ok := champ.Options.(*schema.SelectOptions)
		if !ok || contientValeur(opts.Values, c.valeur) {
			continue
		}
		opts.Values = append(opts.Values, c.valeur)
		if err := dao.SaveCollection(col); err != nil {
			return err
		}
		log.Printf("  ✅ '%s' ajouté à %s.%s", c.valeur, c.collection, c.champ)
	}
	return nil
}

func contientValeur(valeurs []string, v string) bool {
	for _, x := range valeurs {
		if x == v {
			return true
		}
	}
	return false
}

// AddSellerNameToGiftCards garde le NOM du vendeur sur la carte, au moment de
// la vente. La relation `created_by` ne suffit pas : la règle de lecture de
// `users` (`id = @request.auth.id`) ne laisse un vendeur lire que son propre
// compte, et la fiche d'une carte vendue par un collègue n'aurait affiché
// personne. Idempotente.
func AddSellerNameToGiftCards(app *pocketbase.PocketBase) error {
	col, err := app.Dao().FindCollectionByNameOrId("gift_cards")
	if err != nil {
		return err
	}
	if col.Schema.GetFieldByName("seller_name") != nil {
		return nil
	}
	col.Schema.AddField(&schema.SchemaField{
		Name:    "seller_name",
		Type:    schema.FieldTypeText,
		Options: &schema.TextOptions{Max: types.Pointer(200)},
	})
	return app.Dao().SaveCollection(col)
}

// AddEmailStateToGiftCards garde l'issue du dernier e-mail d'une carte :
// quand, et l'erreur s'il a échoué (vide sinon). Un envoi ne bloque jamais une
// vente : c'est ici, et sur la fiche, que son échec se lit. Idempotente.
func AddEmailStateToGiftCards(app *pocketbase.PocketBase) error {
	col, err := app.Dao().FindCollectionByNameOrId("gift_cards")
	if err != nil {
		return err
	}
	change := false
	if col.Schema.GetFieldByName("last_email_at") == nil {
		col.Schema.AddField(&schema.SchemaField{Name: "last_email_at", Type: schema.FieldTypeDate, Options: &schema.DateOptions{}})
		change = true
	}
	if col.Schema.GetFieldByName("last_email_error") == nil {
		col.Schema.AddField(&schema.SchemaField{Name: "last_email_error", Type: schema.FieldTypeText, Options: &schema.TextOptions{Max: types.Pointer(500)}})
		change = true
	}
	if !change {
		return nil
	}
	return app.Dao().SaveCollection(col)
}

// AddGiftCardOptions ajoute aux cartes cadeaux (11 décembre 2026) :
//   - `code_source` : `genere` (tiré par PocketApp) ou `saisi` (numéro d'une
//     carte déjà imprimée). Vide sur les cartes antérieures : lu `genere` ;
//   - `single_use` : la carte est NON SÉCABLE, elle ne sert qu'une fois ;
//   - le mouvement `abandon` : le solde qu'une carte non sécable laisse après
//     son unique usage. Idempotente.
func AddGiftCardOptions(app *pocketbase.PocketBase) error {
	dao := app.Dao()
	cartes, err := dao.FindCollectionByNameOrId("gift_cards")
	if err != nil {
		return err
	}
	change := false
	if cartes.Schema.GetFieldByName("code_source") == nil {
		cartes.Schema.AddField(&schema.SchemaField{
			Name: "code_source", Type: schema.FieldTypeSelect,
			Options: &schema.SelectOptions{MaxSelect: 1, Values: []string{"genere", "saisi"}},
		})
		change = true
	}
	if cartes.Schema.GetFieldByName("single_use") == nil {
		cartes.Schema.AddField(&schema.SchemaField{Name: "single_use", Type: schema.FieldTypeBool})
		change = true
	}
	if change {
		if err := dao.SaveCollection(cartes); err != nil {
			return err
		}
	}

	mouvements, err := dao.FindCollectionByNameOrId("gift_card_movements")
	if err != nil {
		return err
	}
	kind := mouvements.Schema.GetFieldByName("kind")
	if kind == nil {
		return nil
	}
	if err := kind.InitOptions(); err != nil {
		return err
	}
	opts, ok := kind.Options.(*schema.SelectOptions)
	if !ok || contientValeur(opts.Values, "abandon") {
		return nil
	}
	opts.Values = append(opts.Values, "abandon")
	return dao.SaveCollection(mouvements)
}
