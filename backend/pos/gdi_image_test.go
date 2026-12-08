package pos

import (
	"image"
	"image/color"
	"testing"
)

// Une ligne de DIB se complète à 4 octets : sans cela l'image sort cisaillée.
func TestVersBGR24CompleteLesLignes(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 3, 2)) // 9 octets → 12 par ligne
	img.Set(0, 0, color.RGBA{R: 10, G: 20, B: 30, A: 255})
	img.Set(2, 1, color.RGBA{R: 1, G: 2, B: 3, A: 255})

	bits, w, h := versBGR24(img)
	if w != 3 || h != 2 || len(bits) != 24 {
		t.Fatalf("taille %dx%d, %d octets ; attendu 3x2, 24", w, h, len(bits))
	}
	if bits[0] != 30 || bits[1] != 20 || bits[2] != 10 {
		t.Fatalf("premier pixel %v, attendu BGR 30 20 10", bits[0:3])
	}
	if d := 12 + 2*3; bits[d] != 3 || bits[d+1] != 2 || bits[d+2] != 1 {
		t.Fatalf("dernier pixel %v, attendu 3 2 1", bits[d:d+3])
	}
}

// Un pixel transparent sort BLANC, jamais noir.
func TestVersBGR24FondBlanc(t *testing.T) {
	bits, _, _ := versBGR24(image.NewRGBA(image.Rect(0, 0, 1, 1)))
	if bits[0] != 255 || bits[1] != 255 || bits[2] != 255 {
		t.Fatalf("pixel transparent rendu %v", bits[0:3])
	}
}

func TestEchelleImpression(t *testing.T) {
	// Code de 49 mm rendu à 300 dpi (579 px) sur une A4 à 600 dpi : taille
	// réelle, soit ×2 — et non étiré aux 4960 px de la page.
	if got := echelleImpression(4960, 7016, 579, 217, 600); got != 2 {
		t.Errorf("A4 600 dpi : %v, attendu 2", got)
	}
	// Étiquette produit rendue à la largeur du rouleau, pilote à 300 dpi :
	// rien ne change.
	if got := echelleImpression(696, 300, 696, 300, 300); got != 1 {
		t.Errorf("rouleau : %v, attendu 1", got)
	}
	// Trop grande pour la page : elle est réduite pour tenir.
	if got := echelleImpression(300, 300, 600, 100, 300); got != 0.5 {
		t.Errorf("réduction : %v, attendu 0,5", got)
	}
	// Résolution inconnue : on retombe sur « tenir dans la page ».
	if got := echelleImpression(1000, 1000, 500, 100, 0); got != 2 {
		t.Errorf("sans dpi : %v, attendu 2", got)
	}
}
