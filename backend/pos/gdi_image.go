// backend/pos/gdi_image.go
// ═══════════════════════════════════════════════════════════════════════════
// L'IMAGE ENVOYÉE AU PILOTE — format et taille, sans appel Windows
// ═══════════════════════════════════════════════════════════════════════════
//
// Séparé de gdiprint_windows.go pour être testé : ce sont deux règles pures.
package pos

import (
	"image"
	"image/draw"
)

// ImageDPI est la résolution à laquelle le client RENDS une étiquette
// (`PRINT_DPI`, frontend/lib/labels/render-product-label.ts). Elle dit la
// taille réelle de l'image : 300 px font 25,4 mm.
const ImageDPI = 300

// versBGR24 aplatit l'image sur fond BLANC et la rend en DIB 24 bits,
// bleu-vert-rouge, chaque ligne complétée à un multiple de 4 octets.
//
// Pourquoi 24 bits et non 32 : les pilotes PostScript — « Adobe PDF » en
// tête — rendent une page BLANCHE pour un DIB 32 bits passé à StretchDIBits
// (constaté le 8 décembre 2026). Le 24 bits est le format que tout pilote
// accepte, étiqueteuse comprise. Le fond blanc compte : un canvas
// transparent sortirait noir sans lui.
func versBGR24(src image.Image) (bits []byte, largeur, hauteur int) {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()

	flat := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.Draw(flat, flat.Bounds(), image.NewUniform(image.White), image.Point{}, draw.Src)
	draw.Draw(flat, flat.Bounds(), src, b.Min, draw.Over)

	pas := (w*3 + 3) &^ 3
	out := make([]byte, pas*h)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			s := (y*w + x) * 4
			d := y*pas + x*3
			out[d+0] = flat.Pix[s+2] // B
			out[d+1] = flat.Pix[s+1] // G
			out[d+2] = flat.Pix[s+0] // R
		}
	}
	return out, w, h
}

// echelleImpression rend le facteur qui pose l'image sur la page.
//
// L'image est imprimée à sa TAILLE RÉELLE (rendue à ImageDPI, posée à la
// résolution du pilote), et n'est réduite que si elle ne tient pas. Jusqu'au
// 8 décembre 2026 elle était toujours ÉTIRÉE pour remplir la page : un code
// de 45 mm sortait sur 210 mm en A4. Pour une étiquette produit, rendue à la
// largeur du rouleau, les deux règles donnent la même chose.
func echelleImpression(pageW, pageH, largeur, hauteur, dpiPilote int) float64 {
	tenir := float64(pageW) / float64(largeur)
	if s := float64(pageH) / float64(hauteur); s < tenir {
		tenir = s
	}
	if dpiPilote <= 0 {
		return tenir
	}
	reelle := float64(dpiPilote) / ImageDPI
	if reelle < tenir {
		return reelle
	}
	return tenir
}
