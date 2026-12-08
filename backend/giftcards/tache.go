// backend/giftcards/tache.go
// ═══════════════════════════════════════════════════════════════════════════
// LA TÂCHE DES CARTES : expiration et rappel d'échéance (§8)
// ═══════════════════════════════════════════════════════════════════════════
//
// Sur le modèle de l'expiration des promos (backend/promo/expiration.go) : une
// boucle, un passage toutes les heures, le jour de PARIS du serveur.
//
//  1. Une carte dont la date de fin est PASSÉE devient `expiree`. Si elle
//     portait un solde, un mouvement `expiration` le ramène à zéro : c'est le
//     produit que le comptable constate (bon à usages multiples non utilisé,
//     hors TVA). La caisse refusait déjà la carte ce jour-là
//     (`StatutEffectif`) : la tâche range, elle ne décide rien.
//  2. Une carte active, avec un solde et une adresse, dont la fin tombe dans
//     les 30 jours, reçoit UN rappel (`reminder_sent_at`). Un rappel en échec
//     est retenté au plus une fois par jour.
package giftcards

import (
	"log"
	"sync"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/daos"

	"pocket-react/backend/promo"
)

const (
	delaiPremierPassage = 2 * time.Minute
	periodePassage      = time.Hour
	// JoursAvantRappel : le rappel part quand la fin est à 30 jours au plus.
	JoursAvantRappel = 30
	// Un rappel en échec n'est retenté qu'après ce délai.
	delaiNouvelEssai = 20 * time.Hour
)

var tacheDemarree sync.Once

// DemarrerTache lance la tâche de fond. Rend la main immédiatement.
func DemarrerTache(app *pocketbase.PocketBase) {
	tacheDemarree.Do(func() {
		go func() {
			time.Sleep(delaiPremierPassage)
			envoyer := ExpediteurPocketBase(app)
			for {
				expirees, rappels, err := Passer(app.Dao(), promo.JourParis(time.Now()), time.Now(), envoyer)
				if err != nil {
					log.Printf("🎁 cartes cadeaux : passage incomplet — %v", err)
				}
				if expirees > 0 || rappels > 0 {
					log.Printf("🎁 cartes cadeaux : %d expirée(s), %d rappel(s) envoyé(s)", expirees, rappels)
				}
				time.Sleep(periodePassage)
			}
		}()
	})
}

// Passer fait un passage : expire, puis rappelle. Une carte en échec
// n'arrête pas les autres.
func Passer(dao *daos.Dao, jour string, maintenant time.Time, envoyer Expediteur) (expirees, rappels int, err error) {
	aExpirer, err := dao.FindRecordsByFilter("gift_cards",
		"(status = 'active' || status = 'epuisee') && expires_on < {:jour}", "", 0, 0,
		dbx.Params{"jour": jour})
	if err != nil {
		return 0, 0, err
	}
	for _, c := range aExpirer {
		e := dao.RunInTransaction(func(tx *daos.Dao) error {
			carte, err := tx.FindRecordById("gift_cards", c.Id)
			if err != nil {
				return err
			}
			solde := arrondi(carte.GetFloat("balance"))
			carte.Set("status", StatutExpiree)
			if solde <= 0 {
				return tx.SaveRecord(carte)
			}
			return ecrire(tx, carte, "expiration", -solde, "",
				"Fin de validité le "+dateFr(carte.GetString("expires_on")), "")
		})
		if e != nil {
			log.Printf("🎁 carte %s : expiration impossible — %v", c.Id, e)
			continue
		}
		expirees++
	}

	limite, _ := time.Parse("2006-01-02", jour)
	fin := limite.AddDate(0, 0, JoursAvantRappel).Format("2006-01-02")
	aRappeler, err := dao.FindRecordsByFilter("gift_cards",
		"status = 'active' && balance > 0 && buyer_email != '' && reminder_sent_at = '' && "+
			"expires_on >= {:jour} && expires_on <= {:fin}", "", 0, 0,
		dbx.Params{"jour": jour, "fin": fin})
	if err != nil {
		return expirees, 0, err
	}
	for _, c := range aRappeler {
		if c.GetString("last_email_error") != "" {
			if dernier := c.GetDateTime("last_email_at"); !dernier.IsZero() &&
				maintenant.Sub(dernier.Time()) < delaiNouvelEssai {
				continue
			}
		}
		if e := Envoyer(dao, c.Id, MailRappel, envoyer); e != nil {
			log.Printf("🎁 carte %s : rappel non envoyé — %v", c.Id, e)
			continue
		}
		rappels++
	}
	return expirees, rappels, nil
}
