// backend/giftcards/emails.go
// ═══════════════════════════════════════════════════════════════════════════
// LES E-MAILS D'UNE CARTE CADEAU (09-cartes-cadeaux.md, §8)
// ═══════════════════════════════════════════════════════════════════════════
//
// Trois messages, à l'adresse de l'acheteur (`buyer_email`) et à elle seule :
//
//   - « vente »  : la carte vient d'être achetée ;
//   - « releve » : le décompte, après un achat payé par la carte ou un
//     recrédit — ou à la demande, depuis la fiche ;
//   - « rappel » : la carte expire dans 30 jours et porte encore un solde.
//
// Par le SMTP de PocketBase, le même que les factures et les devis
// (`pb.NewMailClient()`) : ni nouveau service, ni nouvelle clé.
//
// ⚠️ Le code : COMPLET dans l'e-mail de vente, et là seulement (décision du
// propriétaire, 8 décembre 2026) — l'acheteur doit pouvoir retrouver sa carte
// s'il perd l'étiquette. MASQUÉ dans le relevé et le rappel (`Masquer`) : une
// carte est au porteur, et ces messages-là n'ont pas à la redonner. Aucun article, aucun prix d'article ne part : un solde, une date,
// le montant du dernier mouvement.
//
// Un envoi ne bloque JAMAIS une vente : il a lieu après la transaction, et son
// échec est écrit sur la carte (`last_email_error`), visible sur la fiche.
package giftcards

import (
	"errors"
	"fmt"
	"html"
	"net/mail"
	"strings"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/daos"
	"github.com/pocketbase/pocketbase/models"
	"github.com/pocketbase/pocketbase/tools/mailer"
	"github.com/pocketbase/pocketbase/tools/types"

	"pocket-react/backend/promo"
)

// Natures d'e-mail.
const (
	MailVente  = "vente"
	MailReleve = "releve"
	MailRappel = "rappel"
)

// Message est un e-mail prêt à partir.
type Message struct {
	A     string
	Sujet string
	HTML  string
}

// Expediteur envoie un message. Injecté : les tests n'envoient rien.
type Expediteur func(Message) error

// ErrSMTPAbsent : PocketBase n'a pas de SMTP configuré sur ce poste.
var ErrSMTPAbsent = errors.New("aucun serveur d'envoi (SMTP) n'est configuré")

// ExpediteurPocketBase envoie par le SMTP réglé dans PocketBase. Sans SMTP,
// PocketBase retomberait sur `sendmail`, absent sous Windows : on refuse net.
func ExpediteurPocketBase(app *pocketbase.PocketBase) Expediteur {
	return func(m Message) error {
		reglages := app.Settings()
		if !reglages.Smtp.Enabled {
			return ErrSMTPAbsent
		}
		return app.NewMailClient().Send(&mailer.Message{
			From: mail.Address{
				Address: reglages.Meta.SenderAddress,
				Name:    reglages.Meta.SenderName,
			},
			To:      []mail.Address{{Address: m.A}},
			Subject: m.Sujet,
			HTML:    m.HTML,
		})
	}
}

func euros(v float64) string {
	return strings.Replace(fmt.Sprintf("%.2f €", v), ".", ",", 1)
}

func dateFr(jour string) string {
	if len(jour) != 10 {
		return jour
	}
	return jour[8:10] + "/" + jour[5:7] + "/" + jour[0:4]
}

// ComposerMessage écrit l'e-mail d'une carte. `dernier` est le dernier
// mouvement de la carte (pour le relevé), `magasin` le nom de l'entreprise.
func ComposerMessage(nature string, carte, dernier *models.Record, magasin string) (Message, error) {
	adresse := strings.TrimSpace(carte.GetString("buyer_email"))
	if _, err := mail.ParseAddress(adresse); err != nil {
		return Message{}, fmt.Errorf("adresse e-mail invalide : %q", adresse)
	}
	code := MasquerCarte(carte.GetString("code"), carte.GetString("code_source"))
	if nature == MailVente {
		code = AfficherCarte(carte.GetString("code"), carte.GetString("code_source"))
	}
	solde := euros(carte.GetFloat("balance"))
	fin := dateFr(carte.GetString("expires_on"))
	nomMagasin := magasin
	if nomMagasin == "" {
		nomMagasin = "notre magasin"
	}

	var sujet string
	var corps []string
	switch nature {
	case MailVente:
		sujet = "Votre carte cadeau " + nomMagasin
		corps = []string{
			fmt.Sprintf("Merci pour l'achat de votre carte cadeau de <strong>%s</strong>.",
				euros(carte.GetFloat("initial_amount"))),
			fmt.Sprintf("Elle est valable jusqu'au <strong>%s</strong>, en une ou plusieurs fois, "+
				"dans notre magasin. Vous recevrez le décompte après chaque achat.", fin),
		}
	case MailReleve:
		sujet = "Solde de votre carte cadeau : " + solde
		if dernier != nil {
			montant := dernier.GetFloat("amount")
			jour := dateFr(promo.JourParis(dernier.GetDateTime("created").Time()))
			switch dernier.GetString("kind") {
			case "utilisation":
				corps = append(corps, fmt.Sprintf("Achat réglé par votre carte le %s : <strong>%s</strong>.", jour, euros(-montant)))
			case "recredit":
				corps = append(corps, fmt.Sprintf("Remboursement porté sur votre carte le %s : <strong>%s</strong>.", jour, euros(montant)))
			}
		}
		corps = append(corps,
			fmt.Sprintf("Il reste <strong>%s</strong> sur votre carte, valable jusqu'au <strong>%s</strong>.", solde, fin))
	case MailRappel:
		sujet = "Votre carte cadeau expire le " + fin
		corps = []string{
			fmt.Sprintf("Il reste <strong>%s</strong> sur votre carte cadeau, valable jusqu'au <strong>%s</strong>.", solde, fin),
			"Passé cette date, le solde ne pourra plus être utilisé. Nous serons heureux de vous accueillir d'ici là.",
		}
	default:
		return Message{}, fmt.Errorf("nature d'e-mail inconnue : %q", nature)
	}

	var b strings.Builder
	b.WriteString(`<!DOCTYPE html><html><head><meta charset="UTF-8"></head>`)
	b.WriteString(`<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">`)
	b.WriteString(`<div style="max-width: 600px; margin: 0 auto; padding: 20px;">`)
	b.WriteString(`<p>Bonjour,</p>`)
	for _, p := range corps {
		b.WriteString("<p>" + p + "</p>")
	}
	b.WriteString(`<p style="margin: 24px 0; padding: 12px; background: #f5f5f5; font-family: monospace; font-size: 16px; text-align: center;">`)
	b.WriteString("Carte " + html.EscapeString(code) + "</p>")
	b.WriteString(`<p>À bientôt,<br>` + html.EscapeString(nomMagasin) + `</p>`)
	b.WriteString(`<hr style="margin: 30px 0; border: none; border-top: 1px solid #eee;">`)
	if nature == MailVente {
		b.WriteString(`<p style="color: #999; font-size: 12px;">Conservez ce message : le code ci-dessus ` +
			`permet d'utiliser la carte. Il n'apparaîtra plus en entier dans nos prochains e-mails.</p>`)
	} else {
		b.WriteString(`<p style="color: #999; font-size: 12px;">Pour votre sécurité, le code complet de la carte ` +
			`n'apparaît que sur la carte et dans l'e-mail reçu à l'achat.</p>`)
	}
	b.WriteString(`</div></body></html>`)

	return Message{A: adresse, Sujet: sujet, HTML: b.String()}, nil
}

// Envoyer compose et envoie l'e-mail `nature` d'une carte, puis écrit l'issue
// sur la carte : `last_email_at`, `last_email_error` (vide si l'envoi a
// réussi) et, pour un rappel réussi, `reminder_sent_at`.
//
// Une carte sans adresse n'envoie rien et ne renvoie pas d'erreur.
func Envoyer(dao *daos.Dao, carteID, nature string, envoyer Expediteur) error {
	carte, err := dao.FindRecordById("gift_cards", carteID)
	if err != nil {
		return err
	}
	if strings.TrimSpace(carte.GetString("buyer_email")) == "" {
		return nil
	}

	var dernier *models.Record
	if mvts, err := dao.FindRecordsByFilter("gift_card_movements",
		"gift_card = {:c}", "-created", 1, 0, dbx.Params{"c": carte.Id}); err == nil && len(mvts) > 0 {
		dernier = mvts[0]
	}
	magasin := ""
	if societe, err := dao.FindRecordById("companies", carte.GetString("owner_company")); err == nil {
		magasin = societe.GetString("trade_name")
		if magasin == "" {
			magasin = societe.GetString("name")
		}
	}

	msg, issue := ComposerMessage(nature, carte, dernier, magasin)
	if issue == nil {
		issue = envoyer(msg)
	}

	// L'issue s'écrit sur une carte RELUE dans une transaction : l'envoi a
	// pu durer, et un débit passé entre-temps ne doit pas être écrasé par le
	// solde lu avant l'envoi. Seuls les champs d'e-mail sont posés.
	errSauve := dao.RunInTransaction(func(tx *daos.Dao) error {
		fraiche, err := tx.FindRecordById("gift_cards", carte.Id)
		if err != nil {
			return err
		}
		fraiche.Set("last_email_at", types.NowDateTime())
		fraiche.Set("last_email_error", "")
		if issue != nil {
			fraiche.Set("last_email_error", issue.Error())
		} else if nature == MailRappel {
			fraiche.Set("reminder_sent_at", types.NowDateTime())
		}
		return tx.SaveRecord(fraiche)
	})
	if issue != nil {
		return issue
	}
	return errSauve
}
