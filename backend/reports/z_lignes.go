// backend/reports/z_lignes.go
// Ticket Z-2/Z-3/Z-4 — le classement d'un document dans les quatre lignes du Z.
//
// Contrat : frontend/modules/cash/PocketCash-docs/04-refonte-du-z.md, §1 et §2.
//
//	ENCAISSÉ AUJOURD'HUI
//	  1. Ventes du jour ............ tickets de la session + factures hors caisse
//	                                 émises ET payées le même jour, factures de
//	                                 SOLDE comprises (contrat 8). SEULE ligne
//	                                 qui porte du HT et de la TVA.
//	  2. Règlements de factures antérieures ... TTC seul
//	  3. Acomptes ............................. TTC seul
//	  4. Remboursements ....................... TTC seul, en déduction
//
// Les lignes 2 à 4 sont en TTC seul, et c'est délibéré : une grandeur sans base
// HT ne peut pas se confondre avec du chiffre d'affaires, ni s'y additionner par
// accident. La ligne 2 devra peut-être un jour porter sa propre TVA sur la part
// « prestation de services » (§3, décision 3, ticket N-1) : elle est donc
// représentée par une structure, pas par un simple float, pour qu'on puisse lui
// ajouter cette TVA sans redessiner le calcul.

package reports

import (
	"fmt"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/models"
)

// LigneZ désigne l'une des quatre lignes du Z, ou l'absence de ligne.
type LigneZ int

const (
	// LigneAucune : le document n'entre nulle part. Deux cas seulement, tous
	// deux nommés (§2) : la conversion ticket → facture, et la facture parente
	// dont le solde a été facturé.
	LigneAucune LigneZ = iota
	// LigneVentesDuJour est la ligne 1, le seul chiffre d'affaires du Z.
	LigneVentesDuJour
	// LigneCreances est la ligne 2 : encaissement d'une facture émise avant.
	LigneCreances
	// LigneAcomptes est la ligne 3 : acomptes et parentes amputées de leurs
	// acomptes. Les factures de SOLDE en sont sorties le 1er septembre 2026
	// (contrat 8) : elles facturent une livraison, donc du chiffre d'affaires,
	// et rejoignent la ligne 1 ou la ligne 2 selon leur date d'émission.
	LigneAcomptes
	// LigneRemboursements est la ligne 4, en déduction.
	LigneRemboursements
	// LigneCartesCadeaux est la ligne 5 (contrat 9) : la vente de cartes
	// cadeaux, TTC seul — un bon à usages multiples n'est pas du chiffre
	// d'affaires. Elle ne passe pas par le classificateur : ses documents se
	// lisent par session (z_cartes.go).
	LigneCartesCadeaux
)

func (l LigneZ) String() string {
	switch l {
	case LigneVentesDuJour:
		return "ventes du jour"
	case LigneCreances:
		return "règlements de factures antérieures"
	case LigneAcomptes:
		return "acomptes"
	case LigneRemboursements:
		return "remboursements"
	case LigneCartesCadeaux:
		return "cartes cadeaux vendues"
	default:
		return "hors lignes"
	}
}

// LigneTTC porte une des lignes 2 à 4 : un compteur et un montant TTC.
//
// Pas de HT, pas de TVA : c'est ce qui rend une addition accidentelle avec la
// ligne 1 impossible. La structure existe — plutôt qu'un simple float — pour que
// le ticket N-1 puisse un jour lui ajouter la TVA exigible à l'encaissement sur
// la part « prestation de services », sans redessiner le calcul.
type LigneTTC struct {
	Count int     `json:"count"`
	TTC   float64 `json:"ttc"`
}

func (l *LigneTTC) ajouter(ttc float64) {
	l.Count++
	l.TTC += ttc
}

func (l *LigneTTC) arrondir() {
	l.TTC = roundAmount(l.TTC)
}

// classificateurZ range un document hors caisse dans sa ligne.
//
// Il ne fait aucune requête tant qu'on ne le lui demande pas, et met en cache ce
// qu'il résout : sur un Z chargé, les mêmes parentes reviennent.
type classificateurZ struct {
	app *pocketbase.PocketBase
	// jour n'est plus qu'un défaut historique : le classement se fait sur les
	// dates du document lui-même (voir classer). Conservé pour les appelants qui
	// n'ont rien à en dire.
	jour string

	origines  map[string]*models.Record // original_invoice_id → document d'origine
	acomptes  map[string][]*models.Record
	soldes    map[string]bool
	dossierVu map[string]bool
}

func nouveauClassificateur(app *pocketbase.PocketBase, jour string) *classificateurZ {
	return &classificateurZ{
		app:       app,
		jour:      jour,
		origines:  make(map[string]*models.Record),
		acomptes:  make(map[string][]*models.Record),
		soldes:    make(map[string]bool),
		dossierVu: make(map[string]bool),
	}
}

// origine résout original_invoice_id. C'est un champ TEXTE, pas une relation :
// impossible de le déréférencer dans un filtre PocketBase, d'où cette requête à
// part — même contrainte et même résolution que frontend/lib/queries/closures.ts.
func (c *classificateurZ) origine(id string) *models.Record {
	if id == "" {
		return nil
	}
	if rec, vu := c.origines[id]; vu {
		return rec
	}
	rec, err := c.app.Dao().FindRecordById("invoices", id)
	if err != nil {
		rec = nil
	}
	c.origines[id] = rec
	return rec
}

// estConversionDeTicket dit si le document est une facture née d'un ticket de
// caisse. Son chiffre d'affaires est DÉJÀ dans le ticket, en ligne 1, et son
// règlement n'a pas eu lieu à la caisse ce jour-là : elle n'entre nulle part.
//
// C'est le remplacement du filtre `original_invoice_id vide` (ticket Z-3), qui
// disait vouloir exclure les conversions mais excluait AUSSI les acomptes et les
// factures de solde, par accident — les trois portent un original_invoice_id.
// L'exclusion est maintenant nommée : elle ne rejette que ce qui vient d'un
// ticket.
func (c *classificateurZ) estConversionDeTicket(inv *models.Record) bool {
	parentID := inv.GetString("original_invoice_id")
	if parentID == "" {
		return false
	}
	origine := c.origine(parentID)
	return origine != nil && origine.GetBool("is_pos_ticket")
}

// EstUnAcompteRembourse dit si un avoir porte sur un ACOMPTE, et non sur une
// facture ordinaire.
//
// La TVA d'un acompte devient exigible à son encaissement (CGI art. 269-2-a bis,
// livraisons de biens, depuis le 1er janvier 2023) : le Z la déclare donc au
// jour où l'acompte est encaissé. Si cet acompte est ensuite remboursé, la TVA
// doit être retirée le jour de l'avoir — sans quoi une TVA encaissée puis
// rendue resterait déclarée.
//
// La résolution est NOMMÉE, comme partout ici : `original_invoice_id` est du
// TEXTE, pas une relation, et ne peut pas se déréférencer dans un filtre.
func (c *classificateurZ) EstUnAcompteRembourse(inv *models.Record) bool {
	parentID := inv.GetString("original_invoice_id")
	if parentID == "" {
		return false
	}
	origine := c.origine(parentID)
	return origine != nil && origine.GetString("invoice_type") == "deposit"
}

// dossierAcompte charge les acomptes et l'éventuelle facture de solde rattachés
// à une facture parente.
func (c *classificateurZ) dossierAcompte(parentID string) (acomptes []*models.Record, aUnSolde bool) {
	if !c.dossierVu[parentID] {
		dao := c.app.Dao()
		acs, err := dao.FindRecordsByFilter(
			"invoices",
			fmt.Sprintf("invoice_type = 'deposit' && original_invoice_id = '%s' && status != 'draft'", parentID),
			"created", 0, 0,
		)
		if err == nil {
			c.acomptes[parentID] = acs
		}
		solde, err := dao.FindFirstRecordByFilter(
			"invoices",
			fmt.Sprintf("invoice_type = 'invoice' && original_invoice_id = '%s' && status != 'draft'", parentID),
		)
		c.soldes[parentID] = err == nil && solde != nil
		c.dossierVu[parentID] = true
	}
	return c.acomptes[parentID], c.soldes[parentID]
}

// classer rend la ligne d'un document HORS CAISSE, et le montant TTC à porter
// sur cette ligne.
//
// La séparation ligne 1 / ligne 2 se lit sur les DEUX dates du document —
// émission et encaissement —, jamais sur la date du rapport qui l'accueille.
// C'est la formulation exacte du contrat, « factures hors caisse émises ET
// payées le même jour », et c'est ce qui rend le classement indépendant de la
// période que couvre le Z. Tant qu'un Z ne prenait que les documents encaissés à
// sa propre date, comparer à la date du rapport revenait au même ; depuis que le
// Z couvre la période écoulée depuis la clôture précédente, ce n'est plus vrai —
// une facture émise et payée le 7 août dans un Z daté du 19 est une vente du
// jour, pas un règlement de créance.
//
// Les tickets de caisse ne passent pas par ici : ils sont en ligne 1 par leur
// session, sans condition.
func (c *classificateurZ) classer(inv *models.Record) (LigneZ, float64) {
	return c.classerAuJour(inv, jourDEncaissement(inv))
}

// classerAuJour est le même classement, pour une journée d'encaissement donnée.
//
// Les règles ne sont écrites qu'une fois : le Z, le X et le journal appellent
// tous cette fonction. Deux implémentations des mêmes règles sont exactement ce
// qui a produit la régression du 20 mai 2026.
func (c *classificateurZ) classerAuJour(inv *models.Record, jour string) (LigneZ, float64) {
	invType := inv.GetString("invoice_type")
	ttc := inv.GetFloat("total_ttc")

	// ── Ligne 4 — remboursements ────────────────────────────────────────────
	if invType == "credit_note" {
		// Un avoir sans moyen de remboursement est une ANNULATION : aucun argent
		// n'est sorti du tiroir. Le compter creuserait un trou fictif — mesuré,
		// 20 documents et 7 061,51 € dans ce cas (§2).
		if inv.GetString("refund_method") == "" && inv.GetString("payment_method") == "" {
			return LigneAucune, 0
		}
		return LigneRemboursements, abs(ttc)
	}

	if invType != "" && invType != "invoice" && invType != "deposit" {
		return LigneAucune, 0
	}

	// ── Ligne 3 — acomptes ──────────────────────────────────────────────────
	if invType == "deposit" {
		return LigneAcomptes, ttc
	}

	// À partir d'ici : invoice_type == "invoice" (ou vide, traité comme tel).
	if parentID := inv.GetString("original_invoice_id"); parentID != "" {
		if c.estConversionDeTicket(inv) {
			return LigneAucune, 0
		}
		// Une facture rattachée à une facture, ce n'est pas une conversion :
		// c'est une facture de SOLDE (deposit.go, CreateBalanceInvoice).
		//
		// ── Contrat 8, 1er septembre 2026 — le solde est du CHIFFRE D'AFFAIRES
		// Elle partait en ligne 3 avec les acomptes, et c'était un défaut de
		// classement, pas d'affichage : une ligne 3 est en TTC seul, donc le CA
		// du dossier n'était reconnu NULLE PART et la TVA du solde n'était
		// déclarée ni par `total_tva` (le solde n'était pas en ligne 1) ni par
		// `deposits_vat` (il n'est pas un `invoice_type = 'deposit'`). Mesuré
		// sur la base de production le 1er septembre 2026 : 6 factures de solde
		// encaissées, 1 464,01 € HT et 187,79 € de TVA invisibles.
		//
		// Un solde facture une LIVRAISON : son HT et sa TVA sont les siens, et
		// ils sont exactement le complément de ceux des acomptes — vérifié au
		// centime sur le dossier FAC-2026-000286 : 8,33 + 16,59 = 24,92 et
		// 1,67 + 3,31 = 4,98 (le prorata de deposit.go:455-459 ne perd rien).
		// Il n'y a donc aucun double compte : l'acompte porte sa part en TTC
		// seul et déclare sa TVA dans `deposits_vat`, le solde porte la sienne
		// en ligne 1. La part déjà versée en acompte n'entre pas dans le
		// `total_ht` du jour du solde, et c'est voulu : la ligne 1 reste « ce
		// qui est encaissé aujourd'hui ».
		//
		// Elle passe par le MÊME test de date que les autres factures : un
		// solde émis un jour antérieur et encaissé aujourd'hui est un règlement
		// de créance, comme n'importe quelle facture. Aucun cas particulier.
		return c.ligneParLaDate(inv, jour), ttc
	}

	// ── Règle anti-doublon parente / acompte / solde (§2) ───────────────────
	// Le modèle de deposit.go produit TROIS documents pour un seul encaissement
	// possible : la parente (total), les acomptes, la facture de solde. Les trois
	// peuvent porter is_paid = true. Les sommer compterait l'argent deux fois —
	// mesuré, 7 parentes dans ce cas, 2 523,70 €.
	if acomptes, aUnSolde := c.dossierAcompte(inv.Id); len(acomptes) > 0 {
		if aUnSolde {
			// 1. Un solde existe : la parente n'entre PAS. Ses acomptes et son
			//    solde portent le dossier, une seule fois. Vérifié sur cinq
			//    dossiers réels (§2).
			return LigneAucune, 0
		}
		// 2. Sinon la parente entre AMPUTÉE des acomptes déjà encaissés, et
		//    chaque acompte entre pour lui-même à sa propre date.
		var verses float64
		for _, ac := range acomptes {
			if ac.GetBool("is_paid") {
				verses += ac.GetFloat("total_ttc")
			}
		}
		reste := roundAmount(ttc - verses)
		if reste <= 0 {
			return LigneAucune, 0
		}
		// La parente d'un dossier d'acompte n'est pas une vente du jour (§2) :
		// ce qui est encaissé ici est le reliquat d'un dossier, pas une vente
		// de comptoir. Elle rejoint donc la ligne 3, avec ses acomptes.
		//
		// Le §2 du contrat disait « bloc 2 », qui recouvrait les lignes 2 à 4
		// sans les départager. Arbitré par le propriétaire le 24 août 2026 :
		// LIGNE 3. Le total encaissé est le même dans les deux cas — seul
		// change le libellé sous lequel le commerçant lit ce montant, et un
		// dossier d'acompte se lit d'un bloc, sur une seule ligne.
		return LigneAcomptes, reste
	}

	// ── Lignes 1 et 2 — la date d'émission tranche ──────────────────────────
	return c.ligneParLaDate(inv, jour), ttc
}

// ligneParLaDate départage les lignes 1 et 2 : émis ET encaissé le même jour,
// c'est une vente du jour ; émis avant, c'est le règlement d'une créance.
//
// Extraite pour que la facture de solde emprunte le MÊME test que les factures
// ordinaires (contrat 8) : deux endroits qui départagent les lignes 1 et 2 sont
// exactement la forme qu'avait la régression du 20 mai 2026.
func (c *classificateurZ) ligneParLaDate(inv *models.Record, jour string) LigneZ {
	if jourDe(inv.GetString("date")) == jour {
		return LigneVentesDuJour
	}
	return LigneCreances
}

// jourDe rend la journée d'une date PocketBase, au format "2006-01-02".
func jourDe(brut string) string {
	if brut == "" {
		return ""
	}
	if t := parsePocketBaseDate(brut); !t.IsZero() {
		return t.Format("2006-01-02")
	}
	if len(brut) >= 10 {
		return brut[:10]
	}
	return ""
}

// jourDEncaissement rend la journée à laquelle un document est rattaché : celle
// de son encaissement pour une facture ou un acompte, celle de son émission pour
// un avoir — un avoir n'est pas « payé », il est émis.
func jourDEncaissement(inv *models.Record) string {
	if inv.GetString("invoice_type") == "credit_note" {
		return jourDe(inv.GetString("date"))
	}
	if j := jourDe(inv.GetString("paid_at")); j != "" {
		return j
	}
	return jourDe(inv.GetString("date"))
}
