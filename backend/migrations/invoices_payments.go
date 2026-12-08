// backend/migrations/invoices_payments.go
// ═══════════════════════════════════════════════════════════════════════════
// LE DÉTAIL DES PAIEMENTS D'UN TICKET — champ `invoices.payments`
// ═══════════════════════════════════════════════════════════════════════════
//
// Constaté le 8 décembre 2026 (09-cartes-cadeaux.md, §12) : `POST
// /api/pos/ticket` écrit depuis le multipaiement une liste `payments` —
// moyen, catégorie comptable, montant, reçu en espèces, code de carte cadeau —
// mais le champ n'existait PAS au schéma. PocketBase ignore un champ inconnu
// sans erreur : un ticket « CB + Espèces » ne gardait que ce libellé et son
// total, jamais la part de chaque moyen.
//
// Le champ est ajouté ; les tickets ANTÉRIEURS ne retrouvent pas leur détail,
// qui n'a jamais été écrit nulle part. Aucun lecteur n'existe encore : le Z
// ventile toujours par libellé (`libelleMoyenPaiement`), et ne lira ce détail
// qu'au contrat 9. Le champ n'entre pas dans le hachage du document
// (backend/hash) : l'ajouter ne change l'empreinte d'aucun document scellé.
package migrations

import (
	"log"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/models/schema"
)

// AddPaymentsToInvoices ajoute `payments` (JSON) à `invoices`. Idempotente.
func AddPaymentsToInvoices(app *pocketbase.PocketBase) error {
	col, err := app.Dao().FindCollectionByNameOrId("invoices")
	if err != nil {
		return err
	}
	if col.Schema.GetFieldByName("payments") != nil {
		return nil
	}
	col.Schema.AddField(&schema.SchemaField{
		Name:    "payments",
		Type:    schema.FieldTypeJson,
		Options: &schema.JsonOptions{MaxSize: 65536},
	})
	if err := app.Dao().SaveCollection(col); err != nil {
		return err
	}
	log.Println("  ✅ Champ payments ajouté à invoices")
	return nil
}
