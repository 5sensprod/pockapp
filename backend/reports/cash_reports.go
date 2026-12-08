// backend/reports/cash_reports.go
// 🔧 VERSION AMÉLIORÉE: TVA ventilée, hash NF525, protection doublons

package reports

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/daos"
	"github.com/pocketbase/pocketbase/models"
	"github.com/pocketbase/pocketbase/tools/types"
)

// ============================================================================
// CONSTANTES
// ============================================================================

const (
	GENESIS_HASH_Z = "0000000000000000000000000000000000000000000000000000000000000000"
	NumberPadding  = 6
)

// ============================================================================
// HELPERS
// ============================================================================

func parsePocketBaseDate(dateStr string) time.Time {
	if dateStr == "" {
		return time.Time{}
	}

	formats := []string{
		"2006-01-02 15:04:05.000Z",
		"2006-01-02 15:04:05.000",
		"2006-01-02 15:04:05Z",
		"2006-01-02 15:04:05",
		time.RFC3339,
		time.RFC3339Nano,
		"2006-01-02T15:04:05.000Z",
		"2006-01-02T15:04:05Z",
		"2006-01-02T15:04:05",
	}

	for _, format := range formats {
		if t, err := time.Parse(format, dateStr); err == nil {
			return t
		}
	}

	fmt.Printf("⚠️ Impossible de parser la date: %s\n", dateStr)
	return time.Time{}
}

func getUserName(app *pocketbase.PocketBase, userId string) string {
	return getUserNameDao(app.Dao(), userId)
}

// getUserNameDao est la même règle, sans app : le journal des espèces et le
// fonds reporté (backend/session_du_jour.go) n'ont qu'un dao sous la main.
func getUserNameDao(dao *daos.Dao, userId string) string {
	if userId == "" {
		return ""
	}

	user, err := dao.FindRecordById("users", userId)
	if err != nil {
		return userId
	}

	name := user.GetString("name")
	if name != "" {
		return name
	}

	email := user.GetString("email")
	if email != "" {
		return email
	}

	return userId
}

// ============================================================================
// STRUCTURES TVA
// ============================================================================

type VATDetail struct {
	Rate      float64 `json:"rate"`
	BaseHT    float64 `json:"base_ht"`
	VATAmount float64 `json:"vat_amount"`
	TotalTTC  float64 `json:"total_ttc"`
}

// ============================================================================
// RAPPORT X (inchangé, juste ajout TVA)
// ============================================================================

type RapportX struct {
	ReportType   string              `json:"report_type"`
	GeneratedAt  time.Time           `json:"generated_at"`
	Session      SessionInfo         `json:"session"`
	OpeningFloat float64             `json:"opening_float"`
	Sales        SalesSummaryX       `json:"sales"`
	Refunds      RefundsSummaryX     `json:"refunds"`
	Movements    MovementsSummaryX   `json:"movements"`
	ExpectedCash ExpectedCashSummary `json:"expected_cash"`
	Note         string              `json:"note"`
}

type SessionInfo struct {
	ID           string    `json:"id"`
	CashRegister string    `json:"cash_register"`
	OpenedAt     time.Time `json:"opened_at"`
	Status       string    `json:"status"`
}

type SalesSummaryX struct {
	InvoiceCount   int                             `json:"invoice_count"`
	TotalHT        float64                         `json:"total_ht"`
	TotalTVA       float64                         `json:"total_tva"`
	TotalTTC       float64                         `json:"total_ttc"`
	ByMethod       map[string]float64              `json:"by_method"`
	VATByRate      map[string]VATDetail            `json:"vat_by_rate"`
	NetByMethod    map[string]float64              `json:"net_by_method"`
	NetTTC         float64                         `json:"net_ttc"`
	ByCustomerType map[string]*CustomerTypeSummary `json:"by_customer_type"`

	// CA net (ventes du jour - avoirs) PAR UTILISATEUR, pour l'en-tête de la
	// caisse. Calculé dans la même boucle que NetTTC, avec le même classement :
	// la somme des valeurs égale NetTTC. Attribution : cashier_id, sinon
	// sold_by ; clé vide = document sans auteur. Le X n'est pas un document
	// scellé et le Z n'en porte rien.
	NetTTCByUser map[string]float64 `json:"net_ttc_by_user"`
	// Le détail lisible par vendeur (nom, ventes, règlements, acomptes,
	// remboursements) — même attribution, voir vendeurs.go.
	ByUser []VendeurTotal `json:"by_user"`

	// Ticket Z-6 — le X est l'APERÇU du Z en cours de journée : il ne peut pas
	// suivre une autre logique de calcul, sous peine de contredire à midi le
	// document qui sera émis le soir. Même quatre lignes, même sens.
	//
	// TotalHT / TotalTVA / TotalTTC ci-dessus ne portent donc plus que la
	// ligne 1. DepositsCount / DepositsTTC, jusqu'ici structurellement à zéro
	// (le filtre `original_invoice_id = ''` écartait tous les acomptes, qui en
	// portent un), deviennent la ligne 3 et portent enfin une valeur.
	SchemaVersion               int                `json:"schema_version"`
	DepositsCount               int                `json:"deposits_count"`
	DepositsTTC                 float64            `json:"deposits_ttc"`
	CollectedTTC                float64            `json:"collected_ttc"`
	CollectedByMethod           map[string]float64 `json:"collected_by_method"`
	CollectedFromReceivables    LigneTTC           `json:"collected_from_receivables"`
	CollectedFromReceivablesTTC float64            `json:"collected_from_receivables_ttc"`
	RefundsTTC                  float64            `json:"refunds_ttc"`

	// Les cartes cadeaux, comme dans le Z (schema_version 9).
	GiftCardsSold          LigneTTC `json:"gift_cards_sold"`
	GiftCardsSoldTTC       float64  `json:"gift_cards_sold_ttc"`
	GiftCardsRedeemedTTC   float64  `json:"gift_cards_redeemed_ttc"`
	GiftCardsRecreditedTTC float64  `json:"gift_cards_recredited_ttc"`

	// La TVA des acomptes, comme dans le Z — le X en est l'aperçu, les deux
	// doivent présenter le même argent de la même façon. Même fonction
	// d'accumulation, jamais une seconde (schema_version 7).
	DepositsVAT       float64              `json:"deposits_vat"`
	DepositsVATByRate map[string]VATDetail `json:"deposits_vat_by_rate"`
}

type MovementsSummary struct {
	CashIn   float64 `json:"cash_in"`
	CashOut  float64 `json:"cash_out"`
	SafeDrop float64 `json:"safe_drop"`
	Total    float64 `json:"total"`
}

type ExpectedCashSummary struct {
	OpeningFloat float64 `json:"opening_float"`
	SalesCash    float64 `json:"sales_cash"`
	Movements    float64 `json:"movements"`
	Total        float64 `json:"total"`
}

type RefundsSummaryX struct {
	CreditNotesCount int                `json:"credit_notes_count"`
	TotalTTC         float64            `json:"total_ttc"`
	ByMethod         map[string]float64 `json:"by_method"`
}

// CustomerTypeSummary ventile les ventes par type de client (e-reporting)
type CustomerTypeSummary struct {
	Count    int     `json:"count"`
	TotalHT  float64 `json:"total_ht"`
	TotalTVA float64 `json:"total_tva"`
	TotalTTC float64 `json:"total_ttc"`
}

// MovementDetail est un mouvement de caisse individuel (pour le journal ligne par ligne)
type MovementDetail struct {
	ID           string    `json:"id"`
	MovementType string    `json:"movement_type"`
	Amount       float64   `json:"amount"`
	Reason       string    `json:"reason"`
	CreatedAt    time.Time `json:"created_at"`
	RelatedDoc   string    `json:"related_doc,omitempty"`
	CreatedBy    string    `json:"created_by,omitempty"`
}

// MovementsSummaryX etend MovementsSummary avec le journal detaille
type MovementsSummaryX struct {
	CashIn   float64          `json:"cash_in"`
	CashOut  float64          `json:"cash_out"`
	SafeDrop float64          `json:"safe_drop"`
	Total    float64          `json:"total"`
	Details  []MovementDetail `json:"details"`
}

func GenerateRapportX(app *pocketbase.PocketBase, sessionID string) (*RapportX, error) {
	dao := app.Dao()

	session, err := dao.FindRecordById("cash_sessions", sessionID)
	if err != nil {
		return nil, fmt.Errorf("session introuvable: %w", err)
	}

	// Le X accepte les sessions ouvertes ET fermées (lecture à tout moment)
	sessionStatus := session.GetString("status")
	sessionOpenedAt := session.GetString("opened_at")

	// Borne de fin : closed_at si fermée, sinon maintenant
	sessionClosedAt := session.GetString("closed_at")
	endStr := sessionClosedAt
	if endStr == "" || sessionStatus == "open" {
		endStr = time.Now().UTC().Format("2006-01-02 15:04:05")
	}

	// ─── 1. Tickets POS de la session ───────────────────────────────────────────
	posInvoices, err := dao.FindRecordsByFilter(
		"invoices",
		fmt.Sprintf("session = '%s' && is_pos_ticket = true && status != 'draft'", sessionID),
		"", 0, 0,
	)
	if err != nil {
		return nil, fmt.Errorf("erreur chargement tickets POS: %w", err)
	}

	// ─── 2. Factures B2B strictement dans la fenetre [opened_at, endStr] ─────────
	ownerCompany := ""
	if cashReg, err2 := dao.FindRecordById("cash_registers", session.GetString("cash_register")); err2 == nil {
		ownerCompany = cashReg.GetString("owner_company")
	}

	var b2bInvoices []*models.Record
	if ownerCompany != "" {
		// Factures et acomptes B2B encaisses dans la fenetre de session
		b2bFilter := fmt.Sprintf(
			// Ticket Z-3 : voir loadB2BInvoicesForDay. La sélection ramène
			// tout ; le classificateur écarte nommément les conversions.
			"owner_company = '%s' && is_pos_ticket = false && is_paid = true && paid_at >= '%s' && paid_at <= '%s' && status != 'draft' && (invoice_type = 'invoice' || invoice_type = 'deposit')",
			ownerCompany, sessionOpenedAt, endStr,
		)
		invoicesB2B, _ := dao.FindRecordsByFilter("invoices", b2bFilter, "paid_at", 0, 0)

		// Avoirs B2B emis dans la fenetre de session
		creditB2BFilter := fmt.Sprintf(
			"owner_company = '%s' && is_pos_ticket = false && invoice_type = 'credit_note' && created >= '%s' && created <= '%s' && status != 'draft'",
			ownerCompany, sessionOpenedAt, endStr,
		)
		creditsB2B, _ := dao.FindRecordsByFilter("invoices", creditB2BFilter, "created", 0, 0)

		b2bInvoices = append(invoicesB2B, creditsB2B...)
		fmt.Printf("Rapport X — B2B [%s → %s]: %d factures/acomptes, %d avoirs\n",
			sessionOpenedAt[:10], endStr[:10], len(invoicesB2B), len(creditsB2B))
	}

	// Fusionner POS + B2B
	allInvoices := append(posInvoices, b2bInvoices...)

	// Les cartes cadeaux, comme dans le Z (z_cartes.go, contrat 9).
	partsCartes := partsCartesDeLaSession(dao, sessionID)
	var cartes cartesDuJour

	// --- SALES (invoices) ---
	var invoiceCount int
	var totalHT, totalTVA, totalTTC float64
	totalsByMethod := make(map[string]float64)
	vatByRate := make(map[string]VATDetail)
	var cashFromSales float64

	// --- REFUNDS (credit_notes) ---
	var creditNotesCount int
	var refundsTotalTTC float64
	refundsByMethod := make(map[string]float64)

	// Cache des customer_type pour eviter les requetes dupliquees
	customerTypeCache := make(map[string]string)
	getCustomerType := func(customerID string) string {
		if customerID == "" {
			return "individual"
		}
		if ct, ok := customerTypeCache[customerID]; ok {
			return ct
		}
		cust, err := dao.FindRecordById("customers", customerID)
		if err != nil || cust == nil {
			customerTypeCache[customerID] = "individual"
			return "individual"
		}
		ct := cust.GetString("customer_type")
		if ct == "" {
			ct = "individual"
		}
		customerTypeCache[customerID] = ct
		return ct
	}

	byCustomerType := make(map[string]*CustomerTypeSummary)
	ensureCustomerType := func(ct string) {
		if _, ok := byCustomerType[ct]; !ok {
			byCustomerType[ct] = &CustomerTypeSummary{}
		}
	}

	// Ligne 3 — acomptes. Le compteur existait déjà mais restait à zéro : la
	// requête écartait les acomptes avant qu'il puisse les voir (ticket Z-6).
	var depositsCount int
	var depositsTTC float64
	// Ligne 2 — règlements de factures antérieures.
	var ligneCreances LigneTTC

	// La TVA des acomptes de l'aperçu — hors des totaux, comme dans le Z.
	var depositsVATX float64
	depositsVATByRateX := map[string]VATDetail{}
	collectedByMethod := make(map[string]float64)

	// Même classificateur que le Z (z_lignes.go). Le X est l'aperçu du Z : les
	// deux documents doivent ranger un même encaissement au même endroit.
	// La journée de référence est celle de l'ouverture de la session.
	classificateur := nouveauClassificateur(app, jourDe(sessionOpenedAt))

	netParUtilisateur := make(map[string]float64)
	auteurDe := auteurDocument
	vendeurs := nouveauCumulVendeurs(app)

	for _, inv := range allInvoices {
		invType := inv.GetString("invoice_type")
		ht := inv.GetFloat("total_ht")
		tva := inv.GetFloat("total_tva")
		ttc := inv.GetFloat("total_ttc")

		// Les tickets de caisse sont en ligne 1 par leur session, sans
		// condition ; leurs avoirs en ligne 4. Seul le hors caisse se classe.
		ligne, montant := LigneVentesDuJour, ttc
		if inv.GetBool("is_pos_ticket") {
			if invType == "credit_note" {
				ligne, montant = LigneRemboursements, abs(ttc)
			} else if invType != "" && invType != "invoice" && invType != "deposit" {
				ligne = LigneAucune
			}
		} else {
			ligne, montant = classificateur.classer(inv)
		}

		if ligne == LigneAucune {
			continue
		}
		vendeurs.ajouter(auteurDe(inv), ligne, montant)

		if ligne == LigneRemboursements {
			netParUtilisateur[auteurDe(inv)] -= montant
			creditNotesCount++
			refundsTotalTTC += montant
			rm := libelleMoyenRemboursement(inv)
			refundsByMethod[rm] += montant
			collectedByMethod[rm] -= montant
			if p := partsCartes[inv.Id]; p > 0 {
				cartes.Recreditees += p
				collectedByMethod[rm] += p
				vendeurs.cartes(auteurDe(inv), 0, p)
			}
			continue
		}

		// Même résolution que dans le Z : le X et le Z affichent la même
		// ventilation le même jour, ils ne peuvent pas la nommer autrement.
		method := libelleMoyenPaiement(inv)

		if ligne == LigneCreances {
			ligneCreances.ajouter(montant)
			collectedByMethod[method] += montant
			continue
		}

		if ligne == LigneAcomptes {
			depositsCount++
			depositsTTC += montant
			collectedByMethod[method] += montant
			if inv.GetString("invoice_type") == "deposit" {
				ajouterTVADAcompte(depositsVATByRateX, &depositsVATX, inv, +1)
			}
			continue
		}

		// ── Ligne 1 — ventes du jour : la seule qui porte du HT et de la TVA ──
		invoiceCount++
		totalHT += ht
		totalTVA += tva
		totalTTC += ttc
		netParUtilisateur[auteurDe(inv)] += ttc

		// Ventilation par customer_type (e-reporting) : elle suit la ligne 1,
		// et elle seule (décision 2 du contrat).
		custID := inv.GetString("customer")
		ct := getCustomerType(custID)
		// Tickets POS sans customer explicite → individual par defaut
		if inv.GetBool("is_pos_ticket") && custID == "" {
			ct = "individual"
		}
		ensureCustomerType(ct)
		byCustomerType[ct].Count++
		byCustomerType[ct].TotalHT += ht
		byCustomerType[ct].TotalTVA += tva
		byCustomerType[ct].TotalTTC += ttc

		if method != "" {
			totalsByMethod[method] += ttc
			collectedByMethod[method] += ttc
			if method == "especes" {
				cashFromSales += ttc
			}
		}
		if p := partsCartes[inv.Id]; p > 0 {
			cartes.Reglees += p
			collectedByMethod[method] -= p
			vendeurs.cartes(auteurDe(inv), p, 0)
		}

		vatBreakdown := inv.Get("vat_breakdown")
		if isVATBreakdownValid(vatBreakdown) {
			aggregateVATBreakdown(vatBreakdown, vatByRate)
		} else {
			aggregateVATFromItems(inv.Get("items"), vatByRate)
		}
	}

	// Ligne 5 — cartes cadeaux vendues dans la session.
	for _, vente := range ventesDeCartesDeLaSession(dao, sessionID) {
		ttc := vente.GetFloat("total_ttc")
		cartes.Vendues.ajouter(ttc)
		collectedByMethod[libelleMoyenPaiement(vente)] += ttc
		vendeurs.ajouter(auteurDe(vente), LigneCartesCadeaux, ttc)
	}
	cartes.arrondir()

	for u, v := range netParUtilisateur {
		netParUtilisateur[u] = roundAmount(v)
	}

	// Net by method = sales - refunds
	netByMethod := make(map[string]float64)
	for m, v := range totalsByMethod {
		netByMethod[m] = v
	}
	for m, r := range refundsByMethod {
		netByMethod[m] -= r
	}
	netTTC := roundAmount(totalTTC - refundsTotalTTC)

	// Arrondir byCustomerType
	for _, s := range byCustomerType {
		s.TotalHT = roundAmount(s.TotalHT)
		s.TotalTVA = roundAmount(s.TotalTVA)
		s.TotalTTC = roundAmount(s.TotalTTC)
	}

	// --- CASH MOVEMENTS (journal ligne par ligne) ---
	movements, err := dao.FindRecordsByFilter(
		"cash_movements",
		fmt.Sprintf("session = '%s'", sessionID),
		"created",
		0,
		0,
	)
	if err != nil {
		return nil, fmt.Errorf("erreur chargement mouvements: %w", err)
	}

	var cashIn, cashOut, safeDrop float64
	var movDetails []MovementDetail

	for _, mov := range movements {
		movType := mov.GetString("movement_type")
		amount := mov.GetFloat("amount")

		switch movType {
		case "cash_in":
			cashIn += amount
		case "cash_out":
			cashOut += amount
		case "refund_out":
			cashOut += amount
		case "safe_drop":
			safeDrop += amount
		}

		movDetails = append(movDetails, MovementDetail{
			ID:           mov.Id,
			MovementType: movType,
			Amount:       roundAmount(amount),
			Reason:       mov.GetString("reason"),
			CreatedAt:    parsePocketBaseDate(mov.GetString("created")),
			RelatedDoc:   mov.GetString("related_invoice"),
			CreatedBy:    mov.GetString("created_by"),
		})
	}

	movementsTotal := cashIn - cashOut - safeDrop
	openingFloat := session.GetFloat("opening_float")
	expectedCash := openingFloat + movementsTotal
	openedAt := parsePocketBaseDate(session.GetString("opened_at"))

	// Arrondi final
	totalHT = roundAmount(totalHT)
	totalTVA = roundAmount(totalTVA)
	totalTTC = roundAmount(totalTTC)
	refundsTotalTTC = roundAmount(refundsTotalTTC)
	cashIn = roundAmount(cashIn)
	cashOut = roundAmount(cashOut)
	safeDrop = roundAmount(safeDrop)
	movementsTotal = roundAmount(movementsTotal)
	expectedCash = roundAmount(expectedCash)
	cashFromSales = roundAmount(cashFromSales)
	openingFloat = roundAmount(openingFloat)
	depositsTTC = roundAmount(depositsTTC)
	ligneCreances.arrondir()
	for k, v := range collectedByMethod {
		collectedByMethod[k] = roundAmount(v)
	}
	collectedTTC := roundAmount(totalTTC + ligneCreances.TTC + depositsTTC - refundsTotalTTC +
		cartes.ajustementEncaisse())

	for k, v := range totalsByMethod {
		totalsByMethod[k] = roundAmount(v)
	}
	for k, v := range refundsByMethod {
		refundsByMethod[k] = roundAmount(v)
	}
	for k, v := range netByMethod {
		netByMethod[k] = roundAmount(v)
	}
	for k, v := range vatByRate {
		v.BaseHT = roundAmount(v.BaseHT)
		v.VATAmount = roundAmount(v.VATAmount)
		v.TotalTTC = roundAmount(v.TotalTTC)
		vatByRate[k] = v
	}

	rapport := &RapportX{
		ReportType:  "x",
		GeneratedAt: time.Now(),
		Session: SessionInfo{
			ID:           session.Id,
			CashRegister: session.GetString("cash_register"),
			OpenedAt:     openedAt,
			Status:       sessionStatus,
		},
		OpeningFloat: openingFloat,
		Sales: SalesSummaryX{
			InvoiceCount:   invoiceCount,
			TotalHT:        totalHT,
			TotalTVA:       totalTVA,
			TotalTTC:       totalTTC,
			ByMethod:       totalsByMethod,
			VATByRate:      vatByRate,
			NetByMethod:    netByMethod,
			NetTTC:         netTTC,
			ByCustomerType: byCustomerType,
			NetTTCByUser:   netParUtilisateur,
			ByUser:         vendeurs.liste(),

			SchemaVersion:               ZSchemaVersionCourante,
			DepositsCount:               depositsCount,
			DepositsTTC:                 depositsTTC,
			DepositsVAT:                 roundAmount(depositsVATX),
			DepositsVATByRate:           depositsVATByRateX,
			CollectedTTC:                collectedTTC,
			CollectedByMethod:           collectedByMethod,
			CollectedFromReceivables:    ligneCreances,
			CollectedFromReceivablesTTC: ligneCreances.TTC,
			RefundsTTC:                  refundsTotalTTC,

			GiftCardsSold:          cartes.Vendues,
			GiftCardsSoldTTC:       cartes.Vendues.TTC,
			GiftCardsRedeemedTTC:   cartes.Reglees,
			GiftCardsRecreditedTTC: cartes.Recreditees,
		},
		Refunds: RefundsSummaryX{
			CreditNotesCount: creditNotesCount,
			TotalTTC:         refundsTotalTTC,
			ByMethod:         refundsByMethod,
		},
		Movements: MovementsSummaryX{
			CashIn:   cashIn,
			CashOut:  cashOut,
			SafeDrop: safeDrop,
			Total:    movementsTotal,
			Details:  movDetails,
		},
		ExpectedCash: ExpectedCashSummary{
			OpeningFloat: openingFloat,
			SalesCash:    cashFromSales,
			Movements:    movementsTotal,
			Total:        expectedCash,
		},
		Note: "Lecture intermediaire - La caisse reste ouverte",
	}

	return rapport, nil
}

// abs helper (si tu ne l’as pas déjà dans ce fichier)
func abs(v float64) float64 {
	if v < 0 {
		return -v
	}
	return v
}

// roundAmount arrondit proprement à 2 décimales pour éviter les .9999999998
func roundAmount(val float64) float64 {
	return math.Round(val*100) / 100
}

// ============================================================================
// LA PÉRIODE QUE COUVRE UN RAPPORT Z
// ============================================================================
//
// Un Z ne couvre pas SA DATE, il couvre LA PÉRIODE ÉCOULÉE DEPUIS LA CLÔTURE
// PRÉCÉDENTE. C'est la décision du 24 août 2026, et elle vient d'une mesure :
// la caisse n'est clôturée qu'un jour sur trois, et une session est restée
// ouverte du 6 au 19 août. Sous l'ancienne règle — un Z ne prenait que le hors
// caisse encaissé à sa propre date — le Z-2026-000045 comptait ses 19 tickets
// des cinq journées couvertes, mais IGNORAIT 3 159,08 € de factures encaissées
// les 6, 7 et 18 août. Cet argent n'entrait dans aucun rapport, jamais.
//
// Avec des bornes qui se touchent, la couverture est continue : tout document
// encaissé entre deux clôtures entre dans exactement une, sans trou ni double
// comptage. Le premier Z d'une caisse n'a pas de borne basse — il absorbe donc
// tout ce qui précède, ce qui est le comportement voulu : rien ne doit rester
// avant la première clôture.
//
// ⚠️ Une seule fonction calcule ces bornes, et GenerateRapportZ comme z-repair
// l'appellent. Les recalculer séparément, c'est reproduire la régression du
// 20 mai à l'échelle du découpage plutôt qu'à celle du calcul.
func bornesDeLaPeriodeZ(
	app *pocketbase.PocketBase,
	cashRegisterID string,
	date string,
) (debut string, fin string, err error) {
	jourDuZ, err := time.Parse("2006-01-02", date)
	if err != nil {
		return "", "", fmt.Errorf("format de date invalide: %w", err)
	}
	fin = jourDuZ.Add(24*time.Hour).Format("2006-01-02") + " 00:00:00"

	precedents, err := app.Dao().FindRecordsByFilter(
		"z_reports",
		fmt.Sprintf("cash_register = '%s' && date < '%s 00:00:00'", cashRegisterID, date),
		"-date", 1, 0,
	)
	if err != nil {
		return "", "", fmt.Errorf("recherche de la clôture précédente: %w", err)
	}

	if len(precedents) == 0 {
		// Aucune clôture avant : la période remonte aussi loin que les documents.
		return "0001-01-01 00:00:00", fin, nil
	}

	veille := jourDe(precedents[0].GetString("date"))
	borne, err := time.Parse("2006-01-02", veille)
	if err != nil {
		return "", "", fmt.Errorf("date illisible sur %s: %w",
			precedents[0].GetString("number"), err)
	}
	// La borne basse commence au lendemain de la clôture précédente : les deux
	// périodes se touchent sans se recouvrir.
	return borne.Add(24*time.Hour).Format("2006-01-02") + " 00:00:00", fin, nil
}

// ============================================================================
// loadB2BDocumentsForDay charge les factures B2B payées ET les avoirs B2B émis
// dans la journée. Ces documents n'ont PAS de session caisse.
//
// Factures/acomptes : filtrés par is_paid = true && paid_at dans la plage
// Avoirs B2B        : filtrés par date dans la plage (un avoir est émis, pas "payé")
// ============================================================================
func loadB2BInvoicesForDay(app *pocketbase.PocketBase, ownerCompany, dateStartStr, dateEndStr string) ([]*models.Record, error) {
	dao := app.Dao()

	// 1. Factures et acomptes B2B encaissés ce jour
	invoiceFilter := fmt.Sprintf(
		// Ticket Z-3 : plus de `original_invoice_id = ''` ici. Ce filtre disait
		// vouloir écarter les conversions de ticket, mais écartait AUSSI les
		// acomptes et les factures de solde, qui portent le même champ. La
		// sélection ramène donc tout, et le classificateur (z_lignes.go) écarte
		// nommément les seules conversions, en résolvant l'origine vers
		// is_pos_ticket.
		"owner_company = '%s' && is_pos_ticket = false && is_paid = true && paid_at >= '%s' && paid_at < '%s' && status != 'draft' && (invoice_type = 'invoice' || invoice_type = 'deposit')",
		ownerCompany, dateStartStr, dateEndStr,
	)
	invoices, err := dao.FindRecordsByFilter("invoices", invoiceFilter, "paid_at", 0, 0)
	if err != nil {
		return nil, fmt.Errorf("erreur chargement factures B2B: %w", err)
	}

	// 2. Avoirs B2B émis ce jour (is_pos_ticket = false, invoice_type = credit_note)
	creditFilter := fmt.Sprintf(
		"owner_company = '%s' && is_pos_ticket = false && invoice_type = 'credit_note' && date >= '%s' && date < '%s' && status != 'draft'",
		ownerCompany, dateStartStr[:10], dateEndStr[:10],
	)
	credits, err := dao.FindRecordsByFilter("invoices", creditFilter, "date", 0, 0)
	if err != nil {
		// Non-fatal
		fmt.Printf("⚠️ Erreur chargement avoirs B2B (non-fatal): %v\n", err)
		credits = nil
	}

	all := append(invoices, credits...)
	fmt.Printf("💼 B2B jour %s: %d factures/acomptes encaissés, %d avoirs\n",
		dateStartStr[:10], len(invoices), len(credits))
	return all, nil
}

// aggregateInvoiceIntoTotals agrège une facture (POS ou B2B) dans les accumulateurs.
// Centralise la logique partagée entre le bloc session et le bloc B2B.
func aggregateInvoiceIntoTotals(
	inv *models.Record,
	totalHT, totalTVA, totalTTC *float64,
	totalsByMethod map[string]float64,
	globalVATByRate map[string]VATDetail,
	totalDiscounts *float64,
) {
	ht := inv.GetFloat("total_ht")
	tva := inv.GetFloat("total_tva")
	ttc := inv.GetFloat("total_ttc")

	*totalHT += ht
	*totalTVA += tva
	*totalTTC += ttc

	method := libelleMoyenPaiement(inv)
	if method != "" {
		totalsByMethod[method] += ttc
	}

	vatBreakdown := inv.Get("vat_breakdown")
	if isVATBreakdownValid(vatBreakdown) {
		aggregateVATBreakdown(vatBreakdown, globalVATByRate)
	} else {
		aggregateVATFromItems(inv.Get("items"), globalVATByRate)
	}

	cartDiscount := inv.GetFloat("cart_discount_ttc")
	lineDiscounts := inv.GetFloat("line_discounts_total_ttc")
	*totalDiscounts += cartDiscount + lineDiscounts
}

// ============================================================================
// RAPPORT Z - VERSION AMÉLIORÉE
// ============================================================================

type RapportZ struct {
	ReportType   string             `json:"report_type"`
	GeneratedAt  time.Time          `json:"generated_at"`
	Number       string             `json:"number"`          // 🆕 Z-2025-000001
	SequenceNum  int                `json:"sequence_number"` // 🆕
	Hash         string             `json:"hash"`            // 🆕
	PreviousHash string             `json:"previous_hash"`   // 🆕
	CashRegister CashRegisterInfo   `json:"cash_register"`
	Date         string             `json:"date"`
	FiscalYear   int                `json:"fiscal_year"` // 🆕
	Sessions     []SessionSummary   `json:"sessions"`
	DailyTotals  DailyTotalsSummary `json:"daily_totals"`
	Note         string             `json:"note"`
	IsLocked     bool               `json:"is_locked"`
	ZReportId    string             `json:"z_report_id"` // 🆕 ID en BDD
}

type CashRegisterInfo struct {
	ID   string `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}

type SessionSummary struct {
	ID                string               `json:"id"`
	OpenedAt          time.Time            `json:"opened_at"`
	ClosedAt          time.Time            `json:"closed_at"`
	OpenedBy          string               `json:"opened_by"`
	OpenedByName      string               `json:"opened_by_name"`
	ClosedBy          string               `json:"closed_by"`
	ClosedByName      string               `json:"closed_by_name"`
	InvoiceCount      int                  `json:"invoice_count"`
	TotalHT           float64              `json:"total_ht"`  // 🆕
	TotalTVA          float64              `json:"total_tva"` // 🆕
	TotalTTC          float64              `json:"total_ttc"`
	OpeningFloat      float64              `json:"opening_float"`
	ExpectedCashTotal float64              `json:"expected_cash_total"`
	CountedCashTotal  float64              `json:"counted_cash_total"`
	CashDifference    float64              `json:"cash_difference"`
	TotalsByMethod    map[string]float64   `json:"totals_by_method"`
	VATByRate         map[string]VATDetail `json:"vat_by_rate"` // 🆕
}

// SalesDocument est une pièce de la ligne 1 — une vente du jour, telle que le
// rapport l'a agrégée au moment de sa clôture.
//
// Contrat du 28 août 2026. La liste est STOCKÉE dans le document et HACHÉE, et
// non rechargée à l'affichage : jusqu'ici le PDF listait les tickets en
// interrogeant /api/pos/session/:id/tickets à l'impression, si bien qu'un
// document modifié après la clôture changeait le PDF sans rompre la chaîne
// d'intégrité. Une pièce citée dans un document scellé doit être celle qui a
// été comptée, pas celle qu'on retrouve aujourd'hui.
//
// Élargie le 28 août 2026 aux QUATRE lignes, sur le modèle du journal des
// ventes : `Kind` est la nature (`ticket`, `facture`, `acompte`, `solde`,
// `avoir`) et `Line` la ligne du Z où la pièce a été comptée. Les deux viennent
// des fonctions déjà partagées — `natureDe`, `heureDe` (journal.go) et
// `LigneZ.String()` (z_lignes.go) : le Z et le journal nomment les mêmes choses
// des mêmes mots, parce qu'ils appellent le même code.
//
// `TotalTTC` est le montant COMPTÉ dans sa ligne, pas le total du document :
// pour une parente amputée de ses acomptes, les deux diffèrent. Pour les lignes
// 2 à 4, `TotalHT` et `TotalTVA` valent 0 — ces lignes sont en TTC seul, et
// leur donner une base HT rouvrirait l'addition que le contrat interdit.
//
// `Customer` est FIGÉ à la clôture. Un client renommé ou effacé gardera son
// ancien nom dans les Z passés : c'est ce qu'on attend d'un document scellé,
// et c'est une donnée nominative de plus dans z_reports.
type SalesDocument struct {
	ID       string  `json:"id"`
	Number   string  `json:"number"`
	Kind     string  `json:"kind"`
	Line     string  `json:"line"`
	Customer string  `json:"customer"`
	IssuedAt string  `json:"issued_at"`
	Heure    string  `json:"heure"`
	Method   string  `json:"method"`
	TotalHT  float64 `json:"total_ht"`
	TotalTVA float64 `json:"total_tva"`
	TotalTTC float64 `json:"total_ttc"`
}

type DailyTotalsSummary struct {
	SessionsCount int `json:"sessions_count"`
	InvoiceCount  int `json:"invoice_count"`
	// ── Les deux populations de la ligne 1 (contrat du 28 août 2026) ────────
	// InvoiceCount ne change ni de nom ni de valeur : il reste le nombre de
	// documents de la ligne 1. Les deux champs ci-dessous le SCINDENT, parce
	// que le commerçant ne compte pas de la même façon ce qui est passé au
	// comptoir et ce qui a été facturé hors caisse.
	//
	// Invariant : PosTicketCount + ExternalInvoiceCount = InvoiceCount. Ni les
	// avoirs (ligne 4), ni les conversions de ticket (LigneAucune), ni les
	// créances (ligne 2), ni les acomptes (ligne 3) n'entrent dans l'un des
	// trois. Gardiens : cash_reports_test.go.
	PosTicketCount       int `json:"pos_ticket_count"`
	ExternalInvoiceCount int `json:"external_invoice_count"`

	// Le détail derrière ces deux nombres, dans un ordre stable (date, numéro,
	// id) — l'ordre EST une condition du hash : FindRecordsByFilter n'en promet
	// aucun, et deux rejeux ne doivent pas produire deux hash.
	SalesDocuments      []SalesDocument                 `json:"sales_documents"`
	TotalHT             float64                         `json:"total_ht"`
	TotalTVA            float64                         `json:"total_tva"`
	TotalTTC            float64                         `json:"total_ttc"`
	NetTTC              float64                         `json:"net_ttc"`
	ByMethod            map[string]float64              `json:"by_method"`
	VATByRate           map[string]VATDetail            `json:"vat_by_rate"`
	TotalCashExpected   float64                         `json:"total_cash_expected"`
	TotalCashCounted    float64                         `json:"total_cash_counted"`
	TotalCashDifference float64                         `json:"total_cash_difference"`
	TotalDiscounts      float64                         `json:"total_discounts"`
	CreditNotesCount    int                             `json:"credit_notes_count"`
	CreditNotesTotal    float64                         `json:"credit_notes_total"`
	RefundsByMethod     map[string]float64              `json:"refunds_by_method"`
	NetByMethod         map[string]float64              `json:"net_by_method"`
	ByCustomerType      map[string]*CustomerTypeSummary `json:"by_customer_type"`

	// ── Le total encaissé, et les quatre lignes qui l'expliquent ────────────
	// Contrat du 23 août 2026 (04-refonte-du-z.md, §1 et §3 décision 1).
	//
	// TotalHT / TotalTVA / TotalTTC ci-dessus ne portent plus que la LIGNE 1,
	// les ventes du jour : tickets de la session, plus factures hors caisse
	// émises ET encaissées le même jour. C'est la seule grandeur du Z qui soit
	// du chiffre d'affaires, et la seule qui ait une base HT — c'est elle que le
	// comptable reprend, et elle seule que ventile ByCustomerType (décision 2).
	//
	// Les trois autres lignes sont en TTC seul : sans base HT, elles ne peuvent
	// pas se confondre avec du chiffre d'affaires ni s'y additionner par
	// accident.
	SchemaVersion               int                `json:"schema_version"`
	CollectedTTC                float64            `json:"collected_ttc"`
	CollectedByMethod           map[string]float64 `json:"collected_by_method"`
	CollectedFromReceivables    LigneTTC           `json:"collected_from_receivables"`
	CollectedFromReceivablesTTC float64            `json:"collected_from_receivables_ttc"`
	CollectedDeposits           LigneTTC           `json:"collected_deposits"`
	CollectedDepositsTTC        float64            `json:"collected_deposits_ttc"`
	RefundsTTC                  float64            `json:"refunds_ttc"`

	// ── Les cartes cadeaux (schema_version 9, 8 décembre 2026, z_cartes.go)
	// Ligne 5 en TTC seul, puis les deux parts qui corrigent l'encaissé.
	// Comme `deposits_vat`, ces champs vivent dans `full_report` et dans le
	// hash, sans colonne : rien ne les requête en SQL.
	GiftCardsSold          LigneTTC `json:"gift_cards_sold"`
	GiftCardsSoldTTC       float64  `json:"gift_cards_sold_ttc"`
	GiftCardsRedeemedTTC   float64  `json:"gift_cards_redeemed_ttc"`
	GiftCardsRecreditedTTC float64  `json:"gift_cards_recredited_ttc"`

	// ── LA TVA DES ACOMPTES, ET ELLE SEULE (schema_version 7, 1er sept. 2026)
	//
	// La TVA d'un acompte devient exigible à SON ENCAISSEMENT — CGI
	// art. 269-2-a bis, livraisons de biens, depuis le 1er janvier 2023. Elle
	// est donc due au titre du mois de l'acompte, et non à la livraison.
	// Jusqu'ici le Z ne la portait nulle part : la ligne 3 est en TTC seul, et
	// un comptable qui reprend `total_tva` ne la voyait pas.
	//
	// ⚠️ ELLE RESTE HORS DE `TotalTVA`, ET C'EST DÉLIBÉRÉ. L'y verser romprait
	// `TotalHT + TotalTVA = TotalTTC` — sur la journée du 31 août 2026 : 2,42
	// + 0,48 = 2,90, et y ajouter les 3,34 € de l'acompte ACC-2026-000021
	// donnerait 2,42 + 3,82 ≠ 2,90. Sur un document que le comptable
	// additionne, un triplet incohérent est pire qu'une TVA absente. Et verser
	// aussi le HT et le TTC de l'acompte dans la ligne 1 appellerait « ventes
	// du jour » un encaissement qui n'est pas du chiffre d'affaires — la
	// séparation même que le contrat des quatre lignes protège.
	//
	// PÉRIMÈTRE — les `invoice_type = 'deposit'` seuls. Depuis le contrat 8 la
	// ligne 3 ne regroupe plus que DEUX documents (z_lignes.go) : l'acompte et
	// la parente amputée. La facture de solde en est sortie pour la ligne 1 :
	// elle facture une livraison, sa TVA est du chiffre d'affaires du jour et
	// elle est portée par `TotalTVA`. Rien n'est déclaré deux fois, parce que
	// cette TVA est déjà NETTE des acomptes (deposit.go:455-459,
	// `balanceTVA = balanceDue − balanceHT`) : sur le dossier
	// FAC-2026-000286, 1,67 € en `DepositsVAT` + 3,31 € en `TotalTVA` = les
	// 4,98 € du dossier, au centime.
	//
	// Un acompte REMBOURSÉ retire sa TVA, au jour de l'avoir : une TVA
	// encaissée puis rendue ne reste pas déclarée.
	DepositsVAT       float64              `json:"deposits_vat"`
	DepositsVATByRate map[string]VATDetail `json:"deposits_vat_by_rate"`
}

// ZSchemaVersionCourante dit sous quelle règle un rapport a été produit.
// 1 = règle d'origine ; 2 = contrat « un total, quatre lignes » du 23 août 2026 ;
// 3 = contrat du 27 août 2026, où le Z ne porte plus le rapprochement espèces ;
// 4 = contrat du 28 août 2026, où le Z ne porte plus le détail par session mais
// compte séparément ses tickets et ses factures hors caisse ; 5 = même jour, le
// Z porte en outre la LISTE des documents de sa ligne 1 ; 6 = la liste couvre
// les QUATRE lignes, avec heure, client et ligne — le modèle du journal ;
// 7 = contrat du 1er septembre 2026, où le Z déclare la TVA des ACOMPTES
// encaissés, dans un bloc à part et JAMAIS dans total_tva ;
// 8 = même jour, la facture de SOLDE quitte la ligne 3 pour la ligne 1 — elle
// facture une livraison, donc du chiffre d'affaires, et sa TVA entre dans
// total_tva ; 9 = contrat du 8 décembre 2026 (z_cartes.go) : la vente de
// cartes cadeaux est une ligne 5 en TTC seul, et la part d'un ticket payée par
// carte — déjà encaissée à la vente de la carte — sort de l'encaissé.
// Sous les versions 1 à 7, le CA d'un dossier acompte/solde
// n'était reconnu NULLE PART : la parente est hors lignes, l'acompte et le
// solde étaient en TTC seul. Les rapports antérieurs ne sont PAS rejoués et
// se relisent sous leur propre règle (arbitré le 1er septembre 2026).
// Sans elle, un Z relu dans six mois ne dirait pas ce que son total_ht recouvre,
// ni si l'absence de rapprochement est un contrat ou une donnée perdue.
//
// ⚠️ Elle entre dans computeZReportHash : la faire passer de 2 à 3 refait les
// hash de tous les rapports rejoués, sans déplacer un centime — le
// rapprochement, lui, n'a jamais été haché (voir z_repair.go, « Écrire dès que
// le CONTENU diffère »).
const ZSchemaVersionCourante = ZSchemaCartesCadeaux

// ============================================================================
// AGRÉGATION D'UN RAPPORT Z
// ============================================================================
//
// aggregateZ calcule les totaux d'un Z depuis les documents sources : tickets
// POS rattachés aux sessions fournies, factures et acomptes B2B encaissés dans
// la journée, avoirs des deux origines.
//
// Extraite de GenerateRapportZ le 23 août 2026 pour être PARTAGÉE avec la
// commande de réparation (backend/cmd/z-repair). C'est délibéré : une seconde
// implémentation des mêmes règles est précisément ce qui a produit la régression
// du 20 mai — deux chemins d'agrégation qui divergent en silence.
//
// Ne dépend d'aucun état du rapport : ni numéro, ni hash, ni date de génération.
// Rejouable à volonté, sans effet de bord.
type ZAggregation struct {
	Sessions    []SessionSummary
	SessionIDs  []string
	DailyTotals DailyTotalsSummary
}

func aggregateZ(
	app *pocketbase.PocketBase,
	sessions []*models.Record,
	ownerCompany string,
	dateStartStr string,
	dateEndStr string,
) (*ZAggregation, error) {
	dao := app.Dao()

	var sessionsSummaries []SessionSummary
	var sessionIds []string
	var totalInvoiceCount int
	// La liste des pièces de la ligne 1, remplie dans les deux boucles
	// ci-dessous puis triée. Un document n'y entre que s'il est compté.
	salesDocuments := make([]SalesDocument, 0)
	var totalHT, totalTVA, totalTTC float64
	var totalCashExpected, totalCashCounted, totalCashDifference float64
	var totalDiscounts float64
	var creditNotesCount int
	var creditNotesTotal float64
	totalsByMethod := make(map[string]float64)
	refundsByMethod := make(map[string]float64)
	globalVATByRate := make(map[string]VATDetail)

	// ── Les quatre lignes du contrat ────────────────────────────────────────
	// Ligne 1 : totalHT / totalTVA / totalTTC ci-dessus.
	// Lignes 2 et 3 : TTC seul. Ligne 4 : creditNotesTotal, en déduction.
	// collectedByMethod ventile le TOTAL encaissé — les quatre lignes — par
	// moyen de paiement. C'est le nombre que le commerçant reconnaît, celui qui
	// doit correspondre à son tiroir et à sa banque ; totalsByMethod, lui, reste
	// la ventilation de la seule ligne 1, pour que le rapport continue d'égaler
	// la somme de ses propres ventilations.
	var ligneCreances, ligneAcomptes LigneTTC
	// Ligne 5 et parts réglées / recréditées par cartes cadeaux (contrat 9).
	var cartes cartesDuJour

	// La TVA des acomptes encaissés — hors de totalTVA, toujours (§ struct).
	var depositsVAT float64
	depositsVATByRate := map[string]VATDetail{}
	collectedByMethod := make(map[string]float64)

	// Cache customer_type pour la ventilation e-reporting (Z)
	customerTypeCacheZ := make(map[string]string)
	getCustomerTypeZ := func(customerID string) string {
		if customerID == "" {
			return "individual"
		}
		if ct, ok := customerTypeCacheZ[customerID]; ok {
			return ct
		}
		cust, err := dao.FindRecordById("customers", customerID)
		if err != nil || cust == nil {
			customerTypeCacheZ[customerID] = "individual"
			return "individual"
		}
		ct := cust.GetString("customer_type")
		if ct == "" {
			ct = "individual"
		}
		customerTypeCacheZ[customerID] = ct
		return ct
	}
	nomDuClient := resolveurNomClient(app)
	globalByCustomerType := make(map[string]*CustomerTypeSummary)
	ensureGlobalCustomerType := func(ct string) {
		if _, ok := globalByCustomerType[ct]; !ok {
			globalByCustomerType[ct] = &CustomerTypeSummary{}
		}
	}

	for _, session := range sessions {
		sessionId := session.Id
		sessionIds = append(sessionIds, sessionId)
		openingFloat := session.GetFloat("opening_float")
		countedCash := session.GetFloat("counted_cash_total")

		openedById := session.GetString("opened_by")
		closedById := session.GetString("closed_by")
		openedByName := getUserName(app, openedById)
		closedByName := getUserName(app, closedById)

		// ─────────────────────────────────────────────────────────────────
		// Charger les factures de la session
		// ─────────────────────────────────────────────────────────────────

		invoices, err := dao.FindRecordsByFilter(
			"invoices",
			fmt.Sprintf("session = '%s' && is_pos_ticket = true && status != 'draft'", sessionId),
			"",
			0,
			0,
		)

		// Ce que les cartes cadeaux ont payé ou reçu, par document (z_cartes.go).
		partsCartes := partsCartesDeLaSession(dao, sessionId)

		var invoiceCount int
		var sessionHT, sessionTVA, sessionTTC float64
		var cashFromSales float64
		sessionMethodTotals := make(map[string]float64)
		sessionRefundsByMethod := make(map[string]float64)
		sessionVATByRate := make(map[string]VATDetail)

		if err == nil {
			for _, inv := range invoices {
				invType := inv.GetString("invoice_type")

				// Comptabiliser les avoirs séparément
				if invType == "credit_note" {
					creditNotesCount++

					// ✅ on stocke en positif (pour affichage + agrégats)
					amt := inv.GetFloat("total_ttc")
					if amt < 0 {
						amt = -amt
					}
					creditNotesTotal += amt

					// ✅ remboursements par mode
					rm := libelleMoyenRemboursement(inv)
					sessionRefundsByMethod[rm] += amt
					refundsByMethod[rm] += amt

					salesDocuments = append(salesDocuments, SalesDocument{
						ID:       inv.Id,
						Number:   inv.GetString("number"),
						Kind:     natureDe(inv),
						Line:     LigneRemboursements.String(),
						Customer: nomDuClient(inv.GetString("customer")),
						IssuedAt: inv.GetString("date"),
						Heure:    heureDe(inv),
						Method:   rm,
						TotalTTC: roundAmount(amt),
					})
					// Ligne 4 : les remboursements viennent EN DÉDUCTION du
					// total encaissé.
					collectedByMethod[rm] -= amt
					// … sauf la part RECRÉDITÉE sur une carte : rien n'est sorti
					// du tiroir (contrat 9).
					if p := partsCartes[inv.Id]; p > 0 {
						cartes.Recreditees += p
						collectedByMethod[rm] += p
					}

					continue
				}

				invoiceCount++
				ht := inv.GetFloat("total_ht")
				tva := inv.GetFloat("total_tva")
				ttc := inv.GetFloat("total_ttc")

				sessionHT += ht
				sessionTVA += tva
				sessionTTC += ttc

				// Agréger la TVA pour le détail de session uniquement
				vatBreakdown := inv.Get("vat_breakdown")
				if isVATBreakdownValid(vatBreakdown) {
					aggregateVATBreakdown(vatBreakdown, sessionVATByRate)
				} else {
					aggregateVATFromItems(inv.Get("items"), sessionVATByRate)
				}

				method := libelleMoyenPaiement(inv)
				if method != "" {
					sessionMethodTotals[method] += ttc
					collectedByMethod[method] += ttc
					if method == "especes" {
						cashFromSales += ttc
					}
				}
				// La part payée par carte cadeau a été encaissée à la VENTE de
				// la carte : elle sort de l'encaissé du jour (contrat 9). Le
				// ticket, lui, reste entier en ligne 1.
				if p := partsCartes[inv.Id]; p > 0 {
					cartes.Reglees += p
					collectedByMethod[method] -= p
				}

				salesDocuments = append(salesDocuments, SalesDocument{
					ID:       inv.Id,
					Number:   inv.GetString("number"),
					Kind:     "ticket",
					Line:     LigneVentesDuJour.String(),
					Customer: nomDuClient(inv.GetString("customer")),
					IssuedAt: inv.GetString("date"),
					Heure:    heureDe(inv),
					Method:   libelleMoyenPaiement(inv),
					TotalHT:  roundAmount(ht),
					TotalTVA: roundAmount(tva),
					TotalTTC: roundAmount(ttc),
				})

				// Déléguer l'agrégation globale (totaux, VAT global, remises, moyens)
				aggregateInvoiceIntoTotals(
					inv,
					&totalHT, &totalTVA, &totalTTC,
					totalsByMethod,
					globalVATByRate,
					&totalDiscounts,
				)

				// Ventilation par customer_type (e-reporting)
				// Tickets POS : customer peut etre vide → individual par defaut
				ctZ := "individual"
				if custID := inv.GetString("customer"); custID != "" {
					ctZ = getCustomerTypeZ(custID)
				}
				ensureGlobalCustomerType(ctZ)
				globalByCustomerType[ctZ].Count++
				globalByCustomerType[ctZ].TotalHT += inv.GetFloat("total_ht")
				globalByCustomerType[ctZ].TotalTVA += inv.GetFloat("total_tva")
				globalByCustomerType[ctZ].TotalTTC += inv.GetFloat("total_ttc")
			}
		}

		// ─────────────────────────────────────────────────────────────────
		// Ligne 5 — cartes cadeaux vendues dans la session (contrat 9)
		// ─────────────────────────────────────────────────────────────────

		for _, vente := range ventesDeCartesDeLaSession(dao, sessionId) {
			ttc := vente.GetFloat("total_ttc")
			moyen := libelleMoyenPaiement(vente)
			cartes.Vendues.ajouter(ttc)
			collectedByMethod[moyen] += ttc
			salesDocuments = append(salesDocuments, SalesDocument{
				ID:       vente.Id,
				Number:   vente.GetString("number"),
				Kind:     "carte_cadeau",
				Line:     LigneCartesCadeaux.String(),
				Customer: nomDuClient(vente.GetString("customer")),
				IssuedAt: vente.GetString("date"),
				Heure:    heureDe(vente),
				Method:   moyen,
				TotalTTC: roundAmount(ttc),
			})
		}

		// ─────────────────────────────────────────────────────────────────
		// Mouvements de caisse
		// ─────────────────────────────────────────────────────────────────

		movements, _ := dao.FindRecordsByFilter(
			"cash_movements",
			fmt.Sprintf("session = '%s'", sessionId),
			"",
			0,
			0,
		)

		var movementsTotal float64
		for _, mov := range movements {
			movType := mov.GetString("movement_type")
			amount := mov.GetFloat("amount")

			switch movType {
			case "cash_in":
				movementsTotal += amount
			case "cash_out", "refund_out", "safe_drop":
				// ⚠️ `refund_out` MANQUAIT ici, et lui seul : un remboursement en
				// espèces sortait du tiroir sans que le Z le retranche de ses
				// espèces attendues, qui s'en trouvaient surestimées d'autant.
				// GenerateRapportX le déduisait déjà (`cashOut += amount`, plus
				// haut dans ce fichier), et le contrat l'écrit noir sur blanc :
				// « fonds de caisse + cash_in − cash_out − refund_out −
				// safe_drop » (04-refonte-du-z.md, §1). Les deux rapports se
				// contredisaient donc sur le seul chiffre que le commerçant
				// vérifie contre son tiroir.
				//
				// Portée mesurée le 24 août 2026 : 10 mouvements, 500,40 €. Deux
				// rapports Z seulement en portaient l'erreur, pour 18,90 € — mais
				// 481,50 € dormaient dans des sessions jamais clôturées, et
				// seraient entrés tels quels dans leurs futurs Z.
				movementsTotal -= amount
			case "adjustment":
				movementsTotal += amount
			}
		}

		// ─────────────────────────────────────────────────────────────────
		// Calcul des espèces
		// ─────────────────────────────────────────────────────────────────

		expectedCash := openingFloat + movementsTotal
		cashDiff := countedCash - expectedCash

		if countedCash == 0 {
			countedCash = expectedCash
			cashDiff = 0
		}

		totalInvoiceCount += invoiceCount
		// ⚠️ Ne PAS ajouter sessionHT/TVA/TTC ici : chaque ticket a déjà été
		// versé dans totalHT/totalTVA/totalTTC par aggregateInvoiceIntoTotals,
		// dans la boucle ci-dessus. Les accumulateurs de session ne servent qu'au
		// bloc « Détail des sessions » du rapport.
		//
		// C'est la régression du 20 mai 2026 (commit 156692e, « fix b2b to
		// facture ») : le partage de l'agrégation avec les factures B2B a ajouté
		// aggregateInvoiceIntoTotals sans retirer ces trois lignes. Les tickets
		// POS ont été comptés deux fois du Z-022 au Z-045, alors que la
		// ventilation TVA et les moyens de paiement ne l'étaient qu'une fois.
		// Gardiens : cash_reports_test.go.
		totalCashExpected += expectedCash
		totalCashCounted += countedCash
		totalCashDifference += cashDiff

		openedAt := parsePocketBaseDate(session.GetString("opened_at"))
		closedAt := parsePocketBaseDate(session.GetString("closed_at"))

		// ✅ FIX: Arrondir les montants de session à 2 décimales
		sessionHT = roundAmount(sessionHT)
		sessionTVA = roundAmount(sessionTVA)
		sessionTTC = roundAmount(sessionTTC)
		expectedCash = roundAmount(expectedCash)
		countedCash = roundAmount(countedCash)
		cashDiff = roundAmount(cashDiff)
		openingFloat = roundAmount(openingFloat)

		// Arrondir les montants dans les maps de session
		for k, v := range sessionMethodTotals {
			sessionMethodTotals[k] = roundAmount(v)
		}
		for k, v := range sessionRefundsByMethod {
			sessionRefundsByMethod[k] = roundAmount(v)
		}
		for k, v := range sessionVATByRate {
			v.BaseHT = roundAmount(v.BaseHT)
			v.VATAmount = roundAmount(v.VATAmount)
			v.TotalTTC = roundAmount(v.TotalTTC)
			sessionVATByRate[k] = v
		}

		sessionsSummaries = append(sessionsSummaries, SessionSummary{
			ID:                session.Id,
			OpenedAt:          openedAt,
			ClosedAt:          closedAt,
			OpenedBy:          openedById,
			OpenedByName:      openedByName,
			ClosedBy:          closedById,
			ClosedByName:      closedByName,
			InvoiceCount:      invoiceCount,
			TotalHT:           sessionHT,
			TotalTVA:          sessionTVA,
			TotalTTC:          sessionTTC,
			OpeningFloat:      openingFloat,
			ExpectedCashTotal: expectedCash,
			CountedCashTotal:  countedCash,
			CashDifference:    cashDiff,
			TotalsByMethod:    sessionMethodTotals,
			VATByRate:         sessionVATByRate,
		})

		fmt.Printf("📊 Session %s: %d tickets, %.2f € HT, %.2f € TVA, %.2f € TTC\n",
			sessionId, invoiceCount, sessionHT, sessionTVA, sessionTTC)
	}

	// ═══════════════════════════════════════════════════════════════════════
	// 4b. AGRÉGER LES FACTURES B2B PAYÉES CE JOUR
	// Ces factures ne sont pas liées à une session caisse.
	// Elles contribuent uniquement aux totaux journaliers (DailyTotals).
	// ═══════════════════════════════════════════════════════════════════════

	b2bInvoices, err := loadB2BInvoicesForDay(app, ownerCompany, dateStartStr, dateEndStr)
	if err != nil {
		// Non-fatal : on logue mais on ne bloque pas la génération du Z
		fmt.Printf("⚠️ Erreur chargement factures B2B (non-fatal): %v\n", err)
		b2bInvoices = nil
	}

	var b2bInvoiceCount int
	var b2bCreditNotesCount int
	var b2bCreditNotesTotal float64

	// Le classificateur range chaque document hors caisse dans SA ligne
	// (z_lignes.go). C'est lui qui porte les règles du §2 : exclusion nommée des
	// conversions de ticket, anti-doublon parente / acompte / solde, avoirs sans
	// moyen de remboursement écartés.
	classificateur := nouveauClassificateur(app, jourDe(dateStartStr))

	for _, inv := range b2bInvoices {
		ligne, montant := classificateur.classer(inv)

		// La pièce entre dans la liste dès qu'elle entre dans une ligne, et
		// avec le montant COMPTÉ — celui du classificateur, qui peut être
		// inférieur au total du document (parente amputée de ses acomptes).
		// LigneAucune ne produit rien : une conversion de ticket n'est comptée
		// nulle part, elle ne se lit donc nulle part.
		if ligne != LigneAucune {
			moyen := libelleMoyenPaiement(inv)
			if ligne == LigneRemboursements {
				moyen = libelleMoyenRemboursement(inv)
			}
			piece := SalesDocument{
				ID:       inv.Id,
				Number:   inv.GetString("number"),
				Kind:     natureDe(inv),
				Line:     ligne.String(),
				Customer: nomDuClient(inv.GetString("customer")),
				IssuedAt: inv.GetString("date"),
				Heure:    heureDe(inv),
				Method:   moyen,
				TotalTTC: roundAmount(montant),
			}
			// Seule la ligne 1 porte une base HT — les autres sont en TTC seul.
			if ligne == LigneVentesDuJour {
				piece.TotalHT = roundAmount(inv.GetFloat("total_ht"))
				piece.TotalTVA = roundAmount(inv.GetFloat("total_tva"))
			}
			salesDocuments = append(salesDocuments, piece)
		}

		switch ligne {
		case LigneAucune:
			// Conversion de ticket, parente dont le solde est facturé, ou avoir
			// d'annulation. Explicitement hors des quatre lignes (§2).
			continue

		case LigneRemboursements:
			b2bCreditNotesCount++
			b2bCreditNotesTotal += montant

			rm := libelleMoyenRemboursement(inv)
			refundsByMethod[rm] += montant
			collectedByMethod[rm] -= montant

			// Un acompte remboursé retire la TVA qu'il avait rendue exigible.
			// Sans cela, une TVA encaissée puis rendue resterait déclarée.
			if classificateur.EstUnAcompteRembourse(inv) {
				ajouterTVADAcompte(depositsVATByRate, &depositsVAT, inv, -1)
			}

		case LigneVentesDuJour:
			// Émise ET encaissée le même jour : commercialement un ticket avec
			// le nom du client dessus. 240 factures sur 263 sont dans ce cas —
			// c'est le cas COURANT, pas l'exception (§0).
			b2bInvoiceCount++
			aggregateInvoiceIntoTotals(
				inv,
				&totalHT, &totalTVA, &totalTTC,
				totalsByMethod,
				globalVATByRate,
				&totalDiscounts,
			)
			collectedByMethod[libelleMoyenPaiement(inv)] += montant

			// E-reporting : la ventilation par type de client suit la ligne 1,
			// et elle seule (décision 2). Les lignes 2 à 4 n'ont ni HT ni TVA.
			ctB2B := getCustomerTypeZ(inv.GetString("customer"))
			ensureGlobalCustomerType(ctB2B)
			globalByCustomerType[ctB2B].Count++
			globalByCustomerType[ctB2B].TotalHT += inv.GetFloat("total_ht")
			globalByCustomerType[ctB2B].TotalTVA += inv.GetFloat("total_tva")
			globalByCustomerType[ctB2B].TotalTTC += inv.GetFloat("total_ttc")

		case LigneCreances:
			// Émise un jour antérieur : encaissement, JAMAIS du chiffre
			// d'affaires du jour. Sa TVA relève de la période d'exigibilité du
			// document d'origine — à la livraison pour un bien, à
			// l'encaissement pour une prestation sans option pour les débits
			// (CGI art. 269-2) ; la fondre dans la ligne 1 la rattacherait au
			// mauvais mois dans les deux cas. La ligne 2 est en TTC seul, ce
			// qui reste juste sous les deux régimes : le Z n'affirme rien sur
			// cette TVA, il refuse seulement de la remettre dans la ligne 1.
			// Question ouverte au comptable, 28 août 2026 : si des prestations
			// sont concernées, le Z devra porter une TVA de ligne 2 qu'il ne
			// calcule pas aujourd'hui.
			ligneCreances.ajouter(montant)
			collectedByMethod[libelleMoyenPaiement(inv)] += montant

		case LigneAcomptes:
			// Un acompte n'est pas du chiffre d'affaires : sa parente porte le
			// total. Trésorerie pure, TTC seul.
			ligneAcomptes.ajouter(montant)
			collectedByMethod[libelleMoyenPaiement(inv)] += montant

			// … mais sa TVA est exigible dès maintenant (schema_version 7).
			// Les `deposit` SEULS : la ligne 3 porte aussi les factures de
			// solde et les parentes amputées, dont la TVA relève de leur
			// émission — et le solde est déjà net des acomptes.
			if inv.GetString("invoice_type") == "deposit" {
				ajouterTVADAcompte(depositsVATByRate, &depositsVAT, inv, +1)
			}
		}
	}

	// Fusionner dans les compteurs globaux.
	// posTicketCount est figé AVANT la fusion : après, totalInvoiceCount porte
	// les deux populations et la scission ne serait plus reconstructible.
	posTicketCount := totalInvoiceCount
	totalInvoiceCount += b2bInvoiceCount
	creditNotesCount += b2bCreditNotesCount
	creditNotesTotal += b2bCreditNotesTotal

	fmt.Printf("💼 B2B agrégé: %d factures payées, HT/TVA/TTC mis à jour\n", b2bInvoiceCount)

	// 🔍 DEBUG: Afficher la TVA agrégée
	fmt.Printf("🧾 TVA agrégée globalVATByRate: %+v\n", globalVATByRate)
	for rate, detail := range globalVATByRate {
		fmt.Printf("   - Taux %s%%: Base HT=%.2f€, TVA=%.2f€, TTC=%.2f€\n",
			rate, detail.BaseHT, detail.VATAmount, detail.TotalTTC)
	}

	// Arrondir globalByCustomerType
	for _, s := range globalByCustomerType {
		s.TotalHT = roundAmount(s.TotalHT)
		s.TotalTVA = roundAmount(s.TotalTVA)
		s.TotalTTC = roundAmount(s.TotalTTC)
	}
	// ✅ FIX: Arrondir tous les montants à 2 décimales
	totalHT = roundAmount(totalHT)
	totalTVA = roundAmount(totalTVA)
	totalTTC = roundAmount(totalTTC)
	totalCashExpected = roundAmount(totalCashExpected)
	totalCashCounted = roundAmount(totalCashCounted)
	totalCashDifference = roundAmount(totalCashDifference)
	totalDiscounts = roundAmount(totalDiscounts)
	creditNotesTotal = roundAmount(creditNotesTotal)

	// Arrondir les montants dans les maps
	for k, v := range totalsByMethod {
		totalsByMethod[k] = roundAmount(v)
	}
	for k, v := range refundsByMethod {
		refundsByMethod[k] = roundAmount(v)
	}
	for k, v := range globalVATByRate {
		v.BaseHT = roundAmount(v.BaseHT)
		v.VATAmount = roundAmount(v.VATAmount)
		v.TotalTTC = roundAmount(v.TotalTTC)
		globalVATByRate[k] = v
	}

	// ── Le total encaissé : la somme des quatre lignes ──────────────────────
	ligneCreances.arrondir()
	ligneAcomptes.arrondir()

	depositsVAT = roundAmount(depositsVAT)
	for k, v := range depositsVATByRate {
		v.BaseHT = roundAmount(v.BaseHT)
		v.VATAmount = roundAmount(v.VATAmount)
		v.TotalTTC = roundAmount(v.TotalTTC)
		depositsVATByRate[k] = v
	}
	for k, v := range collectedByMethod {
		collectedByMethod[k] = roundAmount(v)
	}
	// Ordre stable. FindRecordsByFilter est appelée sans tri (sort "") et
	// PocketBase n'en promet aucun : sans ce tri, deux rejeux du MÊME rapport
	// produiraient deux listes différemment ordonnées, donc deux hash — la
	// chaîne d'intégrité se romprait sans qu'un centime ait bougé. L'id
	// départage, parce que deux tickets peuvent partager date et numéro vide.
	sort.Slice(salesDocuments, func(i, j int) bool {
		a, b := salesDocuments[i], salesDocuments[j]
		if a.IssuedAt != b.IssuedAt {
			return a.IssuedAt < b.IssuedAt
		}
		if a.Number != b.Number {
			return a.Number < b.Number
		}
		return a.ID < b.ID
	})

	cartes.arrondir()
	collectedTTC := roundAmount(
		totalTTC + ligneCreances.TTC + ligneAcomptes.TTC - creditNotesTotal +
			cartes.ajustementEncaisse(),
	)

	return &ZAggregation{
		Sessions:   sessionsSummaries,
		SessionIDs: sessionIds,
		DailyTotals: DailyTotalsSummary{
			SessionsCount:        len(sessions),
			InvoiceCount:         totalInvoiceCount,
			PosTicketCount:       posTicketCount,
			ExternalInvoiceCount: b2bInvoiceCount,
			SalesDocuments:       salesDocuments,
			TotalHT:              totalHT,
			TotalTVA:             totalTVA,
			TotalTTC:             totalTTC,
			NetTTC:               roundAmount(totalTTC - creditNotesTotal),
			ByMethod:             totalsByMethod,
			VATByRate:            globalVATByRate,
			TotalCashExpected:    totalCashExpected,
			TotalCashCounted:     totalCashCounted,
			TotalCashDifference:  totalCashDifference,
			TotalDiscounts:       totalDiscounts,
			CreditNotesCount:     creditNotesCount,
			CreditNotesTotal:     creditNotesTotal,
			RefundsByMethod:      refundsByMethod,
			ByCustomerType:       globalByCustomerType,

			SchemaVersion:               ZSchemaVersionCourante,
			CollectedTTC:                collectedTTC,
			CollectedByMethod:           collectedByMethod,
			CollectedFromReceivables:    ligneCreances,
			CollectedFromReceivablesTTC: ligneCreances.TTC,
			CollectedDeposits:           ligneAcomptes,
			CollectedDepositsTTC:        ligneAcomptes.TTC,
			RefundsTTC:                  creditNotesTotal,
			DepositsVAT:                 depositsVAT,
			DepositsVATByRate:           depositsVATByRate,

			GiftCardsSold:          cartes.Vendues,
			GiftCardsSoldTTC:       cartes.Vendues.TTC,
			GiftCardsRedeemedTTC:   cartes.Reglees,
			GiftCardsRecreditedTTC: cartes.Recreditees,
		},
	}, nil
}

// GenerateRapportZ génère ET sauvegarde un rapport Z
func GenerateRapportZ(app *pocketbase.PocketBase, cashRegisterID string, date string) (*RapportZ, error) {
	dao := app.Dao()

	// ═══════════════════════════════════════════════════════════════════════
	// 1. VÉRIFIER QU'UN RAPPORT Z N'EXISTE PAS DÉJÀ
	// ═══════════════════════════════════════════════════════════════════════

	existingFilter := fmt.Sprintf(
		"cash_register = '%s' && date ~ '%s'",
		cashRegisterID,
		date,
	)

	existingZ, _ := dao.FindFirstRecordByFilter("z_reports", existingFilter)
	if existingZ != nil {
		// Retourner le rapport existant au lieu de le régénérer
		fmt.Printf("📋 Rapport Z déjà existant pour cette date: %s\n", existingZ.GetString("number"))
		return loadExistingRapportZ(existingZ)
	}

	// ═══════════════════════════════════════════════════════════════════════
	// 2. CHARGER LA CAISSE
	// ═══════════════════════════════════════════════════════════════════════

	cashRegister, err := dao.FindRecordById("cash_registers", cashRegisterID)
	if err != nil {
		return nil, fmt.Errorf("caisse introuvable: %w", err)
	}

	ownerCompany := cashRegister.GetString("owner_company")

	// ═══════════════════════════════════════════════════════════════════════
	// 3. RÉCUPÉRER LES SESSIONS FERMÉES NON ENCORE UTILISÉES
	// ═══════════════════════════════════════════════════════════════════════

	dateStart, err := time.Parse("2006-01-02", date)
	if err != nil {
		return nil, fmt.Errorf("format de date invalide: %w", err)
	}
	dateEnd := dateStart.Add(24 * time.Hour)
	fiscalYear := dateStart.Year()

	// Le découpage des SESSIONS reste journalier — un Z prend les sessions
	// fermées ce jour-là. Ce sont les DOCUMENTS HORS CAISSE qui suivent la
	// période écoulée depuis la clôture précédente.
	sessionStartStr := dateStart.Format("2006-01-02") + " 00:00:00"
	sessionEndStr := dateEnd.Format("2006-01-02") + " 00:00:00"

	dateStartStr, dateEndStr, err := bornesDeLaPeriodeZ(app, cashRegisterID, date)
	if err != nil {
		return nil, err
	}

	// 🔒 IMPORTANT: Ne prendre que les sessions sans z_report_id
	filter := fmt.Sprintf(
		"cash_register = '%s' && status = 'closed' && closed_at >= '%s' && closed_at < '%s' && (z_report_id = '' || z_report_id = null)",
		cashRegisterID,
		sessionStartStr,
		sessionEndStr,
	)

	fmt.Printf("\n🔍 Rapport Z - Filtre: %s\n", filter)

	sessions, err := dao.FindRecordsByFilter(
		"cash_sessions",
		filter,
		"closed_at",
		0,
		0,
	)

	if err != nil {
		fmt.Printf("❌ Erreur requête: %v\n", err)
		return nil, fmt.Errorf("erreur chargement sessions: %w", err)
	}

	fmt.Printf("✅ Sessions disponibles: %d\n", len(sessions))

	if len(sessions) == 0 {
		return nil, fmt.Errorf("aucune session fermée disponible pour cette date (déjà incluses dans un rapport Z précédent ?)")
	}

	// ═══════════════════════════════════════════════════════════════════════
	// 4. AGRÉGER LES DONNÉES
	// ═══════════════════════════════════════════════════════════════════════

	agg, err := aggregateZ(app, sessions, ownerCompany, dateStartStr, dateEndStr)
	if err != nil {
		return nil, fmt.Errorf("erreur agrégation: %w", err)
	}
	sessionIds := agg.SessionIDs

	// ═══════════════════════════════════════════════════════════════════════
	// 5. GÉNÉRER LE NUMÉRO SÉQUENTIEL
	// ═══════════════════════════════════════════════════════════════════════

	sequenceNumber, previousHash, err := getNextZSequence(app, ownerCompany, fiscalYear)
	if err != nil {
		return nil, fmt.Errorf("erreur génération séquence: %w", err)
	}

	zNumber := fmt.Sprintf("Z-%d-%0*d", fiscalYear, NumberPadding, sequenceNumber)

	// ═══════════════════════════════════════════════════════════════════════
	// 6. CONSTRUIRE LE RAPPORT
	// ═══════════════════════════════════════════════════════════════════════

	rapport := &RapportZ{
		ReportType:   "z",
		GeneratedAt:  time.Now(),
		Number:       zNumber,
		SequenceNum:  sequenceNumber,
		PreviousHash: previousHash,
		CashRegister: CashRegisterInfo{
			ID:   cashRegister.Id,
			Code: cashRegister.GetString("code"),
			Name: cashRegister.GetString("name"),
		},
		Date:        date,
		FiscalYear:  fiscalYear,
		Sessions:    agg.Sessions,
		DailyTotals: agg.DailyTotals,
		Note:        "Rapport Z - Document inaltérable",
		IsLocked:    true,
	}

	// ═══════════════════════════════════════════════════════════════════════
	// 7. CALCULER LE HASH
	// ═══════════════════════════════════════════════════════════════════════

	hash, err := computeZReportHash(rapport)
	if err != nil {
		return nil, fmt.Errorf("erreur calcul hash: %w", err)
	}
	rapport.Hash = hash

	// ═══════════════════════════════════════════════════════════════════════
	// 8. SAUVEGARDER EN BASE DE DONNÉES
	// ═══════════════════════════════════════════════════════════════════════

	zReportId, err := saveZReport(app, rapport, ownerCompany, sessionIds)
	if err != nil {
		return nil, fmt.Errorf("erreur sauvegarde rapport Z: %w", err)
	}
	rapport.ZReportId = zReportId

	// ═══════════════════════════════════════════════════════════════════════
	// 9. MARQUER LES SESSIONS COMME UTILISÉES
	// ═══════════════════════════════════════════════════════════════════════

	for _, session := range sessions {
		session.Set("z_report_id", zReportId)
		if err := dao.SaveRecord(session); err != nil {
			fmt.Printf("⚠️ Erreur marquage session %s: %v\n", session.Id, err)
		}
	}

	fmt.Printf("\n✅ Rapport Z %s généré et sauvegardé: %d sessions, %d tickets, %.2f € TTC\n",
		zNumber, len(sessions), agg.DailyTotals.InvoiceCount, agg.DailyTotals.TotalTTC)

	return rapport, nil
}

// ============================================================================
// FONCTIONS UTILITAIRES
// ============================================================================

// aggregateVATBreakdown agrège la TVA depuis le champ vat_breakdown d'une facture
func aggregateVATBreakdown(vatData interface{}, target map[string]VATDetail) {
	if vatData == nil {
		return
	}

	// Le vat_breakdown peut être un array ou un map
	switch v := vatData.(type) {
	case []interface{}:
		for _, item := range v {
			if m, ok := item.(map[string]interface{}); ok {
				rate := getFloatFromMap(m, "rate")
				baseHT := getFloatFromMap(m, "base_ht")
				vatAmount := getFloatFromMap(m, "vat_amount")

				rateKey := fmt.Sprintf("%.1f", rate)
				existing := target[rateKey]
				existing.Rate = rate
				existing.BaseHT += baseHT
				existing.VATAmount += vatAmount
				existing.TotalTTC += baseHT + vatAmount
				target[rateKey] = existing
			}
		}
	case map[string]interface{}:
		for rateKey, item := range v {
			if m, ok := item.(map[string]interface{}); ok {
				rate := getFloatFromMap(m, "rate")
				baseHT := getFloatFromMap(m, "base_ht")
				vatAmount := getFloatFromMap(m, "vat_amount")

				existing := target[rateKey]
				existing.Rate = rate
				existing.BaseHT += baseHT
				existing.VATAmount += vatAmount
				existing.TotalTTC += baseHT + vatAmount
				target[rateKey] = existing
			}
		}
	}
}

// 🆕 aggregateVATFromItems calcule la TVA depuis le champ items d'une facture
// Utilisé quand vat_breakdown est null
func aggregateVATFromItems(itemsData interface{}, target map[string]VATDetail) {
	if itemsData == nil {
		fmt.Printf("⚠️ aggregateVATFromItems: itemsData est nil\n")
		return
	}

	var items []interface{}

	// Le champ items peut être différents types selon PocketBase
	switch v := itemsData.(type) {
	case string:
		// Parser la string JSON
		if v == "" || v == "null" || v == "[]" {
			fmt.Printf("⚠️ aggregateVATFromItems: items string vide\n")
			return
		}
		if err := json.Unmarshal([]byte(v), &items); err != nil {
			fmt.Printf("⚠️ Erreur parsing items JSON string: %v\n", err)
			return
		}
		fmt.Printf("✅ aggregateVATFromItems: Parsé %d items depuis string JSON\n", len(items))
	case []interface{}:
		items = v
		fmt.Printf("✅ aggregateVATFromItems: Reçu %d items comme []interface{}\n", len(items))
	case []byte:
		// types.JsonRaw est un alias de []byte
		if len(v) == 0 {
			return
		}
		if err := json.Unmarshal(v, &items); err != nil {
			fmt.Printf("⚠️ Erreur parsing items []byte: %v\n", err)
			return
		}
		fmt.Printf("✅ aggregateVATFromItems: Parsé %d items depuis []byte\n", len(items))
	default:
		// Essayer de convertir en []byte via Stringer ou directement
		// types.JsonRaw implémente peut-être une interface
		if raw, ok := itemsData.(json.RawMessage); ok {
			if err := json.Unmarshal(raw, &items); err != nil {
				fmt.Printf("⚠️ Erreur parsing items RawMessage: %v\n", err)
				return
			}
			fmt.Printf("✅ aggregateVATFromItems: Parsé %d items depuis RawMessage\n", len(items))
		} else {
			// Dernier recours: convertir en string via fmt
			strVal := fmt.Sprintf("%s", itemsData)
			if strVal == "" || strVal == "null" || strVal == "[]" {
				return
			}
			if err := json.Unmarshal([]byte(strVal), &items); err != nil {
				fmt.Printf("⚠️ Erreur parsing items via fmt: %v (type original: %T)\n", err, itemsData)
				return
			}
			fmt.Printf("✅ aggregateVATFromItems: Parsé %d items via fmt.Sprintf\n", len(items))
		}
	}

	for _, item := range items {
		m, ok := item.(map[string]interface{})
		if !ok {
			continue
		}

		// Extraire les données de l'item
		tvaRate := getFloatFromMap(m, "tva_rate")
		totalHT := getFloatFromMap(m, "total_ht")
		totalTTC := getFloatFromMap(m, "total_ttc")

		// Si pas de tva_rate, essayer vat_rate
		if tvaRate == 0 {
			tvaRate = getFloatFromMap(m, "vat_rate")
		}

		// Calculer le montant de TVA
		vatAmount := totalTTC - totalHT

		// Clé du taux (ex: "20.0", "5.5")
		rateKey := fmt.Sprintf("%.1f", tvaRate)

		// Agréger
		existing := target[rateKey]
		existing.Rate = tvaRate
		existing.BaseHT += totalHT
		existing.VATAmount += vatAmount
		existing.TotalTTC += totalTTC
		target[rateKey] = existing
	}
}

// isVATBreakdownValid vérifie si vat_breakdown contient des données exploitables
func isVATBreakdownValid(vatData interface{}) bool {
	if vatData == nil {
		return false
	}

	switch v := vatData.(type) {
	case string:
		// Vérifier si c'est une string vide ou un JSON vide
		trimmed := strings.TrimSpace(v)
		if trimmed == "" || trimmed == "null" || trimmed == "{}" || trimmed == "[]" {
			return false
		}
		return true
	case map[string]interface{}:
		// Map vide = pas valide
		return len(v) > 0
	case []interface{}:
		// Array vide = pas valide
		return len(v) > 0
	default:
		return false
	}
}

func getFloatFromMap(m map[string]interface{}, key string) float64 {
	if val, ok := m[key]; ok {
		switch v := val.(type) {
		case float64:
			return v
		case int:
			return float64(v)
		case int64:
			return float64(v)
		}
	}
	return 0
}

// getNextZSequence récupère le prochain numéro de séquence pour les rapports Z
func getNextZSequence(app *pocketbase.PocketBase, ownerCompany string, fiscalYear int) (int, string, error) {
	dao := app.Dao()

	filter := fmt.Sprintf(
		"owner_company = '%s' && fiscal_year = %d",
		ownerCompany,
		fiscalYear,
	)

	// Utiliser FindRecordsByFilter avec tri et limite de 1
	records, err := dao.FindRecordsByFilter(
		"z_reports",
		filter,
		"-sequence_number", // Tri décroissant
		1,                  // Limite à 1 résultat
		0,                  // Offset 0
	)

	if err != nil || len(records) == 0 {
		return 1, GENESIS_HASH_Z, nil
	}

	lastZ := records[0]
	return lastZ.GetInt("sequence_number") + 1, lastZ.GetString("hash"), nil
}

// computeZReportHash calcule le hash SHA-256 du rapport Z
func computeZReportHash(rapport *RapportZ) (string, error) {
	data := map[string]interface{}{
		"number":          rapport.Number,
		"date":            rapport.Date,
		"fiscal_year":     rapport.FiscalYear,
		"cash_register":   rapport.CashRegister.ID,
		"sessions_count":  rapport.DailyTotals.SessionsCount,
		"invoice_count":   rapport.DailyTotals.InvoiceCount,
		"total_ht":        rapport.DailyTotals.TotalHT,
		"total_tva":       rapport.DailyTotals.TotalTVA,
		"total_ttc":       rapport.DailyTotals.TotalTTC,
		"vat_by_rate":     rapport.DailyTotals.VATByRate,
		"by_method":       rapport.DailyTotals.ByMethod,
		"previous_hash":   rapport.PreviousHash,
		"sequence_number": rapport.SequenceNum,
		"generated_at":    rapport.GeneratedAt.Format(time.RFC3339),

		// Ticket Z-5. schema_version scelle la RÈGLE sous laquelle total_ht a
		// été produit : sans elle, deux rapports aux mêmes chiffres mais aux
		// règles différentes seraient indiscernables. Les collected_* scellent
		// l'argent que la seule ligne 1 ne dit pas — sans eux, la moitié du
		// total encaissé resterait hors de la chaîne d'intégrité.
		// Contrat du 28 août 2026. Les deux compteurs entrent dans la chaîne
		// d'intégrité : un Z scellé doit se relire sans qu'on recalcule quoi que
		// ce soit sur des documents qui ont pu changer depuis.
		"pos_ticket_count":       rapport.DailyTotals.PosTicketCount,
		"external_invoice_count": rapport.DailyTotals.ExternalInvoiceCount,
		// La liste entre dans le hash : sans elle, les pièces citées par un
		// document scellé pourraient être réécrites sans rompre la chaîne.
		"sales_documents": rapport.DailyTotals.SalesDocuments,

		"schema_version":                 rapport.DailyTotals.SchemaVersion,
		"collected_ttc":                  rapport.DailyTotals.CollectedTTC,
		"collected_by_method":            rapport.DailyTotals.CollectedByMethod,
		"collected_from_receivables_ttc": rapport.DailyTotals.CollectedFromReceivablesTTC,
		"collected_deposits_ttc":         rapport.DailyTotals.CollectedDepositsTTC,

		// schema_version 7 : la TVA des acomptes est une donnée FISCALE, pas un
		// affichage. Elle entre donc dans la chaîne d'intégrité, avec sa
		// ventilation — un Z scellé doit se relire sans qu'on la recalcule sur
		// des documents qui ont pu changer depuis.
		//
		// Elle vit dans `full_report` et n'a PAS de colonne dédiée : le schéma
		// PocketBase d'une base déjà installée ne se modifie que par une
		// nouvelle migration (`ensure*Collection` sort si la collection
		// existe), et rien ici n'a besoin de la requêter en SQL.
		"deposits_vat":         rapport.DailyTotals.DepositsVAT,
		"deposits_vat_by_rate": rapport.DailyTotals.DepositsVATByRate,
		"refunds_ttc":          rapport.DailyTotals.RefundsTTC,
	}

	// Contrat 9 : les cartes cadeaux entrent dans la chaîne d'intégrité — mais
	// SEULEMENT à partir de cette version. Un Z antérieur garde l'empreinte
	// sous laquelle il a été scellé : ajouter des clés à zéro la changerait.
	if rapport.DailyTotals.SchemaVersion >= ZSchemaCartesCadeaux {
		data["gift_cards_sold_ttc"] = rapport.DailyTotals.GiftCardsSoldTTC
		data["gift_cards_redeemed_ttc"] = rapport.DailyTotals.GiftCardsRedeemedTTC
		data["gift_cards_recredited_ttc"] = rapport.DailyTotals.GiftCardsRecreditedTTC
	}

	// Tri des clés pour un hash déterministe
	keys := make([]string, 0, len(data))
	for k := range data {
		keys = append(keys, k)
	}
	sort.Strings(keys)

	var builder strings.Builder
	builder.WriteString("{")

	for i, k := range keys {
		if i > 0 {
			builder.WriteString(",")
		}

		keyJSON, _ := json.Marshal(k)
		valueJSON, _ := json.Marshal(data[k])

		builder.Write(keyJSON)
		builder.WriteString(":")
		builder.Write(valueJSON)
	}

	builder.WriteString("}")

	hash := sha256.Sum256([]byte(builder.String()))
	return hex.EncodeToString(hash[:]), nil
}

// saveZReport sauvegarde le rapport Z en base de données
func saveZReport(app *pocketbase.PocketBase, rapport *RapportZ, ownerCompany string, sessionIds []string) (string, error) {
	dao := app.Dao()

	collection, err := dao.FindCollectionByNameOrId("z_reports")
	if err != nil {
		return "", fmt.Errorf("collection z_reports introuvable: %w", err)
	}

	record := models.NewRecord(collection)

	record.Set("number", rapport.Number)
	record.Set("owner_company", ownerCompany)
	record.Set("cash_register", rapport.CashRegister.ID)
	record.Set("date", rapport.Date)
	record.Set("fiscal_year", rapport.FiscalYear)
	record.Set("sequence_number", rapport.SequenceNum)
	record.Set("session_ids", sessionIds)
	record.Set("sessions_count", rapport.DailyTotals.SessionsCount)
	record.Set("invoice_count", rapport.DailyTotals.InvoiceCount)
	record.Set("pos_ticket_count", rapport.DailyTotals.PosTicketCount)
	record.Set("external_invoice_count", rapport.DailyTotals.ExternalInvoiceCount)
	record.Set("sales_documents", rapport.DailyTotals.SalesDocuments)
	record.Set("total_ht", rapport.DailyTotals.TotalHT)
	record.Set("total_tva", rapport.DailyTotals.TotalTVA)
	record.Set("total_ttc", rapport.DailyTotals.TotalTTC)
	record.Set("vat_breakdown", rapport.DailyTotals.VATByRate)
	record.Set("totals_by_method", rapport.DailyTotals.ByMethod)
	record.Set("total_cash_expected", rapport.DailyTotals.TotalCashExpected)
	record.Set("total_cash_counted", rapport.DailyTotals.TotalCashCounted)
	record.Set("total_cash_difference", rapport.DailyTotals.TotalCashDifference)
	record.Set("total_discounts", rapport.DailyTotals.TotalDiscounts)
	record.Set("credit_notes_count", rapport.DailyTotals.CreditNotesCount)
	record.Set("credit_notes_total", rapport.DailyTotals.CreditNotesTotal)
	record.Set("schema_version", rapport.DailyTotals.SchemaVersion)
	record.Set("collected_ttc", rapport.DailyTotals.CollectedTTC)
	record.Set("collected_by_method", rapport.DailyTotals.CollectedByMethod)
	record.Set("collected_from_receivables_ttc", rapport.DailyTotals.CollectedFromReceivablesTTC)
	record.Set("collected_deposits_ttc", rapport.DailyTotals.CollectedDepositsTTC)
	record.Set("refunds_ttc", rapport.DailyTotals.RefundsTTC)
	record.Set("hash", rapport.Hash)
	record.Set("previous_hash", rapport.PreviousHash)
	record.Set("generated_at", rapport.GeneratedAt)
	record.Set("note", rapport.Note)

	// Sauvegarder le rapport complet en JSON
	fullReportJSON, _ := json.Marshal(rapport)
	record.Set("full_report", string(fullReportJSON))

	if err := dao.SaveRecord(record); err != nil {
		return "", err
	}

	return record.Id, nil
}

// loadExistingRapportZ charge un rapport Z existant depuis la BDD
func loadExistingRapportZ(record *models.Record) (*RapportZ, error) {
	fullReportStr := record.GetString("full_report")
	if fullReportStr == "" {
		return nil, fmt.Errorf("rapport Z corrompu: full_report vide")
	}

	var rapport RapportZ
	if err := json.Unmarshal([]byte(fullReportStr), &rapport); err != nil {
		return nil, fmt.Errorf("erreur parsing rapport Z: %w", err)
	}

	rapport.ZReportId = record.Id
	return &rapport, nil
}

// ============================================================================
// ROUTE POUR LISTER LES RAPPORTS Z
// ============================================================================

type ZReportListItem struct {
	ID            string    `json:"id"`
	Number        string    `json:"number"`
	Date          string    `json:"date"`
	TotalTTC      float64   `json:"total_ttc"`
	InvoiceCount  int       `json:"invoice_count"`
	SessionsCount int       `json:"sessions_count"`
	GeneratedAt   time.Time `json:"generated_at"`
}

func ListZReports(app *pocketbase.PocketBase, cashRegisterID string, limit int) ([]ZReportListItem, error) {
	dao := app.Dao()

	filter := fmt.Sprintf("cash_register = '%s'", cashRegisterID)

	records, err := dao.FindRecordsByFilter(
		"z_reports",
		filter,
		"-date",
		limit,
		0,
	)

	if err != nil {
		return nil, err
	}

	var items []ZReportListItem
	for _, r := range records {
		items = append(items, ZReportListItem{
			ID:            r.Id,
			Number:        r.GetString("number"),
			Date:          r.GetString("date"),
			TotalTTC:      r.GetFloat("total_ttc"),
			InvoiceCount:  r.GetInt("invoice_count"),
			SessionsCount: r.GetInt("sessions_count"),
			GeneratedAt:   parsePocketBaseDate(r.GetString("generated_at")),
		})
	}

	return items, nil
}

// getMetaMap lit le champ JSON `meta` d'un enregistrement.
//
// ⚠️ Il ne suffit PAS de tenter `raw.(map[string]any)` : PocketBase rend un
// champ JSON sous la forme `types.JsonRaw` — des octets —, jamais une map. La
// version précédente ne testait que la map, rendait donc toujours nil, et
// `isCashInFromSale`, sa seule cliente, aurait classé tous les mouvements comme
// « pas une vente » si elle avait jamais été appelée. Elle ne l'était pas —
// aucun appelant, contrat v3 §6 question D : le défaut n'a donc jamais eu
// d'effet, et il en aurait eu un le jour où on l'aurait branchée. Mesuré le
// 28 août 2026 en branchant la règle dans le journal des espèces : 0 mouvement
// de vente reconnu au lieu de tous. `isCashInFromSale` est supprimée, et la
// règle vit désormais dans `estMouvementDeVente` (journal_especes.go), qui lit
// `related_invoice` OU `meta` — la question D est refermée par là.
func getMetaMap(rec *models.Record) map[string]any {
	raw := rec.Get("meta")
	if raw == nil {
		return nil
	}
	if m, ok := raw.(map[string]any); ok {
		return m
	}

	var octets []byte
	switch v := raw.(type) {
	case types.JsonRaw:
		octets = v
	case []byte:
		octets = v
	case string:
		octets = []byte(v)
	default:
		return nil
	}
	if len(octets) == 0 {
		return nil
	}

	var m map[string]any
	if err := json.Unmarshal(octets, &m); err != nil {
		return nil
	}
	return m
}

// libellesDesCodesHerites traduit les codes bruts que portent les documents
// dépourvus de `payment_method_label` vers le libellé du référentiel
// `payment_methods`.
//
// POURQUOI CETTE TABLE EXISTE — mesuré le 31 août 2026 sur la base de
// production : 347 documents portent `cb` sans aucun libellé, pour
// 53 617,97 €, quand 512 autres portent `card` avec « Carte bancaire ». Le
// MÊME moyen de paiement apparaissait donc sur DEUX lignes de ventilation, dans
// le Z, dans le X et dans le journal des ventes — et `cb` en est la plus grosse,
// devant « Carte bancaire ». Même défaut pour `especes` (51 documents),
// `cheque` (10) et `virement` (1).
//
// CE QU'ELLE NE TRADUIT PAS, ET C'EST VOLONTAIRE : `autre` (21 documents,
// 4 301,99 €) et `multi` (17, 7 804,25 €) sans libellé ne sont pas des
// synonymes mal orthographiés, ce sont de vraies ABSENCES d'information. Les
// repeindre en « Autre » ou « Multiple » donnerait à 12 106 € l'apparence d'un
// moyen de paiement connu.
//
// Elle ne traduit que la LECTURE. Aucun code stocké n'est réécrit : le schéma
// de `invoices.payment_method` n'accepte que les codes hérités
// (`["virement","cb","especes","cheque","autre","multi"]`), les documents
// portant `card` ayant été écrits par une route qui contourne cette validation.
var libellesDesCodesHerites = map[string]string{
	"cb":       "Carte bancaire",
	"card":     "Carte bancaire",
	"especes":  "Espèces",
	"cash":     "Espèces",
	"cheque":   "Chèque",
	"check":    "Chèque",
	"virement": "Virement",
	"transfer": "Virement",
}

// libelleMoyenPaiement rend le moyen de paiement d'un document, ou « Non précisé »
// quand il n'en porte aucun.
//
// Sans ce repli, un document encaissé sans moyen renseigné entrait dans le total
// mais dans aucune colonne de ventilation — et le rapport cessait d'égaler la
// somme de ses propres ventilations, qui est notre invariant de vérification.
// Cas réel : FAC-2026-000165, 499 €, payée le 3 juin 2026, `payment_method` et
// `payment_method_label` tous deux vides.
//
// C'est le point de passage UNIQUE du libellé : le Z, le X et le journal des
// ventes l'appellent tous les trois. La normalisation des codes hérités y vit
// donc, et nulle part ailleurs.
func libelleMoyenPaiement(inv *models.Record) string {
	if m := inv.GetString("payment_method_label"); m != "" {
		return m
	}
	if m := inv.GetString("payment_method"); m != "" {
		if libelle, connu := libellesDesCodesHerites[m]; connu {
			return libelle
		}
		return m
	}
	return "Non précisé"
}

// libelleMoyenRemboursement rend le moyen par lequel un avoir a été remboursé.
//
// POURQUOI ELLE EXISTE — le 31 août 2026, quatre endroits lisaient
// `refund_method` en direct, chacun avec son propre repli : le total des
// remboursements du Z, la boucle des sessions, la branche B2B, et le journal
// des ventes. Aucun ne passait par la table des codes hérités : sept rapports
// ventilaient encore un remboursement sous `cb` ou `especes`, à côté de
// « Carte bancaire » et « Espèces » — le défaut exact que la table venait de
// corriger sur les encaissements, sur l'autre moitié du chemin.
//
// L'ordre de résolution est celui de `libelleMoyenPaiement`, prolongé : le
// libellé porté par le document d'abord — c'est lui qui distingue « Pass
// Culture » —, puis le moyen de remboursement, puis le moyen d'encaissement
// d'origine, et « autre » en dernier recours. Les quatre replis d'avant sont
// des sous-ensembles de celui-ci.
func libelleMoyenRemboursement(inv *models.Record) string {
	if m := inv.GetString("payment_method_label"); m != "" {
		return m
	}
	for _, champ := range []string{"refund_method", "payment_method"} {
		if m := inv.GetString(champ); m != "" {
			if libelle, connu := libellesDesCodesHerites[m]; connu {
				return libelle
			}
			return m
		}
	}
	return "autre"
}

// ajouterTVADAcompte porte la TVA d'un acompte dans le bloc dédié du Z.
//
// `sens` vaut +1 pour un acompte encaissé, −1 pour l'avoir qui le rembourse.
//
// Le taux se DÉDUIT du document plutôt que de se lire dans ses items : un
// acompte est un prorata de sa parente (deposit.go), ses lignes ne portent pas
// forcément de taux, et son HT comme sa TVA sont déjà calculés à l'écriture.
// Un acompte à HT nul — donc sans taux déductible — n'est pas rangé par taux
// mais entre tout de même dans le total : mieux vaut une TVA non ventilée
// qu'une TVA perdue.
func ajouterTVADAcompte(
	parTaux map[string]VATDetail,
	total *float64,
	inv *models.Record,
	sens float64,
) {
	ht := abs(inv.GetFloat("total_ht")) * sens
	tva := abs(inv.GetFloat("total_tva")) * sens
	ttc := abs(inv.GetFloat("total_ttc")) * sens

	*total += tva

	if ht == 0 {
		return
	}
	taux := roundAmount(tva / ht * 100)
	cle := fmt.Sprintf("%.1f", taux)

	detail := parTaux[cle]
	detail.Rate = taux
	detail.BaseHT += ht
	detail.VATAmount += tva
	detail.TotalTTC += ttc
	parTaux[cle] = detail
}
