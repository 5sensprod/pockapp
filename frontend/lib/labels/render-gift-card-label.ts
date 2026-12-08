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
// Ce qui est imprimé : le nom du magasin, la VALEUR de la carte (son montant
// initial — le solde change, l'étiquette reste), la date de fin, un QR code
// et un code-barres Code 128 portant `AXE` + le code, et le code lisible.
// Le code entier est imprimé : c'est la carte, elle est au porteur.

import JsBarcode from 'jsbarcode'
import QRCode from 'qrcode'

import { PRINT_DPI } from './render-product-label'

export type CarteAImprimer = {
	/** Forme imprimée, AXE-XXXX-XXXX-XXXX-C. */
	codeAffiche: string
	/** Contenu du QR code et du code-barres, AXE + 13 caractères. */
	contenu: string
	valeur: number
	/** « AAAA-MM-JJ ». */
	expiresOn: string
	magasin?: string
}

const euros = new Intl.NumberFormat('fr-FR', {
	style: 'currency',
	currency: 'EUR',
})

function dateFr(jour: string) {
	const [a, m, j] = jour.split('-')
	return a && m && j ? `${j}/${m}/${a}` : jour
}

/** La géométrie, en millimètres, pour un rouleau de `largeur` mm. */
export function geometrieCarte(largeur: number) {
	const marge = 2
	const titre = 3.6
	const qr = Math.min(24, Math.max(14, largeur * 0.4))
	const haut = marge + titre + 1.5
	const codeBarres = 9
	const texteCode = 3
	const yBarres = haut + qr + 2
	const yTexte = yBarres + codeBarres + 0.8
	return {
		marge,
		titre,
		qr,
		haut,
		yBarres,
		codeBarres,
		yTexte,
		texteCode,
		longueur: yTexte + texteCode + marge,
	}
}

/**
 * Dessine la carte et rend le PNG en data-URL, avec la longueur occupée.
 * `pxPerMm` est la seule différence entre l'aperçu et l'impression.
 */
export async function rendreEtiquetteCarte(
	carte: CarteAImprimer,
	largeurMm: number,
	pxPerMm = PRINT_DPI / 25.4,
): Promise<{ image: string; longueurMm: number }> {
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
	ctx.textBaseline = 'top'

	// Titre
	ctx.textAlign = 'center'
	ctx.font = `bold ${mm(g.titre)}px Arial, sans-serif`
	const titre = carte.magasin
		? `CARTE CADEAU · ${carte.magasin.toUpperCase()}`
		: 'CARTE CADEAU'
	ctx.fillText(
		titre,
		mm(largeurMm / 2),
		mm(g.marge),
		mm(largeurMm - 2 * g.marge),
	)

	// QR code, à gauche
	const qrCanvas = document.createElement('canvas')
	await QRCode.toCanvas(qrCanvas, carte.contenu, {
		margin: 0,
		width: Math.round(mm(g.qr)),
		errorCorrectionLevel: 'M',
	})
	ctx.drawImage(qrCanvas, mm(g.marge), mm(g.haut), mm(g.qr), mm(g.qr))

	// Valeur et date de fin, à droite du QR
	const xDroite = g.marge + g.qr + 2
	const largeurDroite = largeurMm - xDroite - g.marge
	const centreDroite = xDroite + largeurDroite / 2
	ctx.textAlign = 'center'
	ctx.font = `bold ${mm(Math.min(8, largeurDroite / 4))}px Arial, sans-serif`
	ctx.fillText(
		euros.format(carte.valeur),
		mm(centreDroite),
		mm(g.haut + g.qr * 0.2),
		mm(largeurDroite),
	)
	ctx.font = `${mm(2.6)}px Arial, sans-serif`
	ctx.fillText(
		'Valable jusqu’au',
		mm(centreDroite),
		mm(g.haut + g.qr * 0.62),
		mm(largeurDroite),
	)
	ctx.font = `bold ${mm(3)}px Arial, sans-serif`
	ctx.fillText(
		dateFr(carte.expiresOn),
		mm(centreDroite),
		mm(g.haut + g.qr * 0.62 + 3.2),
		mm(largeurDroite),
	)

	// Code-barres sur toute la largeur utile
	const largeurBarres = largeurMm - 2 * g.marge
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
		width: mm(largeurBarres) / Math.max(1, sonde.width),
		height: Math.round(mm(g.codeBarres)),
		margin: 0,
		displayValue: false,
	})
	ctx.drawImage(
		barres,
		mm(g.marge),
		mm(g.yBarres),
		mm(largeurBarres),
		mm(g.codeBarres),
	)

	// Code lisible
	ctx.font = `bold ${mm(g.texteCode)}px "Courier New", monospace`
	ctx.fillText(
		carte.codeAffiche,
		mm(largeurMm / 2),
		mm(g.yTexte),
		mm(largeurBarres),
	)

	return { image: canvas.toDataURL('image/png'), longueurMm: g.longueur }
}
