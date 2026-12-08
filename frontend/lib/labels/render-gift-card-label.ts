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
// imprimée : valeur, date et magasin n'y figurent pas. Le solde et l'échéance
// se lisent en caisse, au scan.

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

/** Largeur maximale du code-barres. Une carte physique fait 85,6 mm : le code
 *  ne prend pas toute la largeur du papier (A4 sur « Adobe PDF », 62 mm sur un
 *  rouleau large). 45 mm laissent ~0,22 mm par module à 16 caractères,
 *  au-dessus de ce qu'une scanette lit sans peine. */
export const LARGEUR_CODE_MAX_MM = 45

/** La géométrie, en millimètres. Le code est CENTRÉ sur le papier. */
export function geometrieCarte(largeur: number) {
	const marge = 2
	const codeBarres = 10
	const texteCode = 3.4
	const yTexte = marge + codeBarres + 1
	const largeurBarres = Math.min(largeur - 2 * marge, LARGEUR_CODE_MAX_MM)
	return {
		marge,
		largeurBarres,
		xBarres: (largeur - largeurBarres) / 2,
		codeBarres,
		yTexte,
		texteCode,
		longueur: yTexte + texteCode + marge,
	}
}

/**
 * Dessine l'étiquette et rend le PNG en data-URL, avec la longueur occupée.
 * `pxPerMm` est la seule différence entre l'aperçu et l'impression.
 */
export async function rendreEtiquetteCarte(
	carte: CarteAImprimer,
	largeurPapierMm: number,
	pxPerMm = PRINT_DPI / 25.4,
): Promise<{ image: string; longueurMm: number }> {
	// L'étiquette a la taille du CODE, pas celle du papier : le serveur
	// l'imprime à sa taille réelle, centrée (backend/pos/gdi_image.go). Sur
	// une A4 (« Adobe PDF ») comme sur un rouleau large, le code fait 45 mm.
	const largeurMm = Math.min(largeurPapierMm, LARGEUR_CODE_MAX_MM + 4)
	const g = geometrieCarte(largeurMm)
	const mm = (v: number) => v * pxPerMm

	const canvas = document.createElement('canvas')
	canvas.width = Math.round(mm(largeurMm))
	canvas.height = Math.round(mm(g.longueur))
	const ctx = canvas.getContext('2d')
	if (!ctx) throw new Error('Canvas indisponible')

	ctx.fillStyle = '#ffffff'
	ctx.fillRect(0, 0, canvas.width, canvas.height)
	ctx.fillStyle = '#000000'

	// Code-barres sur toute la largeur utile : on mesure le nombre de
	// modules, puis on re-rend à la largeur de module qui remplit la place.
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
		width: mm(g.largeurBarres) / Math.max(1, sonde.width),
		height: Math.round(mm(g.codeBarres)),
		margin: 0,
		displayValue: false,
	})
	ctx.drawImage(
		barres,
		mm(g.xBarres),
		mm(g.marge),
		mm(g.largeurBarres),
		mm(g.codeBarres),
	)

	// Code lisible
	ctx.textAlign = 'center'
	ctx.textBaseline = 'top'
	ctx.font = `bold ${mm(g.texteCode)}px "Courier New", monospace`
	ctx.fillText(
		carte.codeAffiche,
		mm(largeurMm / 2),
		mm(g.yTexte),
		mm(g.largeurBarres),
	)

	return { image: canvas.toDataURL('image/png'), longueurMm: g.longueur }
}
