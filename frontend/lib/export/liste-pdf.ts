// frontend/lib/export/liste-pdf.ts
// ═══════════════════════════════════════════════════════════════════════════
// LE PDF D'UNE LISTE — le même pour les produits, les clients, les factures…
// ═══════════════════════════════════════════════════════════════════════════
// A4 paysage, dans le dessin du rapport de stock. Seules les colonnes qui
// portent une largeur `pdf` y sont ; le CSV les a toutes.
//
// Dessiné avec `jspdf`, et non `@react-pdf/renderer` comme les autres documents :
// mesuré le 28 décembre 2026, ce dernier met 13 s pour 3000 lignes, écran figé.
// Il reste l'outil des PDF composés (rapport de stock, visites du site).
//
// Une ligne de texte par cellule, coupée à la largeur : la hauteur est fixe.
// Seuls les titres de colonnes passent à la ligne, sur deux au plus.

import { jsPDF } from 'jspdf'

import {
	type Cellule,
	type FormatCellule,
	type Tableau,
	dateFr,
	lireCellule,
} from './tableau'

const MARGE = 28
const LARGEUR_PAGE = 841.89
const HAUTEUR_PAGE = 595.28
const LARGEUR_UTILE = LARGEUR_PAGE - 2 * MARGE
const BAS = HAUTEUR_PAGE - 32
const HAUTEUR_LIGNE = 14
const CORPS = 8
/** Blanc de part et d'autre du texte d'une cellule. */
const BLANC = 4

/**
 * Helvetica ne dessine que le latin de Windows-1252 : une espace fine y devient
 * une barre oblique, un emoji un signe quelconque. On normalise les espaces et
 * on retire ce que la police n'a pas.
 */
export function pourHelvetica(texte: string): string {
	return texte
		.normalize('NFC')
		.replace(/[^\x20-\x7E\u00A1-\u00FFŒœŠšŽžŸƒ–—‘’‚“”„†‡•…‰‹›€™]/g, (c) =>
			/\s/.test(c) ? ' ' : '',
		)
		.replace(/\s+/g, ' ')
		.trim()
}

function enNombre(valeur: number, decimales?: number): string {
	const brut =
		decimales === undefined
			? String(Math.round(Math.abs(valeur) * 100) / 100)
			: Math.abs(valeur).toFixed(decimales)
	const [entier, reste] = brut.split('.')
	const groupe = entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
	return `${valeur < 0 ? '-' : ''}${groupe}${reste ? `,${reste}` : ''}`
}

export function texteCellule(
	cellule: Cellule,
	formatColonne: FormatCellule,
): string {
	const { valeur, format } = lireCellule(cellule, formatColonne)
	if (valeur === null || valeur === undefined || valeur === '') return ''
	if (typeof valeur === 'number') {
		if (!Number.isFinite(valeur)) return ''
		if (format === 'euros') return `${enNombre(valeur, 2)} €`
		if (format === 'pourcent') return `${enNombre(valeur)} %`
		return enNombre(valeur)
	}
	if (format === 'date' || format === 'dateheure')
		return dateFr(valeur, format === 'dateheure') ?? pourHelvetica(valeur)
	return pourHelvetica(valeur)
}

const aDroite = (format: FormatCellule) =>
	format === 'euros' || format === 'nombre' || format === 'pourcent'

export interface ContenuListe {
	titre: string
	/** Entreprise, période, filtres : ce qui dit ce que la liste couvre. */
	sousTitres: string[]
	tableaux: Tableau[]
	genereLe?: Date
}

export function construireListePdf({
	titre,
	sousTitres,
	tableaux,
	genereLe = new Date(),
}: ContenuListe): jsPDF {
	const doc = new jsPDF({
		orientation: 'landscape',
		unit: 'pt',
		format: 'a4',
		compress: true,
	})
	const titrePropre = pourHelvetica(titre)
	doc.setProperties({ title: titrePropre })

	// ── En-tête du document ───────────────────────────────────────────────
	doc.setFont('helvetica', 'bold').setFontSize(15).setTextColor('#111111')
	doc.text(titrePropre, MARGE, MARGE + 12)
	doc.setFont('helvetica', 'normal').setFontSize(CORPS).setTextColor('#555555')
	const infos = [
		...sousTitres,
		`Édité le ${genereLe.toLocaleDateString('fr-FR')}`,
	]
		.map(pourHelvetica)
		.filter(Boolean)
		.join('  -  ')
	const lignesInfos: string[] = doc.splitTextToSize(infos, LARGEUR_UTILE)
	doc.text(lignesInfos, MARGE, MARGE + 26)
	let y = MARGE + 32 + (lignesInfos.length - 1) * 10
	doc.setDrawColor('#111111').setLineWidth(1.5)
	doc.line(MARGE, y, MARGE + LARGEUR_UTILE, y)
	y += 10

	for (const tableau of tableaux) {
		if (tableau.lignes.length > 0) y = dessinerTableau(doc, tableau, y)
	}

	// ── Pied, une fois le nombre de pages connu ───────────────────────────
	const total = doc.getNumberOfPages()
	doc.setFont('helvetica', 'normal').setFontSize(7).setTextColor('#777777')
	for (let page = 1; page <= total; page++) {
		doc.setPage(page)
		doc.text(
			`${titrePropre} - page ${page} sur ${total}`,
			LARGEUR_PAGE / 2,
			HAUTEUR_PAGE - 14,
			{ align: 'center' },
		)
	}
	return doc
}

function dessinerTableau(doc: jsPDF, tableau: Tableau, depart: number): number {
	const toutes = tableau.colonnes.map((colonne, rang) => ({ colonne, rang }))
	const choisies = toutes.filter(({ colonne }) => colonne.pdf)
	const visibles = choisies.length ? choisies : toutes
	const somme = visibles.reduce((s, { colonne }) => s + (colonne.pdf ?? 1), 0)
	let x = MARGE
	const colonnes = visibles.map(({ colonne, rang }) => {
		const largeur = ((colonne.pdf ?? 1) / somme) * LARGEUR_UTILE
		const place = { ...colonne, rang, x, largeur }
		x += largeur
		return place
	})

	const rangee = (cellules: Cellule[], y: number) => {
		for (const c of colonnes) {
			const texte = couper(
				doc,
				texteCellule(cellules[c.rang], c.format),
				c.largeur - 2 * BLANC,
			)
			if (!texte) continue
			if (aDroite(c.format))
				doc.text(texte, c.x + c.largeur - BLANC, y + 10, { align: 'right' })
			else doc.text(texte, c.x + BLANC, y + 10)
		}
	}

	/** Le nom du tableau et ses titres de colonnes ; rend l'ordonnée suivante. */
	const entete = (y: number, suite: boolean) => {
		doc.setFont('helvetica', 'bold').setFontSize(10).setTextColor('#111111')
		doc.text(
			`${pourHelvetica(tableau.nom)}${suite ? ' (suite)' : ` (${tableau.lignes.length})`}`,
			MARGE,
			y + 9,
		)
		const haut = y + 15
		doc.setFontSize(CORPS)
		const titres = colonnes.map((c) => {
			const largeur = c.largeur - 2 * BLANC
			const lignes: string[] = doc.splitTextToSize(
				pourHelvetica(c.titre),
				largeur,
			)
			if (lignes.length <= 2) return lignes
			return [lignes[0], couper(doc, lignes.slice(1).join(' '), largeur)]
		})
		const hauteur = titres.some((t) => t.length > 1)
			? HAUTEUR_LIGNE + 9
			: HAUTEUR_LIGNE
		doc.setFillColor('#f0f0f0')
		doc.rect(MARGE, haut, LARGEUR_UTILE, hauteur, 'F')
		colonnes.forEach((c, i) => {
			titres[i].forEach((ligne, rang) => {
				const base = haut + 10 + rang * 9
				if (aDroite(c.format))
					doc.text(ligne, c.x + c.largeur - BLANC, base, { align: 'right' })
				else doc.text(ligne, c.x + BLANC, base)
			})
		})
		doc.setFont('helvetica', 'normal')
		return haut + hauteur
	}

	// Un titre et trois lignes au moins, sinon le tableau commence page suivante.
	let y = depart
	if (y + 29 + 3 * HAUTEUR_LIGNE > BAS) {
		doc.addPage()
		y = MARGE
	}
	y = entete(y, false)

	const sautSiPlein = () => {
		if (y + HAUTEUR_LIGNE <= BAS) return
		doc.addPage()
		y = entete(MARGE, true)
	}
	for (const ligne of tableau.lignes) {
		sautSiPlein()
		rangee(ligne, y)
		y += HAUTEUR_LIGNE
		doc.setDrawColor('#e5e5e5').setLineWidth(0.5)
		doc.line(MARGE, y, MARGE + LARGEUR_UTILE, y)
	}
	if (tableau.pied) {
		sautSiPlein()
		doc.setDrawColor('#777777').setLineWidth(1)
		doc.line(MARGE, y, MARGE + LARGEUR_UTILE, y)
		doc.setFont('helvetica', 'bold')
		rangee(tableau.pied, y)
		doc.setFont('helvetica', 'normal')
		y += HAUTEUR_LIGNE
	}
	return y + 16
}

/** Coupe à la largeur réelle du texte, dans la police en cours. */
function couper(doc: jsPDF, texte: string, largeur: number): string {
	if (doc.getTextWidth(texte) <= largeur) return texte
	let debut = 0
	let fin = texte.length
	while (debut < fin) {
		const milieu = Math.ceil((debut + fin) / 2)
		if (doc.getTextWidth(`${texte.slice(0, milieu)}...`) <= largeur)
			debut = milieu
		else fin = milieu - 1
	}
	return `${texte.slice(0, debut).trimEnd()}...`
}
