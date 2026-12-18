// Package descriptionhtml réduit le HTML d'une description à sa STRUCTURE.
//
// Un copier-coller depuis le site d'un fournisseur recopie aussi ses styles en
// ligne. Mesuré le 18 décembre 2026 sur la base du magasin : 28 fiches importées
// d'AppPos portent les variables `--tw-…` de Tailwind, la MiniFuse 2 Blanc pèse
// 68 841 caractères pour 1 609 de texte, et 13 dépassent les 20 000 que le
// schéma accepte — elles refusaient toute modification.
//
// ⚠️ La même règle existe en TypeScript, `frontend/lib/catalog/html-colle.ts`,
// appliquée au collage dans l'éditeur. Les listes doivent rester les mêmes ;
// les cas de test sont partagés (`nettoyer_test.go`, `html-colle.test.ts`).
package descriptionhtml

import (
	"regexp"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// Balises retirées AVEC leur contenu.
var balisesRetirees = map[string]bool{
	"script": true, "style": true, "meta": true, "link": true, "title": true,
	"head": true, "noscript": true, "template": true, "iframe": true,
	"object": true, "embed": true, "svg": true, "math": true, "form": true,
	"input": true, "button": true, "textarea": true, "select": true,
	"img": true, "picture": true, "video": true, "audio": true, "source": true,
}

// Balises gardées. Toute autre est DÉBALLÉE : son contenu reste, pas elle.
var balisesGardees = map[string]bool{
	"p": true, "br": true, "hr": true, "div": true,
	"h1": true, "h2": true, "h3": true, "h4": true, "h5": true, "h6": true,
	"ul": true, "ol": true, "li": true,
	"strong": true, "b": true, "em": true, "i": true, "u": true,
	"sub": true, "sup": true, "blockquote": true, "a": true,
	"table": true, "thead": true, "tbody": true, "tfoot": true,
	"tr": true, "th": true, "td": true,
}

// Sort est ce qu'on fait d'une balise.
type Sort int

const (
	Garder Sort = iota
	Deballer
	Retirer
)

// SortBalise dit ce qu'on fait d'une balise.
func SortBalise(balise string) Sort {
	nom := strings.ToLower(balise)
	if balisesRetirees[nom] {
		return Retirer
	}
	if balisesGardees[nom] {
		return Garder
	}
	return Deballer
}

var (
	classeGardee = regexp.MustCompile(`(?i)^wc-[a-z0-9_-]+$`)
	lienSur      = regexp.MustCompile(`(?i)^(https?:|mailto:|tel:|/|#)`)
	fusion       = regexp.MustCompile(`^\d{1,2}$`)
)

// AttributGarde rend la valeur à garder pour un attribut, et false pour le
// retirer. Une classe ne garde que ses jetons `wc-…` ; un lien n'est gardé que
// s'il est sûr.
func AttributGarde(balise, nom, valeur string) (string, bool) {
	b := strings.ToLower(balise)
	n := strings.ToLower(nom)
	switch {
	case n == "class":
		var gardes []string
		for _, jeton := range strings.Fields(valeur) {
			if classeGardee.MatchString(jeton) {
				gardes = append(gardes, jeton)
			}
		}
		if len(gardes) == 0 {
			return "", false
		}
		return strings.Join(gardes, " "), true
	case b == "a" && n == "href":
		v := strings.TrimSpace(valeur)
		if v == "" || !lienSur.MatchString(v) {
			return "", false
		}
		return v, true
	case b == "a" && n == "title":
		return valeur, true
	case (b == "td" || b == "th") && (n == "colspan" || n == "rowspan"):
		v := strings.TrimSpace(valeur)
		if !fusion.MatchString(v) {
			return "", false
		}
		return v, true
	}
	return "", false
}

func nettoyerNoeud(n *html.Node) {
	for enfant := n.FirstChild; enfant != nil; {
		suivant := enfant.NextSibling
		switch enfant.Type {
		case html.CommentNode, html.DoctypeNode:
			n.RemoveChild(enfant)
		case html.ElementNode:
			switch SortBalise(enfant.Data) {
			case Retirer:
				n.RemoveChild(enfant)
			case Deballer:
				nettoyerNoeud(enfant)
				for petit := enfant.FirstChild; petit != nil; {
					p := petit.NextSibling
					enfant.RemoveChild(petit)
					n.InsertBefore(petit, enfant)
					petit = p
				}
				n.RemoveChild(enfant)
			case Garder:
				nettoyerNoeud(enfant)
				gardes := enfant.Attr[:0]
				for _, a := range enfant.Attr {
					if a.Namespace != "" {
						continue
					}
					if v, ok := AttributGarde(enfant.Data, a.Key, a.Val); ok {
						a.Val = v
						gardes = append(gardes, a)
					}
				}
				enfant.Attr = gardes
			}
		}
		enfant = suivant
	}
}

func fragment(source string) ([]*html.Node, error) {
	contexte := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	return html.ParseFragment(strings.NewReader(source), contexte)
}

// Nettoyer rend le HTML réduit à sa structure.
func Nettoyer(source string) (string, error) {
	noeuds, err := fragment(source)
	if err != nil {
		return "", err
	}
	racine := &html.Node{Type: html.ElementNode, Data: "body", DataAtom: atom.Body}
	for _, n := range noeuds {
		racine.AppendChild(n)
	}
	nettoyerNoeud(racine)
	var sortie strings.Builder
	for n := racine.FirstChild; n != nil; n = n.NextSibling {
		if err := html.Render(&sortie, n); err != nil {
			return "", err
		}
	}
	return strings.TrimSpace(sortie.String()), nil
}

// TexteVisible rend le texte que lit un visiteur, espaces réduits : ce qui
// est sous une balise retirée n'en fait pas partie. Sert à vérifier que le
// nettoyage n'a fait perdre aucun mot.
func TexteVisible(source string) (string, error) {
	noeuds, err := fragment(source)
	if err != nil {
		return "", err
	}
	var b strings.Builder
	var parcourir func(*html.Node)
	parcourir = func(n *html.Node) {
		if n.Type == html.ElementNode && SortBalise(n.Data) == Retirer {
			return
		}
		// Pas d'espace après un nœud texte : une balise déballée laisse des
		// nœuds voisins que le prochain analyseur recollera.
		if n.Type == html.TextNode {
			b.WriteString(n.Data)
		}
		if n.Type == html.ElementNode && SortBalise(n.Data) == Garder {
			b.WriteByte(' ')
		}
		for c := n.FirstChild; c != nil; c = c.NextSibling {
			parcourir(c)
		}
	}
	for _, n := range noeuds {
		parcourir(n)
	}
	return strings.Join(strings.Fields(b.String()), " "), nil
}
