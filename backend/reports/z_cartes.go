// backend/reports/z_cartes.go
// ═══════════════════════════════════════════════════════════════════════════
// LES CARTES CADEAUX DANS LE Z — contrat 9 (8 décembre 2026)
// ═══════════════════════════════════════════════════════════════════════════
//
// Conception : frontend/modules/cash/PocketCash-docs/09-cartes-cadeaux.md, §5.3.
// Tranché par le propriétaire le 8 décembre 2026 (« ce qui semble logique et
// facile »), sans avis du comptable à cette date.
//
// Une carte cadeau est un BON À USAGES MULTIPLES : la vendre n'est pas une
// vente, la TVA est due quand elle paie des articles. Trois règles en
// découlent, et ce sont les seules :
//
//  1. LIGNE 5 — « cartes cadeaux vendues », en TTC SEUL. L'argent est bien
//     entré : il compte dans l'encaissé et sa ventilation par moyen. Jamais
//     dans la ligne 1, ni HT ni TVA : sans base HT, il ne peut pas s'ajouter
//     au chiffre d'affaires par accident — le principe des lignes 2 à 4.
//  2. Un ticket payé en partie par carte reste ENTIÈREMENT en ligne 1, avec
//     sa TVA (c'est la vraie vente). Mais la part payée par carte n'est pas
//     de l'argent reçu ce jour-là — il l'a été à la vente de la carte : elle
//     SORT de l'encaissé et se lit à part (`gift_cards_redeemed_ttc`).
//  3. Un avoir RECRÉDITÉ sur une carte n'est pas de l'argent rendu : la part
//     recréditée revient dans l'encaissé (`gift_cards_recredited_ttc`).
//
// Encaissé = ligne 1 + 2 + 3 − 4 + 5 − réglé par cartes + recrédité sur cartes.
//
// Tout se lit PAR SESSION, comme les tickets : les ventes de cartes sont les
// documents `gift_card_sale` de la session, et les parts payées ou
// recréditées par carte se lisent dans le journal des cartes
// (`gift_card_movements`), par le document auquel elles sont rattachées.
// C'est le journal, pas le ticket, qui dit ce qu'une carte a payé : jusqu'au
// 8 décembre 2026 le détail des paiements d'un ticket n'était gardé nulle part.
package reports

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/daos"
	"github.com/pocketbase/pocketbase/models"
)

// ZSchemaCartesCadeaux est la première version qui porte les cartes.
const ZSchemaCartesCadeaux = 9

// partsCartesDeLaSession rend, par document de la session, la part qu'une
// carte a payée (ticket, mouvement `utilisation`) ou qui a été recréditée sur
// une carte (avoir, mouvement `recredit`) — toujours en positif.
//
// Sans la collection (base antérieure aux cartes), la carte est vide : rien
// n'est retiré, et le Z se calcule comme avant.
func partsCartesDeLaSession(dao *daos.Dao, sessionID string) map[string]float64 {
	parts := map[string]float64{}
	if _, err := dao.FindCollectionByNameOrId("gift_card_movements"); err != nil {
		return parts
	}
	mvts, err := dao.FindRecordsByFilter("gift_card_movements",
		"invoice.session = {:s} && (kind = 'utilisation' || kind = 'recredit')",
		"", 0, 0, dbx.Params{"s": sessionID})
	if err != nil {
		return parts
	}
	for _, m := range mvts {
		parts[m.GetString("invoice")] += abs(m.GetFloat("amount"))
	}
	for k, v := range parts {
		parts[k] = roundAmount(v)
	}
	return parts
}

// ventesDeCartesDeLaSession rend les documents de vente de cartes cadeaux
// rattachés à la session.
func ventesDeCartesDeLaSession(dao *daos.Dao, sessionID string) []*models.Record {
	ventes, err := dao.FindRecordsByFilter("invoices",
		"session = {:s} && invoice_type = 'gift_card_sale' && status != 'draft'",
		"", 0, 0, dbx.Params{"s": sessionID})
	if err != nil {
		return nil
	}
	return ventes
}

// cartesDuJour accumule ce que les cartes font à un Z ou à un X.
type cartesDuJour struct {
	Vendues     LigneTTC
	Reglees     float64 // part de tickets payée par carte
	Recreditees float64 // part d'avoirs rendue sur carte
}

func (c *cartesDuJour) arrondir() {
	c.Vendues.arrondir()
	c.Reglees = roundAmount(c.Reglees)
	c.Recreditees = roundAmount(c.Recreditees)
}

// ajustementEncaisse est ce que les cartes ajoutent au total encaissé.
func (c *cartesDuJour) ajustementEncaisse() float64 {
	return c.Vendues.TTC - c.Reglees + c.Recreditees
}

// partsCartesDeLaPeriode est partsCartesDeLaSession pour le journal des
// ventes, qui prend les documents par leur JOUR et non par leur session :
// les parts des documents de l'entreprise datés de [debut, fin[.
func partsCartesDeLaPeriode(dao *daos.Dao, societe, debut, fin string) map[string]float64 {
	parts := map[string]float64{}
	if _, err := dao.FindCollectionByNameOrId("gift_card_movements"); err != nil {
		return parts
	}
	mvts, err := dao.FindRecordsByFilter("gift_card_movements",
		"invoice.owner_company = {:co} && invoice.date >= {:du} && invoice.date < {:au} && "+
			"(kind = 'utilisation' || kind = 'recredit')",
		"", 0, 0, dbx.Params{"co": societe, "du": debut, "au": fin})
	if err != nil {
		return parts
	}
	for _, m := range mvts {
		parts[m.GetString("invoice")] += abs(m.GetFloat("amount"))
	}
	for k, v := range parts {
		parts[k] = roundAmount(v)
	}
	return parts
}
