package descriptionhtml

import (
	"strings"
	"testing"
)

// Les mêmes cas que `frontend/lib/catalog/html-colle.test.ts` : les deux
// copies de la règle doivent répondre pareil.
func TestSortBalise(t *testing.T) {
	for _, b := range []string{"p", "H2", "ul", "li", "table", "td", "strong", "a", "div"} {
		if SortBalise(b) != Garder {
			t.Errorf("%s : attendu Garder", b)
		}
	}
	for _, b := range []string{"span", "font", "section", "article"} {
		if SortBalise(b) != Deballer {
			t.Errorf("%s : attendu Deballer", b)
		}
	}
	for _, b := range []string{"script", "style", "img", "iframe", "svg", "picture"} {
		if SortBalise(b) != Retirer {
			t.Errorf("%s : attendu Retirer", b)
		}
	}
}

func TestAttributGarde(t *testing.T) {
	cas := []struct {
		balise, nom, valeur, attendu string
		garde                        bool
	}{
		{"h1", "style", "--tw-border-spacing-x: 0; color: red", "", false},
		{"div", "class", "wc-product-container mt-4 text-sm", "wc-product-container", true},
		{"div", "class", "mt-4 text-sm", "", false},
		{"p", "data-start", "12", "", false},
		{"h2", "id", "specs", "", false},
		{"span", "itemprop", "name", "", false},
		{"a", "href", "https://arturia.com", "https://arturia.com", true},
		{"a", "href", "javascript:alert(1)", "", false},
		{"p", "href", "https://arturia.com", "", false},
		{"td", "colspan", "2", "2", true},
		{"td", "colspan", "abc", "", false},
	}
	for _, c := range cas {
		v, ok := AttributGarde(c.balise, c.nom, c.valeur)
		if ok != c.garde || v != c.attendu {
			t.Errorf("%s[%s=%q] : rendu (%q, %v), attendu (%q, %v)",
				c.balise, c.nom, c.valeur, v, ok, c.attendu, c.garde)
		}
	}
}

// Forme réelle d'une fiche du 18 décembre 2026 (MiniFuse 2 Blanc), réduite.
func TestNettoyerFicheTailwind(t *testing.T) {
	source := `<h1 style="--tw-border-spacing-x: 0; --tw-ring-color: rgb(59 130 246 / .5); font-size: 24px">Arturia MiniFuse 2</h1>` +
		`<!--StartFragment--><div class="mt-4 wc-product-container"><p data-start="3" style="margin: 0">Son <span style="color:#333">pro</span>, format <strong class="font-bold">mini</strong>.</p>` +
		`<img src="https://exemple.test/a.jpg" alt="photo">` +
		`<table style="border-collapse: collapse"><tbody><tr><th style="padding: 4px">Entrées</th><td colspan="2" style="background: url(/static/x.svg)">2</td></tr></tbody></table>` +
		`<ul style="list-style: disc"><li style="padding:0">USB-C</li></ul><script>alert(1)</script></div>`

	propre, err := Nettoyer(source)
	if err != nil {
		t.Fatal(err)
	}
	attendu := `<h1>Arturia MiniFuse 2</h1><div class="wc-product-container"><p>Son pro, format <strong>mini</strong>.</p>` +
		`<table><tbody><tr><th>Entrées</th><td colspan="2">2</td></tr></tbody></table>` +
		`<ul><li>USB-C</li></ul></div>`
	if propre != attendu {
		t.Errorf("rendu :\n%s\nattendu :\n%s", propre, attendu)
	}
	for _, interdit := range []string{"style=", "--tw-", "data-", "<span", "<img", "<script", "<!--"} {
		if strings.Contains(propre, interdit) {
			t.Errorf("reste %q", interdit)
		}
	}

	avant, _ := TexteVisible(source)
	apres, _ := TexteVisible(propre)
	if avant != apres {
		t.Errorf("le texte a changé :\n%q\n%q", avant, apres)
	}
}

// Le gabarit maison ne doit pas perdre sa classe, et rien n'y bouge d'autre
// que les styles.
func TestNettoyerGarderGabarit(t *testing.T) {
	propre, err := Nettoyer(`<div class="wc-product-description"><h2>Points forts</h2><p>Un texte &amp; des <em>accents</em> : é</p></div>`)
	if err != nil {
		t.Fatal(err)
	}
	attendu := `<div class="wc-product-description"><h2>Points forts</h2><p>Un texte &amp; des <em>accents</em> : é</p></div>`
	if propre != attendu {
		t.Errorf("rendu %s", propre)
	}
}

func TestNettoyerIdempotent(t *testing.T) {
	une, _ := Nettoyer(`<p style="x"><span>a</span> <b class="c">b</b></p>`)
	deux, _ := Nettoyer(une)
	if une != deux {
		t.Errorf("%q puis %q", une, deux)
	}
}
