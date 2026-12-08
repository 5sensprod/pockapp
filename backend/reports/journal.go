// backend/reports/journal.go
//
// LE JOURNAL DES VENTES — « où j'en suis de mon chiffre d'affaires ».
//
// ── POURQUOI IL NE S'APPUIE PAS SUR LES RAPPORTS Z ────────────────────────
// C'est le piège évident, et il est mesuré : le Z n'existe qu'APRÈS clôture,
// et **69 % de l'argent hors caisse tombe des journées sans aucun Z** — 163
// encaissements, 46 010,34 € contre 65 encaissements et 20 517,98 € les jours
// avec Z (04-refonte-du-z.md, §2). Un journal alimenté par les z_reports
// laisserait le commerçant aussi aveugle qu'avant, la moitié des jours.
// Il lit donc les documents eux-mêmes, jour par jour.
//
// ── POURQUOI IL EST ICI, EN GO, ET PAS DANS L'ÉCRAN ───────────────────────
// Il parle la même langue que le Z — les quatre lignes du contrat — et il doit
// donc suivre EXACTEMENT les mêmes règles : exclusion nommée des conversions de
// ticket, anti-doublon parente / acompte / solde, avoirs d'annulation écartés.
// Réécrire ces règles en TypeScript serait une seconde implémentation des mêmes
// règles, c'est-à-dire très précisément ce qui a produit la régression du
// 20 mai 2026. Le classificateur (z_lignes.go) est donc partagé, tel quel, et
// l'écran ne fait qu'afficher.
//
// ── CE QUI DIFFÈRE DU Z, ET C'EST VOULU ───────────────────────────────────
// La SÉLECTION, pas les règles. Le Z prend les tickets par leur SESSION — il
// répond à « que couvre cette clôture ». Le journal les prend par leur JOUR —
// il répond à « que s'est-il passé ce jour-là ». Les deux coïncident sauf si
// une session franchit minuit, auquel cas le journal range le ticket à sa date
// et le Z à sa session. Aucun des deux n'a tort : ils ne répondent pas à la
// même question.
//
// Aucune écriture, aucune sortie réseau : lecture seule sur le PocketBase local.

package reports

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/pocketbase/dbx"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/models"
)

// JournalDocument est une ligne du détail d'une journée.
type JournalDocument struct {
	ID     string  `json:"id"`
	Number string  `json:"number"`
	Nature string  `json:"nature"` // ticket, facture, acompte, solde, avoir
	Ligne  string  `json:"ligne"`  // le libellé de la ligne du contrat
	TTC    float64 `json:"ttc"`
	Moyen  string  `json:"moyen"`
	Client string  `json:"client,omitempty"`
	Heure  string  `json:"heure,omitempty"`
	// Vendeur : celui qui a encaissé (sinon émis) — voir vendeurs.go.
	Vendeur string `json:"vendeur,omitempty"`

	// instant est la clé de tri de la journée. Non exporté : il ne part pas dans
	// le JSON, l'écran n'a que `Heure` à afficher et rien à retrier.
	instant time.Time
}

// JournalJour est une journée : le total encaissé, ses quatre lignes, et le
// détail des documents qui les composent.
//
// VentesHT et VentesTVA ne concernent QUE la ligne 1 — c'est la seule qui porte
// du chiffre d'affaires. Les trois autres n'ont pas de base HT, et c'est ce qui
// les rend inadditionnables avec elle.
type JournalJour struct {
	Date string `json:"date"` // "2006-01-02"

	VentesDuJour   float64 `json:"ventes_du_jour"`
	Creances       float64 `json:"creances"`
	Acomptes       float64 `json:"acomptes"`
	Remboursements float64 `json:"remboursements"`
	// Cartes cadeaux (contrat 9, z_cartes.go) : ligne 5, TTC seul, puis les
	// deux parts qui corrigent l'encaissé — comme dans le Z.
	CartesVendues      float64 `json:"cartes_vendues"`
	RegleParCartes     float64 `json:"regle_par_cartes"`
	RecrediteSurCartes float64 `json:"recredite_sur_cartes"`
	Encaisse           float64 `json:"encaisse"`

	VentesHT  float64 `json:"ventes_ht"`
	VentesTVA float64 `json:"ventes_tva"`

	NbDocuments int                `json:"nb_documents"`
	ParMoyen    map[string]float64 `json:"par_moyen"`

	// ── L'état de clôture de la journée ────────────────────────────────────
	// Il se lit sur les SESSIONS des tickets, jamais sur la date des rapports.
	// Mesuré sur la base de production : 42 sessions sur 65 s'ouvrent un jour et
	// se ferment le lendemain ou plus tard — une session ouverte le 17/04 a été
	// fermée le 30/04, avec 59 tickets. Chercher un Z portant la date de la
	// journée afficherait donc « non clôturé » sur des journées dont les tickets
	// sont bel et bien dans le Z d'un autre jour.
	//
	// NbTickets à zéro veut dire qu'aucune session n'était ouverte : il n'y avait
	// rien à clôturer, et l'absence de Z n'est pas une anomalie. C'est le cas de
	// la plupart des journées — 65 sessions pour 171 journées d'activité, le
	// reste de l'argent arrive par facture hors caisse, qui relève du journal de
	// facturation et non du Z.
	NbTickets int `json:"nb_tickets"`
	// ZNumbers : les rapports qui couvrent les tickets de cette journée.
	ZNumbers []string `json:"z_numbers"`
	// TicketsHorsZ : les tickets de cette journée qu'aucun Z ne couvre encore.
	TicketsHorsZ int `json:"tickets_hors_z"`

	Documents []JournalDocument `json:"documents"`
}

// JournalTotaux cumule la période affichée.
type JournalTotaux struct {
	VentesDuJour       float64 `json:"ventes_du_jour"`
	Creances           float64 `json:"creances"`
	Acomptes           float64 `json:"acomptes"`
	Remboursements     float64 `json:"remboursements"`
	CartesVendues      float64 `json:"cartes_vendues"`
	RegleParCartes     float64 `json:"regle_par_cartes"`
	RecrediteSurCartes float64 `json:"recredite_sur_cartes"`
	Encaisse           float64 `json:"encaisse"`
	VentesHT           float64 `json:"ventes_ht"`
	VentesTVA          float64 `json:"ventes_tva"`
	NbDocuments        int     `json:"nb_documents"`
	NbJours            int     `json:"nb_jours"`

	// ParVendeur : le détail de la période par utilisateur. La somme de leurs
	// colonnes égale les totaux ci-dessus ; les documents sans auteur sont dans
	// « Non attribué ».
	ParVendeur []VendeurTotal `json:"par_vendeur"`
}

// JournalDesVentes rend une journée par jour de la période, de la plus récente
// à la plus ancienne, plus le cumul.
//
// `du` et `au` sont inclusifs, au format "2006-01-02".
func JournalDesVentes(
	app *pocketbase.PocketBase,
	ownerCompany string,
	du string,
	au string,
) ([]JournalJour, JournalTotaux, error) {
	debut, err := time.Parse("2006-01-02", du)
	if err != nil {
		return nil, JournalTotaux{}, fmt.Errorf("date de début invalide %q: %w", du, err)
	}
	fin, err := time.Parse("2006-01-02", au)
	if err != nil {
		return nil, JournalTotaux{}, fmt.Errorf("date de fin invalide %q: %w", au, err)
	}
	if fin.Before(debut) {
		return nil, JournalTotaux{}, fmt.Errorf("la date de fin précède la date de début")
	}

	borneBasse := debut.Format("2006-01-02")
	borneHaute := fin.Add(24 * time.Hour).Format("2006-01-02")

	dao := app.Dao()
	jours := make(map[string]*JournalJour)
	obtenir := func(jour string) *JournalJour {
		if j, ok := jours[jour]; ok {
			return j
		}
		j := &JournalJour{Date: jour, ParMoyen: make(map[string]float64)}
		jours[jour] = j
		return j
	}

	// Le classificateur porte les règles du contrat. Sa journée de référence est
	// posée document par document (classerAuJour) : sur une période, chaque
	// facture se compare à SA journée, pas à une seule.
	classificateur := nouveauClassificateur(app, "")

	// Caches : session → id du Z, id du Z → numéro. Une même session revient sur
	// tous les tickets d'une journée, et souvent sur plusieurs journées.
	zParSession := make(map[string]string)
	numeroZ := make(map[string]string)

	nomClient := make(map[string]string)
	client := func(id string) string {
		if id == "" {
			return ""
		}
		if n, ok := nomClient[id]; ok {
			return n
		}
		n := ""
		if c, err := dao.FindRecordById("customers", id); err == nil && c != nil {
			n = c.GetString("company_name")
			if n == "" {
				n = fmt.Sprintf("%s %s", c.GetString("firstname"), c.GetString("lastname"))
			}
		}
		nomClient[id] = n
		return n
	}

	vendeurs := nouveauCumulVendeurs(app)

	ajouter := func(jour string, ligne LigneZ, montant float64, inv *models.Record, nature string) {
		j := obtenir(jour)
		moyen := libelleMoyenPaiement(inv)

		switch ligne {
		case LigneVentesDuJour:
			j.VentesDuJour += montant
			j.VentesHT += inv.GetFloat("total_ht")
			j.VentesTVA += inv.GetFloat("total_tva")
			j.ParMoyen[moyen] += montant
		case LigneCreances:
			j.Creances += montant
			j.ParMoyen[moyen] += montant
		case LigneAcomptes:
			j.Acomptes += montant
			j.ParMoyen[moyen] += montant
		case LigneRemboursements:
			j.Remboursements += montant
			moyen = libelleMoyenRemboursement(inv)
			j.ParMoyen[moyen] -= montant
		case LigneCartesCadeaux:
			j.CartesVendues += montant
			j.ParMoyen[moyen] += montant
		default:
			return
		}

		auteur := auteurDocument(inv)
		vendeurs.ajouter(auteur, ligne, montant)

		j.NbDocuments++
		j.Documents = append(j.Documents, JournalDocument{
			ID:      inv.Id,
			Number:  inv.GetString("number"),
			Nature:  nature,
			Ligne:   ligne.String(),
			TTC:     roundAmount(montant),
			Moyen:   moyen,
			Client:  client(inv.GetString("customer")),
			Heure:   heureDe(inv),
			Vendeur: vendeurs.nom(auteur),
			instant: instantDe(inv),
		})
	}

	// ─── 1. Tickets de caisse et leurs avoirs, par leur date ────────────────
	tickets, err := dao.FindRecordsByFilter(
		"invoices",
		fmt.Sprintf(
			"owner_company = '%s' && is_pos_ticket = true && status != 'draft' && date >= '%s' && date < '%s'",
			ownerCompany, borneBasse, borneHaute,
		),
		"date", 0, 0,
	)
	if err != nil {
		return nil, JournalTotaux{}, fmt.Errorf("chargement des tickets: %w", err)
	}
	// couverture[jour][sessionID] : les sessions ayant produit les tickets du
	// jour. C'est par elles que se lit l'état de clôture.
	couverture := make(map[string]map[string]bool)
	// Ce que les cartes cadeaux ont payé ou reçu, par document (z_cartes.go).
	partsCartes := partsCartesDeLaPeriode(dao, ownerCompany, borneBasse, borneHaute)
	for _, inv := range tickets {
		jour := jourDe(inv.GetString("date"))
		if inv.GetString("invoice_type") == "credit_note" {
			ajouter(jour, LigneRemboursements, abs(inv.GetFloat("total_ttc")), inv, "avoir")
			// La part recréditée sur une carte n'est pas sortie du tiroir.
			if p := partsCartes[inv.Id]; p > 0 {
				j := obtenir(jour)
				j.RecrediteSurCartes += p
				j.ParMoyen[libelleMoyenRemboursement(inv)] += p
				vendeurs.cartes(auteurDocument(inv), 0, p)
			}
			continue
		}
		ajouter(jour, LigneVentesDuJour, inv.GetFloat("total_ttc"), inv, "ticket")
		// La part payée par carte a été encaissée à la vente de la carte.
		if p := partsCartes[inv.Id]; p > 0 {
			j := obtenir(jour)
			j.RegleParCartes += p
			j.ParMoyen[libelleMoyenPaiement(inv)] -= p
			vendeurs.cartes(auteurDocument(inv), p, 0)
		}

		j := obtenir(jour)
		j.NbTickets++
		if sid := inv.GetString("session"); sid != "" {
			if couverture[jour] == nil {
				couverture[jour] = make(map[string]bool)
			}
			couverture[jour][sid] = true
			if !sessionEstClose(dao, sid, zParSession, numeroZ) {
				j.TicketsHorsZ++
			}
		} else {
			// Un ticket sans session ne peut entrer dans aucun Z.
			j.TicketsHorsZ++
		}
	}

	// ─── 2. Documents hors caisse encaissés, par leur paid_at ───────────────
	horsCaisse, err := dao.FindRecordsByFilter(
		"invoices",
		fmt.Sprintf(
			"owner_company = '%s' && is_pos_ticket = false && is_paid = true && status != 'draft' && (invoice_type = 'invoice' || invoice_type = 'deposit') && paid_at >= '%s' && paid_at < '%s'",
			ownerCompany, borneBasse, borneHaute,
		),
		"paid_at", 0, 0,
	)
	if err != nil {
		return nil, JournalTotaux{}, fmt.Errorf("chargement des factures: %w", err)
	}
	for _, inv := range horsCaisse {
		jour := jourDe(inv.GetString("paid_at"))
		ligne, montant := classificateur.classerAuJour(inv, jour)
		if ligne == LigneAucune {
			// Conversion de ticket, ou parente dont le solde est facturé.
			continue
		}
		ajouter(jour, ligne, montant, inv, natureDe(inv))
	}

	// ─── 3. Avoirs hors caisse, par leur date d'émission ────────────────────
	avoirs, err := dao.FindRecordsByFilter(
		"invoices",
		fmt.Sprintf(
			"owner_company = '%s' && is_pos_ticket = false && invoice_type = 'credit_note' && status != 'draft' && date >= '%s' && date < '%s'",
			ownerCompany, borneBasse, borneHaute,
		),
		"date", 0, 0,
	)
	if err == nil {
		for _, inv := range avoirs {
			jour := jourDe(inv.GetString("date"))
			ligne, montant := classificateur.classerAuJour(inv, jour)
			if ligne == LigneAucune {
				// Avoir sans moyen de remboursement : une annulation, aucun
				// argent n'est sorti du tiroir.
				continue
			}
			ajouter(jour, ligne, montant, inv, "avoir")
		}
	}

	// ─── 3 bis. Cartes cadeaux vendues, par leur paid_at (contrat 9) ───────
	// Ligne 5, TTC seul : une carte vendue n'est pas du chiffre d'affaires.
	ventesCartes, err := dao.FindRecordsByFilter(
		"invoices",
		"owner_company = {:co} && invoice_type = 'gift_card_sale' && status != 'draft' && "+
			"paid_at >= {:du} && paid_at < {:au}",
		"paid_at", 0, 0,
		dbx.Params{"co": ownerCompany, "du": borneBasse, "au": borneHaute},
	)
	if err == nil {
		for _, inv := range ventesCartes {
			ajouter(jourDe(inv.GetString("paid_at")), LigneCartesCadeaux,
				inv.GetFloat("total_ttc"), inv, "carte_cadeau")
		}
	}

	// ─── 4. Les rapports qui couvrent chaque journée ────────────────────────
	// Par les sessions, jamais par la date : voir le commentaire de ZNumbers.
	for jour, sessions := range couverture {
		vus := make(map[string]bool)
		j := obtenir(jour)
		for sid := range sessions {
			numero := numeroZDeSession(dao, sid, zParSession, numeroZ)
			if numero == "" || vus[numero] {
				continue
			}
			vus[numero] = true
			j.ZNumbers = append(j.ZNumbers, numero)
		}
		sort.Strings(j.ZNumbers)
	}

	// ─── 5. Arrondis, totaux, tri ───────────────────────────────────────────
	var totaux JournalTotaux
	sortie := make([]JournalJour, 0, len(jours))
	for _, j := range jours {
		// Les documents d'une journée se lisent dans l'ordre où ils se sont
		// produits. Sans ce tri, ils sortaient dans l'ordre des PASSES — tous les
		// tickets, puis les factures hors caisse — et une facture de 10:05
		// s'affichait sous un ticket de 15:28. Constaté sur le 20 août 2026.
		//
		// Un document sans heure lisible passe en fin de journée : il ne peut pas
		// prétendre à une place qu'aucun horodatage ne justifie. Le tri est
		// STABLE, ces documents-là gardent donc leur ordre d'arrivée entre eux.
		sort.SliceStable(j.Documents, func(a, b int) bool {
			ia, ib := j.Documents[a].instant, j.Documents[b].instant
			if ia.IsZero() != ib.IsZero() {
				return ib.IsZero()
			}
			return ia.Before(ib)
		})

		j.VentesDuJour = roundAmount(j.VentesDuJour)
		j.Creances = roundAmount(j.Creances)
		j.Acomptes = roundAmount(j.Acomptes)
		j.Remboursements = roundAmount(j.Remboursements)
		j.CartesVendues = roundAmount(j.CartesVendues)
		j.RegleParCartes = roundAmount(j.RegleParCartes)
		j.RecrediteSurCartes = roundAmount(j.RecrediteSurCartes)
		j.VentesHT = roundAmount(j.VentesHT)
		j.VentesTVA = roundAmount(j.VentesTVA)
		j.Encaisse = roundAmount(
			j.VentesDuJour + j.Creances + j.Acomptes - j.Remboursements +
				j.CartesVendues - j.RegleParCartes + j.RecrediteSurCartes,
		)
		for k, v := range j.ParMoyen {
			j.ParMoyen[k] = roundAmount(v)
		}

		totaux.VentesDuJour += j.VentesDuJour
		totaux.Creances += j.Creances
		totaux.Acomptes += j.Acomptes
		totaux.Remboursements += j.Remboursements
		totaux.CartesVendues += j.CartesVendues
		totaux.RegleParCartes += j.RegleParCartes
		totaux.RecrediteSurCartes += j.RecrediteSurCartes
		totaux.Encaisse += j.Encaisse
		totaux.VentesHT += j.VentesHT
		totaux.VentesTVA += j.VentesTVA
		totaux.NbDocuments += j.NbDocuments

		sortie = append(sortie, *j)
	}

	// La plus récente en tête : c'est la journée sur laquelle porte la question
	// « où j'en suis ».
	sort.Slice(sortie, func(i, k int) bool { return sortie[i].Date > sortie[k].Date })

	totaux.ParVendeur = vendeurs.liste()
	totaux.NbJours = len(sortie)
	totaux.VentesDuJour = roundAmount(totaux.VentesDuJour)
	totaux.Creances = roundAmount(totaux.Creances)
	totaux.Acomptes = roundAmount(totaux.Acomptes)
	totaux.Remboursements = roundAmount(totaux.Remboursements)
	totaux.CartesVendues = roundAmount(totaux.CartesVendues)
	totaux.RegleParCartes = roundAmount(totaux.RegleParCartes)
	totaux.RecrediteSurCartes = roundAmount(totaux.RecrediteSurCartes)
	totaux.Encaisse = roundAmount(totaux.Encaisse)
	totaux.VentesHT = roundAmount(totaux.VentesHT)
	totaux.VentesTVA = roundAmount(totaux.VentesTVA)

	return sortie, totaux, nil
}

// natureDe nomme un document hors caisse pour l'affichage. La facture de solde
// se distingue de la facture ordinaire par son rattachement à une parente.
func natureDe(inv *models.Record) string {
	switch inv.GetString("invoice_type") {
	case "deposit":
		return "acompte"
	case "credit_note":
		return "avoir"
	}
	if inv.GetString("original_invoice_id") != "" {
		return "solde"
	}
	return "facture"
}

func heureDe(inv *models.Record) string {
	if t := instantDe(inv); !t.IsZero() {
		return t.Format("15:04")
	}
	return ""
}

// instantDe rend le moment où le document s'est produit — l'encaissement s'il
// est horodaté, sinon la date, sinon la création. Rend le zéro quand aucun de
// ces champs ne porte d'heure.
//
// ⚠️ C'est la MÊME fonction qui donne l'heure affichée et la clé de tri. Les
// séparer laisserait un document rangé à une place que son heure contredit,
// c'est-à-dire exactement ce que ce tri corrige.
func instantDe(inv *models.Record) time.Time {
	for _, champ := range []string{"paid_at", "date", "created"} {
		if t := parsePocketBaseDate(inv.GetString(champ)); !t.IsZero() {
			if t.Hour() == 0 && t.Minute() == 0 {
				continue // une date sans heure ne dit rien
			}
			return t
		}
	}
	return time.Time{}
}

// numeroZDeSession rend le numéro du rapport Z qui couvre une session, ou "" si
// elle n'est encore dans aucun. Les deux caches évitent de relire la même
// session pour chacun de ses tickets.
func numeroZDeSession(
	dao interface {
		FindRecordById(string, string, ...func(*dbx.SelectQuery) error) (*models.Record, error)
	},
	sessionID string,
	zParSession map[string]string,
	numeroZ map[string]string,
) string {
	zID, vu := zParSession[sessionID]
	if !vu {
		zID = ""
		if s, err := dao.FindRecordById("cash_sessions", sessionID); err == nil && s != nil {
			zID = s.GetString("z_report_id")
		}
		zParSession[sessionID] = zID
	}
	if zID == "" {
		return ""
	}
	numero, vu := numeroZ[zID]
	if !vu {
		numero = ""
		if z, err := dao.FindRecordById("z_reports", zID); err == nil && z != nil {
			numero = z.GetString("number")
		}
		numeroZ[zID] = numero
	}
	return numero
}

// sessionEstClose dit si la session est déjà entrée dans un rapport Z.
func sessionEstClose(
	dao interface {
		FindRecordById(string, string, ...func(*dbx.SelectQuery) error) (*models.Record, error)
	},
	sessionID string,
	zParSession map[string]string,
	numeroZ map[string]string,
) bool {
	return numeroZDeSession(dao, sessionID, zParSession, numeroZ) != ""
}

// SessionEnAttenteDeZ est une session de caisse fermée qui n'est entrée dans
// aucun rapport Z.
//
// C'est le seul manque réel de clôture. Il ne faut pas le confondre avec « une
// journée sans Z » : mesuré sur la base de production, 125 journées sur 171
// n'ont aucun Z, mais la caisse n'y avait tout simplement pas été ouverte —
// l'argent est arrivé par facture hors caisse, qui relève du journal de
// facturation. Le vrai manque, au 24 août 2026, est de 17 sessions.
type SessionEnAttenteDeZ struct {
	ID        string  `json:"id"`
	OuverteLe string  `json:"ouverte_le"`
	FermeeLe  string  `json:"fermee_le"`
	NbTickets int     `json:"nb_tickets"`
	TTC       float64 `json:"ttc"`

	// JourDejaClos : le jour de fermeture porte DÉJÀ un rapport Z, et
	// GenerateRapportZ rend alors le rapport existant sans rien y ajouter — la
	// session ne peut donc pas être rattrapée par une simple génération. Cas
	// mesuré : 2 sessions, dont une seule porte de l'argent (140,67 €).
	JourDejaClos bool   `json:"jour_deja_clos"`
	ZDuJour      string `json:"z_du_jour,omitempty"`
}

// SessionsEnAttenteDeZ liste toutes les sessions fermées sans Z, sans limite de
// période : une session de janvier doit rester visible quand on regarde les
// trente derniers jours, sinon elle ne se rappelle à personne.
func SessionsEnAttenteDeZ(
	app *pocketbase.PocketBase,
	ownerCompany string,
) ([]SessionEnAttenteDeZ, error) {
	dao := app.Dao()

	zs, err := dao.FindRecordsByFilter(
		"z_reports",
		fmt.Sprintf("owner_company = '%s'", ownerCompany),
		"date", 0, 0,
	)
	if err != nil {
		return nil, fmt.Errorf("chargement des rapports Z: %w", err)
	}
	zDuJour := make(map[string]string, len(zs))
	for _, z := range zs {
		if jour := jourDe(z.GetString("date")); jour != "" {
			zDuJour[jour] = z.GetString("number")
		}
	}

	sessions, err := dao.FindRecordsByFilter(
		"cash_sessions",
		fmt.Sprintf("owner_company = '%s' && status = 'closed' && (z_report_id = '' || z_report_id = null)", ownerCompany),
		"-closed_at", 0, 0,
	)
	if err != nil {
		return nil, fmt.Errorf("chargement des sessions: %w", err)
	}

	attente := make([]SessionEnAttenteDeZ, 0, len(sessions))
	for _, s := range sessions {
		invoices, _ := dao.FindRecordsByFilter(
			"invoices",
			fmt.Sprintf("session = '%s' && status != 'draft'", s.Id),
			"", 0, 0,
		)
		var ttc float64
		nb := 0
		for _, inv := range invoices {
			if inv.GetString("invoice_type") == "credit_note" {
				continue
			}
			nb++
			ttc += inv.GetFloat("total_ttc")
		}

		// Une session VIDE n'a rien à signaler : ce bandeau existe pour dire
		// « de l'argent est hors clôture », et une session sans document ne
		// porte aucun argent. Depuis que les sessions sont implicites (29 août
		// 2026), il s'en ouvre une par journée dès le premier encaissement — et
		// une journée dont les documents ont été retirés, ou qui n'a servi qu'à
		// un mouvement de tiroir, laisserait une alerte à 0,00 € que personne ne
		// peut faire disparaître : générer un Z vide n'est pas possible
		// (GenerateRapportZ refuse une période sans session utile), et supprimer
		// la session est interdit (z_repair relit session_ids).
		//
		// Constaté le 29 août 2026 : « 1 session(s) de caisse fermée(s) sans
		// rapport Z — 0,00 € de tickets », sur une session dont l'unique ticket
		// de test avait été supprimé.
		if nb == 0 {
			continue
		}

		jourFermeture := jourDe(s.GetString("closed_at"))
		numero := zDuJour[jourFermeture]

		attente = append(attente, SessionEnAttenteDeZ{
			ID:           s.Id,
			OuverteLe:    jourDe(s.GetString("opened_at")),
			FermeeLe:     jourFermeture,
			NbTickets:    nb,
			TTC:          roundAmount(ttc),
			JourDejaClos: numero != "",
			ZDuJour:      numero,
		})
	}

	return attente, nil
}

// resolveurNomClient rend une fonction qui nomme un client, avec un cache : un
// même client revient sur tous ses documents.
//
// Partagée entre le journal des ventes et l'agrégation du Z (`aggregateZ`)
// depuis le 28 août 2026, quand le Z s'est mis à citer ses pièces. Deux
// résolutions du même nom finiraient par diverger — un `company_name` ici, un
// `firstname lastname` là — et les deux écrans nommeraient différemment le même
// document.
func resolveurNomClient(app *pocketbase.PocketBase) func(string) string {
	dao := app.Dao()
	cache := make(map[string]string)

	return func(id string) string {
		if id == "" {
			return ""
		}
		if n, ok := cache[id]; ok {
			return n
		}
		n := ""
		if c, err := dao.FindRecordById("customers", id); err == nil && c != nil {
			n = c.GetString("company_name")
			if n == "" {
				n = strings.TrimSpace(fmt.Sprintf("%s %s",
					c.GetString("firstname"), c.GetString("lastname")))
			}
		}
		cache[id] = n
		return n
	}
}
