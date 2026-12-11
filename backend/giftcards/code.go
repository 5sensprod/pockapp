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

// ═══════════════════════════════════════════════════════════════════════════
// LE NUMÉRO SAISI — cartes déjà imprimées (11 décembre 2026)
// ═══════════════════════════════════════════════════════════════════════════
//
// Un magasin qui a fait imprimer ses cartes ailleurs garde LEUR numéro : il est
// saisi (ou scanné) à la vente au lieu d'être tiré. Il n'a ni préfixe ni
// caractère de contrôle — c'est l'imprimeur qui l'a choisi —, d'où une forme à
// part, marquée sur la carte par `code_source = saisi`.

// Sources d'un code de carte.
const (
	SourceGenere = "genere"
	SourceSaisi  = "saisi"
)

// ErrNumeroInvalide : la saisie ne peut pas être le numéro d'une carte.
var ErrNumeroInvalide = errors.New("numéro de carte invalide")

// NormaliserSaisi rend la forme stockée d'un numéro imprimé ailleurs :
// majuscules, sans espaces ni tirets, de 4 à 32 lettres ou chiffres.
func NormaliserSaisi(saisie string) (string, error) {
	s := strings.ToUpper(strings.NewReplacer("-", "", " ", "", "\t", "").Replace(saisie))
	if len(s) < 4 || len(s) > 32 {
		return "", ErrNumeroInvalide
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= 'A' && c <= 'Z') && !(c >= '0' && c <= '9') {
			return "", ErrNumeroInvalide
		}
	}
	return s, nil
}

// AfficherCarte rend le code tel qu'on le lit : formaté s'il a été tiré, tel
// quel s'il a été saisi.
func AfficherCarte(code, source string) string {
	if source == SourceSaisi {
		return code
	}
	return Afficher(code)
}

// ContenuCarte rend ce que porte le code-barres : `AXE` + code s'il a été
// tiré, le numéro lui-même s'il a été saisi — c'est lui que la scanette lit.
func ContenuCarte(code, source string) string {
	if source == SourceSaisi {
		return code
	}
	return Contenu(code)
}

// MasquerCarte masque un code pour un e-mail, quelle que soit sa source.
func MasquerCarte(code, source string) string {
	if source != SourceSaisi {
		return Masquer(code)
	}
	if len(code) <= 4 {
		return "••••"
	}
	return "••••" + code[len(code)-4:]
}

// NormaliserSaisieCarte rend la forme stockée d'une saisie quelle que soit la
// source de la carte : code PocketApp d'abord, numéro imprimé ailleurs sinon.
// Elle ne dit pas QUELLE carte : c'est Trouver qui la cherche.
func NormaliserSaisieCarte(saisie string) (string, error) {
	if code, err := Normaliser(saisie); err == nil {
		return code, nil
	}
	return NormaliserSaisi(saisie)
}
