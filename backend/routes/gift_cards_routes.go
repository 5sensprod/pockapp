// backend/routes/gift_cards_routes.go
// ═══════════════════════════════════════════════════════════════════════════
// CARTES CADEAUX — routes locales (lot 1)
// ═══════════════════════════════════════════════════════════════════════════
//
// Conception : frontend/modules/cash/PocketCash-docs/09-cartes-cadeaux.md, §4.
//
//	GET  /api/gift-cards/lookup?owner_company=&code=   solde, échéance (session)
//	POST /api/gift-cards/sell                         vente d'une carte (session)
//	POST /api/gift-cards/:id/cancel                   annulation (admin)
//	POST /api/gift-cards/:id/adjust                   ajustement signé (admin)
//	POST /api/gift-cards/:id/extend                   prolongation (admin)
//
// Le débit d'une carte n'a PAS de route à lui : il n'existe que dans
// `POST /api/pos/ticket`, dans la transaction du ticket qu'il paie.
//
// La vente écrit un document `gift_card_sale` rattaché à la session du jour,
// mais qui n'est PAS un ticket (`is_pos_ticket = false`) : le Z range tout
// ticket de session en ligne 1, comme du chiffre d'affaires. Il le lit par sa
// ligne 5, en TTC seul (contrat 9, backend/reports/z_cartes.go).
package routes

import (
	"fmt"
	"log"
	"net/http"
	"net/mail"
	"strings"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/daos"
	"github.com/pocketbase/pocketbase/models"

	"pocket-react/backend"
	"pocket-react/backend/giftcards"
	"pocket-react/backend/hash"
	"pocket-react/backend/promo"
)

// CategorieCarteCadeau est la catégorie comptable qui fait débiter une carte.
const CategorieCarteCadeau = "gift_card"

// jourCarte est le jour qui juge une carte : celui du serveur, à Paris.
var jourCarte = func() string { return promo.JourParis(time.Now()) }

// reponseCarte est ce que le renderer reçoit d'une carte. Jamais le journal
// complet ici : la fiche le lira par la collection (lot 2).
type reponseCarte struct {
	ID            string  `json:"id"`
	Code          string  `json:"code"`
	CodeAffiche   string  `json:"code_affiche"`
	Contenu       string  `json:"contenu"`
	InitialAmount float64 `json:"initial_amount"`
	Balance       float64 `json:"balance"`
	IssuedOn      string  `json:"issued_on"`
	ExpiresOn     string  `json:"expires_on"`
	Status        string  `json:"status"`
	// CodeSource : `genere` (tiré par PocketApp) ou `saisi` (carte déjà
	// imprimée). NonSecable : la carte ne sert qu'une fois.
	CodeSource string `json:"code_source"`
	NonSecable bool   `json:"single_use"`
}

func versReponse(carte *models.Record) reponseCarte {
	code := carte.GetString("code")
	source := carte.GetString("code_source")
	if source == "" {
		source = giftcards.SourceGenere
	}
	return reponseCarte{
		ID:            carte.Id,
		Code:          code,
		CodeAffiche:   giftcards.AfficherCarte(code, source),
		Contenu:       giftcards.ContenuCarte(code, source),
		CodeSource:    source,
		NonSecable:    carte.GetBool("single_use"),
		InitialAmount: carte.GetFloat("initial_amount"),
		Balance:       carte.GetFloat("balance"),
		IssuedOn:      carte.GetString("issued_on"),
		ExpiresOn:     carte.GetString("expires_on"),
		Status:        giftcards.StatutEffectif(carte, jourCarte()),
	}
}

// repondreRefusCarte rend un refus nommé — `code` est ce que l'écran lit.
func repondreRefusCarte(c echo.Context, err error) error {
	e, ok := giftcards.EstErreur(err)
	if !ok {
		log.Printf("⚠️ carte cadeau : %v", err)
		return c.JSON(http.StatusInternalServerError, map[string]any{
			"code": "erreur_interne", "message": "Erreur interne sur la carte cadeau.",
		})
	}
	statut := http.StatusConflict
	switch e.Code {
	case "carte_inconnue":
		statut = http.StatusNotFound
	case "code_invalide", "montant_invalide", "montant_hors_bornes", "echeance_invalide",
		"motif_absent", "origine_inconnue", "moyen_refuse", "email_invalide", "email_absent",
		"numero_invalide", "numero_ambigu", "client_inconnu":
		statut = http.StatusBadRequest
	}
	corps := map[string]any{"code": e.Code, "message": e.Message}
	if e.Code == "solde_insuffisant" {
		corps["solde"] = e.Solde
	}
	return c.JSON(statut, corps)
}

// codeHeritePaiement traduit une catégorie comptable en code accepté par le
// select `invoices.payment_method` (virement, cb, especes, cheque, autre).
func codeHeritePaiement(categorie string) string {
	switch categorie {
	case "cash":
		return "especes"
	case "card":
		return "cb"
	case "check":
		return "cheque"
	case "transfer":
		return "virement"
	}
	return "autre"
}

// GiftCardSaleInput est la vente d'une carte au terminal.
type GiftCardSaleInput struct {
	OwnerCompany string `json:"owner_company"`
	// Facultative : vendue depuis Connect, la carte se range dans la session
	// du jour de la caisse du magasin (SessionDuJour), comme un encaissement
	// hors caisse.
	CashRegister string          `json:"cash_register"`
	SessionID    string          `json:"session_id"`
	CustomerID   string          `json:"customer_id"`
	Amount       float64         `json:"amount"`
	BuyerEmail   string          `json:"buyer_email"`
	Note         string          `json:"note"`
	Payment      PosPaymentEntry `json:"payment"`
	// Le client à qui la carte est ASSOCIÉE (11 décembre 2026). Vide : carte
	// sans client — `customer_id` reste alors le client de passage, qui ne
	// sert qu'au document d'encaissement.
	CardCustomerID string `json:"card_customer_id"`
	// Le numéro d'une carte déjà imprimée ; vide : un code est tiré.
	CardCode string `json:"card_code"`
	// NonSecable : la carte s'utilise en une seule fois.
	NonSecable bool `json:"single_use"`
}

// generateGiftCardSaleNumber numérote les ventes de cartes : CAD-AAAA-000001.
// Série à part des tickets (TIK-) : ce n'est pas une vente.
func generateGiftCardSaleNumber(dao *daos.Dao, ownerCompany string, fiscalYear int) string {
	prefix := fmt.Sprintf("CAD-%d-", fiscalYear)
	records, err := dao.FindRecordsByFilter(
		"invoices",
		fmt.Sprintf("owner_company = '%s' && number ~ '%s'", ownerCompany, prefix),
		"-created", 1, 0,
	)
	next := 1
	if err == nil && len(records) > 0 {
		var seq int
		if _, err := fmt.Sscanf(records[0].GetString("number"), "CAD-%d-%d", new(int), &seq); err == nil {
			next = seq + 1
		}
	}
	return fmt.Sprintf("%s%0*d", prefix, NumberPaddingPOS, next)
}

func RegisterGiftCardRoutes(app *pocketbase.PocketBase, router *echo.Echo) {
	utilisateur := func(c echo.Context) *models.Record {
		return apis.RequestInfo(c).AuthRecord
	}
	idUtilisateur := func(c echo.Context) string {
		if u := utilisateur(c); u != nil {
			return u.Id
		}
		return ""
	}
	exigerAdmin := func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			u := utilisateur(c)
			if u == nil || u.GetString("role") != "admin" {
				return apis.NewForbiddenError("Réservé à un administrateur", nil)
			}
			return next(c)
		}
	}

	// ── Lecture d'une carte, pour le dialogue de paiement ──────────────────
	router.GET("/api/gift-cards/lookup", func(c echo.Context) error {
		carte, err := giftcards.Trouver(app.Dao(), c.QueryParam("owner_company"), c.QueryParam("code"))
		if err != nil {
			return repondreRefusCarte(c, err)
		}
		return c.JSON(http.StatusOK, versReponse(carte))
	}, apis.RequireRecordAuth())

	// ── Encours : la dette du magasin envers les porteurs (§6) ─────────────
	// Calculé ici, pas sommé côté React : c'est le chiffre que le comptable
	// demandera au bilan. Une carte compte si elle est active et que son
	// échéance n'est pas passée au jour du serveur.
	router.GET("/api/gift-cards/summary", func(c echo.Context) error {
		societe := c.QueryParam("owner_company")
		if societe == "" {
			return apis.NewBadRequestError("owner_company requis", nil)
		}
		jour := jourCarte()
		dans30, _ := time.Parse("2006-01-02", jour)
		limite := dans30.AddDate(0, 0, 30).Format("2006-01-02")

		var r struct {
			Encours   float64 `db:"encours" json:"encours"`
			Actives   int     `db:"actives" json:"actives"`
			Expirent  int     `db:"expirent" json:"expirent_30j"`
			ExpirentM float64 `db:"expirent_montant" json:"expirent_30j_montant"`
		}
		err := app.Dao().DB().NewQuery(`
			SELECT
				COALESCE(SUM(balance), 0) AS encours,
				COUNT(*) AS actives,
				COALESCE(SUM(CASE WHEN expires_on <= {:limite} THEN 1 ELSE 0 END), 0) AS expirent,
				COALESCE(SUM(CASE WHEN expires_on <= {:limite} THEN balance ELSE 0 END), 0) AS expirent_montant
			FROM gift_cards
			WHERE owner_company = {:societe} AND status = 'active' AND expires_on >= {:jour}
		`).Bind(map[string]any{"societe": societe, "jour": jour, "limite": limite}).One(&r)
		if err != nil {
			return apis.NewApiError(http.StatusInternalServerError, "Encours illisible", err)
		}
		r.Encours = roundAmount(r.Encours)
		r.ExpirentM = roundAmount(r.ExpirentM)
		return c.JSON(http.StatusOK, map[string]any{
			"jour": jour, "encours": r.Encours, "actives": r.Actives,
			"expirent_30j": r.Expirent, "expirent_30j_montant": r.ExpirentM,
		})
	}, apis.RequireRecordAuth())

	// ── Vente d'une carte ───────────────────────────────────────────────────
	router.POST("/api/gift-cards/sell", func(c echo.Context) error {
		var in GiftCardSaleInput
		if err := c.Bind(&in); err != nil {
			return apis.NewBadRequestError("Corps de requête invalide", err)
		}
		if in.OwnerCompany == "" || in.CustomerID == "" {
			return apis.NewBadRequestError("owner_company et customer_id requis", nil)
		}
		p := in.Payment
		if p.AccountingCategory == CategorieCarteCadeau || p.GiftCardCode != "" {
			return repondreRefusCarte(c, &giftcards.Erreur{
				Code: "moyen_refuse", Message: "Une carte cadeau ne se paie pas avec une autre carte cadeau.",
			})
		}
		if p.MethodCode == "" || p.AccountingCategory == "" {
			return apis.NewBadRequestError("Moyen de paiement requis", nil)
		}
		montant := roundAmount(in.Amount)
		user := idUtilisateur(c)
		nomVendeur := ""
		if u := utilisateur(c); u != nil {
			nomVendeur = u.GetString("name")
			if nomVendeur == "" {
				nomVendeur = u.Email()
			}
		}
		jour := jourCarte()

		var carte, document *models.Record
		var monnaie float64
		err := app.Dao().RunInTransaction(func(tx *daos.Dao) error {
			session, err := sessionPourEncaissement(tx, in.SessionID, in.OwnerCompany, in.CashRegister, user)
			if err != nil {
				return err
			}

			invoicesCol, err := tx.FindCollectionByNameOrId("invoices")
			if err != nil {
				return err
			}
			now := time.Now()
			numero := generateGiftCardSaleNumber(tx, in.OwnerCompany, now.Year())
			previousHash, sequence := getTicketChainInfo(tx, in.OwnerCompany)

			// Le code n'est connu qu'après l'émission : le document est
			// enregistré d'abord, puis la carte qui le désigne, puis le libellé
			// de sa ligne — tout dans la même transaction, avant le hachage.
			document = models.NewRecord(invoicesCol)
			document.Set("number", numero)
			document.Set("invoice_type", "gift_card_sale")
			document.Set("owner_company", in.OwnerCompany)
			// Le document d'encaissement porte le client de la carte s'il y en a
			// un, le client de passage sinon.
			clientDocument := in.CustomerID
			if in.CardCustomerID != "" {
				client, err := tx.FindRecordById("customers", in.CardCustomerID)
				if err != nil || client.GetString("owner_company") != in.OwnerCompany {
					return &giftcards.Erreur{Code: "client_inconnu", Message: "Ce client est introuvable."}
				}
				clientDocument = client.Id
			}
			document.Set("customer", clientDocument)
			document.Set("currency", "EUR")
			document.Set("fiscal_year", now.Year())
			document.Set("date", now.Format("2006-01-02"))
			// Hors des tickets de session tant que le Z ne sait pas le lire.
			document.Set("is_pos_ticket", false)
			document.Set("cash_register", session.GetString("cash_register"))
			document.Set("session", session.Id)
			document.Set("status", "validated")
			document.Set("is_paid", true)
			document.Set("paid_at", now.Format(time.RFC3339))
			document.Set("payment_method", codeHeritePaiement(p.AccountingCategory))
			document.Set("payment_method_label", p.MethodLabel)
			paiement := map[string]any{
				"method_code":         p.MethodCode,
				"method_label":        p.MethodLabel,
				"accounting_category": p.AccountingCategory,
				"amount":              montant,
			}
			recu := montant
			if p.AccountingCategory == "cash" {
				if p.AmountReceived > montant {
					recu = roundAmount(p.AmountReceived)
				}
				paiement["amount_received"] = recu
				monnaie = roundAmount(recu - montant)
			}
			document.Set("payments", []map[string]any{paiement})
			// Bon à usages multiples : ni HT ni TVA (§2). Le TTC est l'argent reçu.
			document.Set("total_ht", 0.0)
			document.Set("total_tva", 0.0)
			document.Set("total_ttc", montant)
			document.Set("remaining_amount", montant)
			document.Set("credit_notes_total", 0)
			document.Set("has_credit_note", false)
			document.Set("previous_hash", previousHash)
			document.Set("sequence_number", sequence)
			document.Set("is_locked", true)
			if user != "" {
				document.Set("sold_by", user)
				document.Set("cashier_id", user)
			}
			// `items` est requis : une ligne provisoire, complétée après l'émission.
			document.Set("items", []map[string]any{{"name": "Carte cadeau", "quantity": 1, "total_ttc": montant}})
			document.Set("_skip_hook_processing", true)
			if err := tx.SaveRecord(document); err != nil {
				return err
			}

			carte, err = giftcards.Emettre(tx, giftcards.Emission{
				OwnerCompany: in.OwnerCompany,
				Montant:      montant,
				Jour:         jour,
				Origine:      "vente",
				Customer:     in.CardCustomerID,
				CodeSaisi:    in.CardCode,
				NonSecable:   in.NonSecable,
				Email:        in.BuyerEmail,
				SaleDocument: document.Id,
				Note:         in.Note,
				CreatedBy:    user,
				VendeurNom:   nomVendeur,
			})
			if err != nil {
				return err
			}

			document.Set("items", []map[string]any{{
				"name": "Carte cadeau " + giftcards.AfficherCarte(
					carte.GetString("code"), carte.GetString("code_source")),
				"quantity":       1,
				"unit_price_ttc": montant,
				"total_ttc":      montant,
				"total_ht":       0,
				"tva_rate":       0,
				"gift_card_id":   carte.Id,
			}})
			document.Set("hash", hash.ComputeDocumentHash(document))
			if err := tx.SaveRecord(document); err != nil {
				return err
			}

			if p.AccountingCategory == "cash" {
				cmCol, err := tx.FindCollectionByNameOrId("cash_movements")
				if err != nil {
					return err
				}
				cm := models.NewRecord(cmCol)
				cm.Set("owner_company", in.OwnerCompany)
				cm.Set("session", session.Id)
				cm.Set("movement_type", "cash_in")
				cm.Set("amount", montant)
				cm.Set("reason", fmt.Sprintf("Vente carte cadeau %s", numero))
				cm.Set("related_invoice", document.Id)
				if user != "" {
					cm.Set("created_by", user)
				}
				cm.Set("meta", map[string]any{
					"source":         "gift_card_sale",
					"invoice_id":     document.Id,
					"invoice_number": numero,
					"method_code":    p.MethodCode,
					"amount_paid":    recu,
					"change":         monnaie,
				})
				if err := tx.SaveRecord(cm); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			if _, nomme := giftcards.EstErreur(err); nomme {
				return repondreRefusCarte(c, err)
			}
			return apis.NewApiError(http.StatusInternalServerError, "Erreur lors de la vente de la carte", err)
		}

		log.Printf("🎁 Carte cadeau vendue : %s, %.2f € (%s)", document.GetString("number"), montant, p.MethodLabel)
		envoyerPlusTard(app, carte.Id, giftcards.MailVente)
		return c.JSON(http.StatusCreated, map[string]any{
			"card":            versReponse(carte),
			"document_id":     document.Id,
			"document_number": document.GetString("number"),
			"change":          monnaie,
		})
	}, apis.RequireRecordAuth())

	// ── Gestes d'administrateur sur une carte ──────────────────────────────
	type geste struct {
		Motif     string  `json:"motif"`
		Montant   float64 `json:"montant"`
		ExpiresOn string  `json:"expires_on"`
	}
	administrer := func(action func(tx *daos.Dao, id string, g geste, user string) (*models.Record, error)) echo.HandlerFunc {
		return exigerAdmin(func(c echo.Context) error {
			var g geste
			if err := c.Bind(&g); err != nil {
				return apis.NewBadRequestError("Corps de requête invalide", err)
			}
			var carte *models.Record
			err := app.Dao().RunInTransaction(func(tx *daos.Dao) error {
				var err error
				carte, err = action(tx, c.PathParam("id"), g, idUtilisateur(c))
				return err
			})
			if err != nil {
				return repondreRefusCarte(c, err)
			}
			return c.JSON(http.StatusOK, versReponse(carte))
		})
	}
	// ── E-mail : saisir l'adresse, envoyer le relevé (session) ──────────────
	// L'adresse est celle à qui le décompte et le rappel partiront (§8). Elle
	// s'écrit ici, jamais par l'API : la collection n'a pas de règle d'écriture.
	router.POST("/api/gift-cards/:id/email", func(c echo.Context) error {
		var corps struct {
			Email string `json:"email"`
		}
		if err := c.Bind(&corps); err != nil {
			return apis.NewBadRequestError("Corps de requête invalide", err)
		}
		adresse := strings.TrimSpace(corps.Email)
		if adresse != "" {
			if _, err := mail.ParseAddress(adresse); err != nil {
				return repondreRefusCarte(c, &giftcards.Erreur{Code: "email_invalide", Message: "Adresse e-mail invalide."})
			}
		}
		carte, err := app.Dao().FindRecordById("gift_cards", c.PathParam("id"))
		if err != nil {
			return repondreRefusCarte(c, &giftcards.Erreur{Code: "carte_inconnue", Message: "Carte cadeau introuvable."})
		}
		carte.Set("buyer_email", adresse)
		if err := app.Dao().SaveRecord(carte); err != nil {
			return apis.NewApiError(http.StatusInternalServerError, "Adresse non enregistrée", err)
		}
		return c.JSON(http.StatusOK, versReponse(carte))
	}, apis.RequireRecordAuth())

	// Envoi À LA DEMANDE : on attend la réponse du serveur d'envoi, pour dire
	// au vendeur si c'est parti.
	router.POST("/api/gift-cards/:id/send-statement", func(c echo.Context) error {
		carte, err := app.Dao().FindRecordById("gift_cards", c.PathParam("id"))
		if err != nil {
			return repondreRefusCarte(c, &giftcards.Erreur{Code: "carte_inconnue", Message: "Carte cadeau introuvable."})
		}
		if strings.TrimSpace(carte.GetString("buyer_email")) == "" {
			return repondreRefusCarte(c, &giftcards.Erreur{Code: "email_absent", Message: "Cette carte n'a pas d'adresse e-mail."})
		}
		if err := giftcards.Envoyer(app.Dao(), carte.Id, giftcards.MailReleve, giftcards.ExpediteurPocketBase(app)); err != nil {
			return repondreRefusCarte(c, &giftcards.Erreur{Code: "envoi_echoue", Message: "L'e-mail n'est pas parti : " + err.Error()})
		}
		return c.JSON(http.StatusOK, map[string]any{"envoye": true})
	}, apis.RequireRecordAuth())

	router.POST("/api/gift-cards/:id/cancel", administrer(func(tx *daos.Dao, id string, g geste, user string) (*models.Record, error) {
		return giftcards.Annuler(tx, id, g.Motif, user)
	}), apis.RequireRecordAuth())
	router.POST("/api/gift-cards/:id/adjust", administrer(func(tx *daos.Dao, id string, g geste, user string) (*models.Record, error) {
		return giftcards.Ajuster(tx, id, g.Montant, g.Motif, user)
	}), apis.RequireRecordAuth())
	router.POST("/api/gift-cards/:id/extend", administrer(func(tx *daos.Dao, id string, g geste, user string) (*models.Record, error) {
		return giftcards.Prolonger(tx, id, strings.TrimSpace(g.ExpiresOn), g.Motif, user, jourCarte())
	}), apis.RequireRecordAuth())
}

// envoyerPlusTard envoie un e-mail de carte SANS faire attendre la caisse :
// SMTP peut prendre des secondes, ou échouer. L'issue est écrite sur la carte
// (`last_email_error`) et se lit sur sa fiche.
func envoyerPlusTard(app *pocketbase.PocketBase, carteID, nature string) {
	go func() {
		if err := giftcards.Envoyer(app.Dao(), carteID, nature, giftcards.ExpediteurPocketBase(app)); err != nil {
			log.Printf("🎁 carte %s : e-mail %s non envoyé — %v", carteID, nature, err)
		}
	}()
}

// envoyerReleves envoie le décompte de chaque carte, une seule fois par carte.
func envoyerReleves(app *pocketbase.PocketBase, cartes []string) {
	vues := map[string]bool{}
	for _, id := range cartes {
		if !vues[id] {
			vues[id] = true
			envoyerPlusTard(app, id, giftcards.MailReleve)
		}
	}
}

// sessionPourEncaissement rend la session où ranger un encaissement : celle
// fournie si elle est ouverte et de cette caisse, sinon celle du jour.
// Même règle que `POST /api/pos/ticket` (étape 3).
func sessionPourEncaissement(dao *daos.Dao, sessionID, company, caisse, user string) (*models.Record, error) {
	if sessionID != "" {
		session, err := dao.FindRecordById("cash_sessions", sessionID)
		if err != nil {
			return nil, &giftcards.Erreur{Code: "session_introuvable", Message: "Session introuvable."}
		}
		if session.GetString("status") != "open" || session.GetString("cash_register") != caisse {
			return nil, &giftcards.Erreur{Code: "session_invalide", Message: "La session n'est pas ouverte sur cette caisse."}
		}
		return session, nil
	}
	return backend.SessionDuJour(dao, company, caisse, user)
}
