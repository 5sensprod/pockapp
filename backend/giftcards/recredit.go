// backend/giftcards/recredit.go
// ═══════════════════════════════════════════════════════════════════════════
// RECRÉDITER LES CARTES D'UN TICKET REMBOURSÉ
// ═══════════════════════════════════════════════════════════════════════════
//
// 09-cartes-cadeaux.md, §5.2 : l'avoir d'un ticket payé par carte rend à la
// carte la part qu'elle a payée — jamais plus. Ce qui a déjà été recrédité
// par un avoir antérieur du même ticket est retranché : deux avoirs partiels
// ne rendent pas deux fois la même somme.
package giftcards

import (
	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/daos"
	"github.com/pocketbase/pocketbase/models"
)

// payeParCartes rend, par carte et dans l'ordre des débits, ce que chaque
// carte a payé sur ce ticket.
//
// Lu dans le JOURNAL des cartes (mouvements `utilisation` dont `invoice` est
// le ticket), et non dans le ticket : `invoices` n'a pas de champ `payments`,
// et ce que la route du ticket y écrit est ignoré par PocketBase, sans erreur.
func payeParCartes(dao *daos.Dao, ticket *models.Record) ([]string, map[string]float64, error) {
	mvts, err := dao.FindRecordsByFilter("gift_card_movements",
		"invoice = {:t} && kind = 'utilisation'", "created", 0, 0,
		dbx.Params{"t": ticket.Id})
	if err != nil {
		return nil, nil, err
	}
	var cartes []string
	payes := map[string]float64{}
	for _, m := range mvts {
		id := m.GetString("gift_card")
		if _, vu := payes[id]; !vu {
			cartes = append(cartes, id)
		}
		payes[id] = arrondi(payes[id] - m.GetFloat("amount"))
	}
	return cartes, payes, nil
}

// RecrediterTicket rend `montant` aux cartes qui ont payé `ticket`, pour
// l'avoir `avoirID`, et rend les identifiants des cartes recréditées. Refus
// `recredit_impossible` si le ticket n'a rien payé par carte,
// `recredit_depasse` si le montant excède ce qui reste à rendre.
func RecrediterTicket(dao *daos.Dao, ticket *models.Record, avoirID string, montant float64, userID string) ([]string, error) {
	montant = arrondi(montant)
	cartes, payes, err := payeParCartes(dao, ticket)
	if err != nil {
		return nil, err
	}
	if len(cartes) == 0 {
		return nil, refus("recredit_impossible", "Ce ticket n'a pas été payé par carte cadeau.")
	}

	type part struct {
		carte *models.Record
		reste float64
	}
	var parts []part
	totalReste := 0.0
	for _, id := range cartes {
		carte, err := dao.FindRecordById("gift_cards", id)
		if err != nil {
			return nil, refus("carte_inconnue", "Une carte de ce ticket est introuvable.")
		}
		deja, err := dao.FindRecordsByFilter("gift_card_movements",
			"gift_card = {:g} && kind = 'recredit' && invoice.original_invoice_id = {:t}", "", 0, 0,
			dbx.Params{"g": carte.Id, "t": ticket.Id})
		if err != nil {
			return nil, err
		}
		reste := payes[id]
		for _, m := range deja {
			reste -= m.GetFloat("amount")
		}
		reste = arrondi(reste)
		if reste > 0 {
			parts = append(parts, part{carte, reste})
			totalReste = arrondi(totalReste + reste)
		}
	}
	if montant > totalReste+0.005 {
		e := refus("recredit_depasse",
			"Il ne reste que %.2f € payés par carte cadeau à rendre sur ce ticket.", totalReste)
		e.Solde = totalReste
		return nil, e
	}

	aRendre := montant
	var recreditees []string
	for _, p := range parts {
		if aRendre <= 0 {
			break
		}
		rendu := p.reste
		if aRendre < rendu {
			rendu = aRendre
		}
		if _, err := Recrediter(dao, p.carte.Id, rendu, avoirID, userID); err != nil {
			return nil, err
		}
		recreditees = append(recreditees, p.carte.Id)
		aRendre = arrondi(aRendre - rendu)
	}
	return recreditees, nil
}
