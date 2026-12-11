// backend/giftcards/cartes.go
// ═══════════════════════════════════════════════════════════════════════════
// LE SOLDE D'UNE CARTE — un seul chemin d'écriture
// ═══════════════════════════════════════════════════════════════════════════
//
// Conception : frontend/modules/cash/PocketCash-docs/09-cartes-cadeaux.md, §4.
//
// Même règle que le stock, et pour la même raison : deux postes qui débitent
// la même carte en même temps ne doivent pas s'écraser. Chaque fonction prend
// un `dao` DÉJÀ EN TRANSACTION — c'est l'appelant qui la tient, parce que le
// débit d'une carte et le ticket qu'il paie s'écrivent ensemble ou pas du tout.
// La carte est RELUE dans cette transaction ; PocketBase n'ayant qu'une
// connexion d'écriture, deux transactions se sérialisent.
//
// Toute écriture du solde passe par `ecrire`, qui pose la carte ET son
// mouvement : le solde est la somme des mouvements de la carte, et
// `balance_after` du dernier mouvement est le solde (§3.2).
package giftcards

import (
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/daos"
	"github.com/pocketbase/pocketbase/models"
)

// Bornes d'un montant de carte, décision D7 (proposition retenue au lot 1).
const (
	MontantMin = 5.0
	MontantMax = 500.0
)

// Statuts d'une carte, tels qu'écrits dans `gift_cards.status`.
const (
	StatutActive  = "active"
	StatutEpuisee = "epuisee"
	StatutExpiree = "expiree"
	StatutAnnulee = "annulee"
)

// Erreur est un refus nommé. `Code` part tel quel dans la réponse HTTP :
// l'écran choisit son message sur lui, jamais sur le texte.
type Erreur struct {
	Code    string
	Message string
	// Solde est rendu avec `solde_insuffisant`, pour que la caisse propose
	// d'utiliser ce qui reste.
	Solde float64
}

func (e *Erreur) Error() string { return e.Message }

func refus(code, format string, args ...any) *Erreur {
	return &Erreur{Code: code, Message: fmt.Sprintf(format, args...)}
}

// EstErreur rend l'Erreur nommée portée par err, s'il y en a une.
func EstErreur(err error) (*Erreur, bool) {
	var e *Erreur
	ok := errors.As(err, &e)
	return e, ok
}

func arrondi(v float64) float64 { return math.Round(v*100) / 100 }

// EcheanceParDefaut rend la date de fin par défaut d'une carte émise `jour` :
// un an, la veille de l'anniversaire incluse (décision D3).
// `jour` est « AAAA-MM-JJ ».
func EcheanceParDefaut(jour string) (string, error) {
	t, err := time.Parse("2006-01-02", jour)
	if err != nil {
		return "", err
	}
	return t.AddDate(1, 0, -1).Format("2006-01-02"), nil
}

// StatutEffectif rend le statut d'une carte au `jour` donné. Une carte dont la
// date de fin est passée est expirée même si la tâche d'expiration ne l'a pas
// encore écrit : c'est le jour du SERVEUR qui juge, jamais le navigateur.
func StatutEffectif(carte *models.Record, jour string) string {
	statut := carte.GetString("status")
	if statut == StatutAnnulee || statut == StatutExpiree {
		return statut
	}
	if fin := carte.GetString("expires_on"); fin != "" && jour > fin {
		return StatutExpiree
	}
	return statut
}

// Emission décrit une carte à créer.
type Emission struct {
	OwnerCompany string
	Montant      float64
	Jour         string // jour de Paris, « AAAA-MM-JJ »
	ExpiresOn    string // vide : EcheanceParDefaut(Jour)
	Origine      string // "vente"
	Customer     string
	Email        string
	SaleDocument string
	Note         string
	CreatedBy    string
	// VendeurNom est gardé tel quel sur la carte (`seller_name`).
	VendeurNom string
	// CodeSaisi : le numéro d'une carte déjà imprimée. Vide : un code est tiré.
	CodeSaisi string
	// NonSecable : la carte s'utilise en une seule fois (`single_use`).
	NonSecable bool
}

// Emettre crée une carte et son mouvement `emission`.
func Emettre(dao *daos.Dao, e Emission) (*models.Record, error) {
	montant := arrondi(e.Montant)
	if montant < MontantMin || montant > MontantMax {
		return nil, refus("montant_hors_bornes",
			"Le montant d'une carte cadeau doit être compris entre %.0f € et %.0f €.", MontantMin, MontantMax)
	}
	if e.Origine != "vente" {
		return nil, refus("origine_inconnue", "Origine de carte inconnue : %q.", e.Origine)
	}
	fin := e.ExpiresOn
	if fin == "" {
		var err error
		if fin, err = EcheanceParDefaut(e.Jour); err != nil {
			return nil, err
		}
	} else if _, err := time.Parse("2006-01-02", fin); err != nil {
		return nil, refus("echeance_invalide", "Date de fin invalide : %q.", fin)
	}
	if fin < e.Jour {
		return nil, refus("echeance_invalide", "La date de fin est déjà passée.")
	}

	col, err := dao.FindCollectionByNameOrId("gift_cards")
	if err != nil {
		return nil, err
	}

	var code string
	source := SourceGenere
	if strings.TrimSpace(e.CodeSaisi) != "" {
		// Carte déjà imprimée : on garde SON numéro.
		if code, err = NormaliserSaisi(e.CodeSaisi); err != nil {
			return nil, refus("numero_invalide",
				"Le numéro d'une carte s'écrit avec 4 à 32 lettres ou chiffres.")
		}
		// Un numéro qui se lirait comme un code PocketApp serait ambigu au scan.
		if _, err := Normaliser(e.CodeSaisi); err == nil {
			return nil, refus("numero_ambigu",
				"Ce numéro a la forme d'un code PocketApp : laissez PocketApp tirer le code.")
		}
		if _, err := dao.FindFirstRecordByData("gift_cards", "code", code); err == nil {
			return nil, refus("numero_deja_utilise", "Une carte porte déjà ce numéro.")
		}
		source = SourceSaisi
	} else {
		// Une collision sur 60 bits est improbable ; l'index unique la
		// refuserait de toute façon. On retire quelques fois plutôt que
		// d'échouer.
		for essai := 0; essai < 5; essai++ {
			if code, err = Generer(); err != nil {
				return nil, err
			}
			if _, err := dao.FindFirstRecordByData("gift_cards", "code", code); err != nil {
				break
			}
			code = ""
		}
		if code == "" {
			return nil, errors.New("impossible de tirer un code de carte libre")
		}
	}

	carte := models.NewRecord(col)
	carte.Set("owner_company", e.OwnerCompany)
	carte.Set("code", code)
	carte.Set("code_source", source)
	carte.Set("single_use", e.NonSecable)
	carte.Set("initial_amount", montant)
	carte.Set("balance", 0.0)
	carte.Set("issued_on", e.Jour)
	carte.Set("expires_on", fin)
	carte.Set("status", StatutActive)
	carte.Set("origin", e.Origine)
	carte.Set("customer", e.Customer)
	carte.Set("buyer_email", strings.TrimSpace(e.Email))
	carte.Set("sale_document", e.SaleDocument)
	carte.Set("note", e.Note)
	carte.Set("created_by", e.CreatedBy)
	carte.Set("seller_name", e.VendeurNom)

	if err := ecrire(dao, carte, "emission", montant, e.SaleDocument, "", e.CreatedBy); err != nil {
		return nil, err
	}
	return carte, nil
}

// Trouver lit une carte d'une entreprise par la SAISIE de son code.
//
// Deux formes se cherchent, dans cet ordre : le code tiré par PocketApp
// (`AXE-…`, contrôlé), puis le numéro d'une carte déjà imprimée, saisi à la
// vente (`code_source = saisi`).
func Trouver(dao *daos.Dao, ownerCompany, saisie string) (*models.Record, error) {
	chercher := func(code string, source string) *models.Record {
		filtre := "owner_company = {:societe} && code = {:code}"
		if source == SourceSaisi {
			filtre += " && code_source = 'saisi'"
		}
		cartes, err := dao.FindRecordsByFilter("gift_cards", filtre, "", 1, 0,
			dbx.Params{"societe": ownerCompany, "code": code})
		if err != nil || len(cartes) == 0 {
			return nil
		}
		return cartes[0]
	}
	code, errGenere := Normaliser(saisie)
	if errGenere == nil {
		if carte := chercher(code, SourceGenere); carte != nil {
			return carte, nil
		}
	}
	numero, errSaisi := NormaliserSaisi(saisie)
	if errSaisi == nil {
		if carte := chercher(numero, SourceSaisi); carte != nil {
			return carte, nil
		}
	}
	if errGenere != nil && errSaisi != nil {
		return nil, refus("code_invalide", "Ce code n'est pas celui d'une carte cadeau.")
	}
	return nil, refus("carte_inconnue", "Aucune carte cadeau ne porte ce code.")
}

// Debiter retire `montant` d'une carte désignée par sa saisie, pour le
// document `invoiceID`. Refus nommés : code_invalide, carte_inconnue,
// carte_annulee, carte_expiree, carte_epuisee, solde_insuffisant.
func Debiter(dao *daos.Dao, ownerCompany, saisie string, montant float64, invoiceID, userID, jour string) (*models.Record, error) {
	montant = arrondi(montant)
	if montant <= 0 {
		return nil, refus("montant_invalide", "Le montant payé par carte doit être positif.")
	}
	carte, err := Trouver(dao, ownerCompany, saisie)
	if err != nil {
		return nil, err
	}
	switch StatutEffectif(carte, jour) {
	case StatutAnnulee:
		return nil, refus("carte_annulee", "Cette carte cadeau a été annulée.")
	case StatutExpiree:
		return nil, refus("carte_expiree", "Cette carte cadeau a expiré le %s.", carte.GetString("expires_on"))
	}
	solde := arrondi(carte.GetFloat("balance"))
	if solde <= 0 {
		return nil, refus("carte_epuisee", "Cette carte cadeau est épuisée.")
	}
	if montant > solde+0.005 {
		e := refus("solde_insuffisant", "Solde insuffisant : il reste %.2f € sur cette carte.", solde)
		e.Solde = solde
		return nil, e
	}
	if err := ecrire(dao, carte, "utilisation", -montant, invoiceID, "", userID); err != nil {
		return nil, err
	}
	// Carte non sécable : elle ne sert qu'une fois. Ce qui reste est
	// abandonné — un mouvement l'écrit, la carte passe à zéro. Aucun argent ne
	// bouge : il a été encaissé à la vente de la carte.
	if carte.GetBool("single_use") {
		if reste := arrondi(carte.GetFloat("balance")); reste > 0 {
			if err := ecrire(dao, carte, "abandon", -reste, invoiceID,
				"Carte non sécable : solde restant abandonné", userID); err != nil {
				return nil, err
			}
		}
	}
	return carte, nil
}

// Recrediter rend `montant` à une carte, pour l'avoir `invoiceID`. Une carte
// expirée entre-temps est recréditée quand même ; la prolonger est un geste
// d'administrateur (D5).
func Recrediter(dao *daos.Dao, carteID string, montant float64, invoiceID, userID string) (*models.Record, error) {
	montant = arrondi(montant)
	if montant <= 0 {
		return nil, refus("montant_invalide", "Le montant à recréditer doit être positif.")
	}
	carte, err := dao.FindRecordById("gift_cards", carteID)
	if err != nil {
		return nil, refus("carte_inconnue", "Carte cadeau introuvable.")
	}
	if carte.GetString("status") == StatutAnnulee {
		return nil, refus("carte_annulee", "Cette carte cadeau a été annulée.")
	}
	if err := ecrire(dao, carte, "recredit", montant, invoiceID, "", userID); err != nil {
		return nil, err
	}
	return carte, nil
}

// Annuler ramène le solde à zéro et ferme la carte (administrateur).
func Annuler(dao *daos.Dao, carteID, motif, userID string) (*models.Record, error) {
	if strings.TrimSpace(motif) == "" {
		return nil, refus("motif_absent", "Un motif est obligatoire.")
	}
	carte, err := dao.FindRecordById("gift_cards", carteID)
	if err != nil {
		return nil, refus("carte_inconnue", "Carte cadeau introuvable.")
	}
	if carte.GetString("status") == StatutAnnulee {
		return nil, refus("carte_annulee", "Cette carte cadeau est déjà annulée.")
	}
	if err := ecrire(dao, carte, "annulation", -arrondi(carte.GetFloat("balance")), "", motif, userID); err != nil {
		return nil, err
	}
	return carte, nil
}

// Ajuster corrige le solde d'un montant signé (administrateur).
func Ajuster(dao *daos.Dao, carteID string, delta float64, motif, userID string) (*models.Record, error) {
	delta = arrondi(delta)
	if delta == 0 {
		return nil, refus("montant_invalide", "L'ajustement ne peut pas être nul.")
	}
	if strings.TrimSpace(motif) == "" {
		return nil, refus("motif_absent", "Un motif est obligatoire.")
	}
	carte, err := dao.FindRecordById("gift_cards", carteID)
	if err != nil {
		return nil, refus("carte_inconnue", "Carte cadeau introuvable.")
	}
	if carte.GetString("status") == StatutAnnulee {
		return nil, refus("carte_annulee", "Cette carte cadeau a été annulée.")
	}
	if err := ecrire(dao, carte, "ajustement", delta, "", motif, userID); err != nil {
		return nil, err
	}
	return carte, nil
}

// Prolonger repousse la date de fin (administrateur, D5). Une carte expirée
// redevient utilisable si son nouveau terme n'est pas passé.
func Prolonger(dao *daos.Dao, carteID, echeance, motif, userID, jour string) (*models.Record, error) {
	if strings.TrimSpace(motif) == "" {
		return nil, refus("motif_absent", "Un motif est obligatoire.")
	}
	if _, err := time.Parse("2006-01-02", echeance); err != nil || echeance < jour {
		return nil, refus("echeance_invalide", "La nouvelle date de fin doit être aujourd'hui ou plus tard.")
	}
	carte, err := dao.FindRecordById("gift_cards", carteID)
	if err != nil {
		return nil, refus("carte_inconnue", "Carte cadeau introuvable.")
	}
	if carte.GetString("status") == StatutAnnulee {
		return nil, refus("carte_annulee", "Cette carte cadeau a été annulée.")
	}
	if echeance <= carte.GetString("expires_on") {
		return nil, refus("echeance_invalide", "La nouvelle date de fin doit être postérieure à l'actuelle (%s).", carte.GetString("expires_on"))
	}
	ancienne := carte.GetString("expires_on")
	carte.Set("expires_on", echeance)
	if carte.GetString("status") == StatutExpiree {
		carte.Set("status", StatutActive)
	}
	raison := fmt.Sprintf("%s → %s : %s", ancienne, echeance, motif)
	if err := ecrire(dao, carte, "prolongation", 0, "", raison, userID); err != nil {
		return nil, err
	}
	return carte, nil
}

// ecrire est le SEUL point d'écriture du solde : la carte et son mouvement.
func ecrire(dao *daos.Dao, carte *models.Record, kind string, montant float64, invoiceID, raison, userID string) error {
	solde := arrondi(carte.GetFloat("balance") + montant)
	if solde < 0 {
		return refus("solde_negatif", "Le solde de la carte ne peut pas devenir négatif.")
	}
	carte.Set("balance", solde)

	switch {
	case kind == "annulation":
		carte.Set("status", StatutAnnulee)
	case carte.GetString("status") == StatutActive && solde == 0:
		carte.Set("status", StatutEpuisee)
	case carte.GetString("status") == StatutEpuisee && solde > 0:
		carte.Set("status", StatutActive)
	}

	if err := dao.SaveRecord(carte); err != nil {
		return err
	}

	col, err := dao.FindCollectionByNameOrId("gift_card_movements")
	if err != nil {
		return err
	}
	m := models.NewRecord(col)
	m.Set("gift_card", carte.Id)
	m.Set("owner_company", carte.GetString("owner_company"))
	m.Set("kind", kind)
	m.Set("amount", arrondi(montant))
	m.Set("balance_after", solde)
	m.Set("invoice", invoiceID)
	m.Set("reason", raison)
	m.Set("created_by", userID)
	return dao.SaveRecord(m)
}
