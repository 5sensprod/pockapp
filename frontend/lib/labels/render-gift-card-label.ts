// frontend/lib/labels/render-gift-card-label.ts
//
// L'ÉTIQUETTE D'UNE CARTE CADEAU, dessinée dans un canvas
// (09-cartes-cadeaux.md, §7).
//
// Même chaîne que l'étiquette produit (`render-product-label.ts`) : le
// navigateur dessine un PNG, le processus Go l'envoie à l'étiqueteuse
// (`POST /api/labels/print`). L'aperçu et l'impression appellent le MÊME
// dessin, à l'échelle près.
//
// Ce qui est imprimé : LE CODE, et rien d'autre (décision du propriétaire,
// 8 décembre 2026) — un code-barres Code 128 portant `AXE` + le code, et le
// code lisible dessous. L'étiquette se colle sur une carte physique déjà
// imprimée : valeur, date et magasin n'y figurent pas.
//
// LE SENS : le code court dans la LONGUEUR du rouleau, ses barres en travers
// de la largeur (décision du propriétaire, même jour). C'est une étiqueteuse :
// un code de 45 mm ne tient pas en travers d'un rouleau de 29 mm, il tient
// dans sa longueur. Repère du canvas : X = largeur du rouleau, Y = sens du
// déroulement — celui de l'étiquette produit. Le contenu y est dessiné d'un
// quart de tour anti-horaire, et se lit du bas vers le haut.

import JsBarcode from 'jsbarcode'

import { PRINT_DPI } from './render-product-label'

export type CarteAImprimer = {
	/** Forme imprimée, AXE-XXXX-XXXX-XXXX-C. */
	codeAffiche: string
	/** Contenu du code-barres, AXE + 13 caractères. */
	contenu: string
	// Gardés pour les appelants ; l'étiquette ne les imprime plus.
	valeur?: number
	expiresOn?: string
	magasin?: string
}

/** Longueur du code-barres, dans le sens du rouleau. 45 mm laissent ~0,22 mm
 *  par module à 16 caractères, au-dessus de ce qu'une scanette lit sans
 *  peine, et tiennent sur une carte de 85,6 mm. */
export const LONGUEUR_CODE_MM = 45
/** Hauteur maximale des barres, en travers du rouleau. */
const HAUTEUR_BARRES_MAX_MM = 12

/**
 * La géométrie, en millimètres, pour un rouleau de `largeurRouleau` mm.
 * `largeur` et `longueur` sont celles de l'ÉTIQUETTE (repère du rouleau) ;
 * le reste est dans le repère du contenu, tourné d'un quart de tour.
 */
export function geometrieCarte(largeurRouleau: number) {
	const marge = 2
	const texteCode = 3.4
	const ecart = 1
	const barres = Math.max(
		5,
		Math.min(
			HAUTEUR_BARRES_MAX_MM,
			largeurRouleau - 2 * marge - ecart - texteCode,
		),
	)
	const travers = marge + barres + ecart + texteCode + marge
	return {
		marge,
		barres,
		ecart,
		texteCode,
		// L'étiquette elle-même : le serveur l'imprime à sa taille réelle,
		// centrée sur la largeur du rouleau (backend/pos/gdi_image.go).
		largeur: Math.min(largeurRouleau, travers),
		longueur: LONGUEUR_CODE_MM + 2 * marge,
	}
}

/**
 * Dessine l'étiquette et rend le PNG en data-URL, avec la longueur occupée.
 * `pxPerMm` est la seule différence entre l'aperçu et l'impression.
 */
export async function rendreEtiquetteCarte(
	carte: CarteAImprimer,
	largeurRouleauMm: number,
	pxPerMm = PRINT_DPI / 25.4,
): Promise<{ image: string; longueurMm: number }> {
	const g = geometrieCarte(largeurRouleauMm)
	const mm = (v: number) => v * pxPerMm

	const canvas = document.createElement('canvas')
	canvas.width = Math.round(mm(g.largeur))
	canvas.height = Math.round(mm(g.longueur))
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas indisponible')

	ctx.fillStyle = '#ffffff'
	ctx.fillRect(0, 0, canvas.width, canvas.height)
	ctx.fillStyle = '#000000'

	// Quart de tour anti-horaire : dans le nouveau repère, l'axe X suit la
	// longueur du rouleau (du bas vers le haut) et l'axe Y sa largeur.
	ctx.translate(0, canvas.height)
	ctx.rotate(-Math.PI / 2)
	const centreTravers = g.largeur / 2
	const hauteurContenu = g.barres + g.ecart + g.texteCode
	const yBarres = centreTravers - hauteurContenu / 2

	// Code-barres sur LONGUEUR_CODE_MM : on mesure le nombre de modules, puis
	// on re-rend à la largeur de module qui remplit la place.
	const sonde = document.createElement('canvas')
	JsBarcode(sonde, carte.contenu, {
		format: 'CODE128',
		width: 1,
		height: 10,
		margin: 0,
		displayValue: false,
	})
	const barres = document.createElement('canvas')
	JsBarcode(barres, carte.contenu, {
		format: 'CODE128',
		width: mm(LONGUEUR_CODE_MM) / Math.max(1, sonde.width),
		height: Math.round(mm(g.barres)),
		margin: 0,
		displayValue: false,
	})
	ctx.drawImage(
		barres,
		mm(g.marge),
		mm(yBarres),
		mm(LONGUEUR_CODE_MM),
		mm(g.barres),
	)

	// Code lisible, sous les barres
	ctx.textAlign = 'center'
	ctx.textBaseline = 'top'
	ctx.font = `bold ${mm(g.texteCode)}px "Courier New", monospace`
	ctx.fillText(
		carte.codeAffiche,
		mm(g.longueur / 2),
		mm(yBarres + g.barres + g.ecart),
		mm(LONGUEUR_CODE_MM),
	)

	return { image: canvas.toDataURL('image/png'), longueurMm: g.longueur }
}
