// backend/giftcards/code.go
// ═══════════════════════════════════════════════════════════════════════════
// LE CODE D'UNE CARTE CADEAU
// ═══════════════════════════════════════════════════════════════════════════
//
// Une carte est AU PORTEUR : connaître son code suffit à la dépenser. Le code
// est donc tiré au hasard (crypto/rand), jamais séquentiel — un numéro qui se
// suit ferait deviner les cartes voisines (09-cartes-cadeaux.md, §3.3).
//
// Forme stockée : 13 caractères de l'alphabet de Crockford en base 32 (sans
// I, L, O, U), soit 12 caractères aléatoires (60 bits) et un caractère de
// contrôle Luhn mod 32. Forme imprimée : `AXE-XXXX-XXXX-XXXX-C`. Le QR code et
// le code-barres portent `AXE` suivi des 13 caractères, sans tiret.
//
// Le contrôle détecte toute faute sur un caractère et presque toutes les
// inversions de deux voisins : un code mal saisi est refusé AVANT la moindre
// lecture de la base.
package giftcards

import (
	"crypto/rand"
	"errors"
	"math/big"
	"strings"
)

const (
	alphabet     = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
	longueurAlea = 12
	// LongueurCode est la longueur de la forme stockée (aléa + contrôle).
	LongueurCode = longueurAlea + 1
	// Prefixe précède le code imprimé et le contenu du QR code.
	Prefixe = "AXE"
)

// ErrCodeInvalide : la saisie n'a pas la forme d'un code, ou son caractère de
// contrôle ne correspond pas. Aucune base n'a été lue.
var ErrCodeInvalide = errors.New("code de carte invalide")

// Generer tire un nouveau code, sous sa forme stockée.
func Generer() (string, error) {
	var b strings.Builder
	max := big.NewInt(int64(len(alphabet)))
	for i := 0; i < longueurAlea; i++ {
		n, err := rand.Int(rand.Reader, max)
		if err != nil {
			return "", err
		}
		b.WriteByte(alphabet[n.Int64()])
	}
	corps := b.String()
	return corps + string(alphabet[controle(corps)]), nil
}

// Normaliser rend la forme stockée d'une saisie — clavier ou scanette.
// Tirets, espaces et casse sont ignorés, le préfixe `AXE` est retiré, et les
// lettres que l'œil confond sont corrigées (O → 0, I et L → 1).
func Normaliser(saisie string) (string, error) {
	s := strings.ToUpper(saisie)
	s = strings.NewReplacer("-", "", " ", "", "\t", "").Replace(s)
	if len(s) == len(Prefixe)+LongueurCode && strings.HasPrefix(s, Prefixe) {
		s = s[len(Prefixe):]
	}
	s = strings.NewReplacer("O", "0", "I", "1", "L", "1").Replace(s)
	if len(s) != LongueurCode {
		return "", ErrCodeInvalide
	}
	for i := 0; i < len(s); i++ {
		if strings.IndexByte(alphabet, s[i]) < 0 {
			return "", ErrCodeInvalide
		}
	}
	if alphabet[controle(s[:longueurAlea])] != s[longueurAlea] {
		return "", ErrCodeInvalide
	}
	return s, nil
}

// Afficher rend la forme imprimée : `AXE-XXXX-XXXX-XXXX-C`.
func Afficher(code string) string {
	if len(code) != LongueurCode {
		return code
	}
	return Prefixe + "-" + code[0:4] + "-" + code[4:8] + "-" + code[8:12] + "-" + code[12:]
}

// Contenu rend ce que portent le QR code et le code-barres.
func Contenu(code string) string {
	return Prefixe + code
}

// Masquer rend la forme affichable dans un e-mail : les huit premiers
// caractères aléatoires sont cachés. Un e-mail intercepté ne doit pas suffire
// à dépenser la carte (§8).
func Masquer(code string) string {
	if len(code) != LongueurCode {
		return "••••"
	}
	return Prefixe + "-••••-••••-" + code[8:12] + "-" + code[12:]
}

// controle calcule le caractère de contrôle Luhn mod 32 d'un corps de code.
func controle(corps string) int {
	const n = len(alphabet)
	facteur := 2
	somme := 0
	for i := len(corps) - 1; i >= 0; i-- {
		v := strings.IndexByte(alphabet, corps[i]) * facteur
		somme += v/n + v%n
		if facteur == 2 {
			facteur = 1
		} else {
			facteur = 2
		}
	}
	return (n - somme%n) % n
}
