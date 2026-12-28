// frontend/lib/export/csv.ts
//
// Le CSV tel qu'un Excel ou un LibreOffice FRANÇAIS l'ouvre d'un double-clic :
// point-virgule, virgule décimale, et une marque d'ordre des octets (BOM) sans
// laquelle « Désignation » devient « DÃ©signation ».

import type { Cellule, FormatCellule, Tableau } from './tableau'
import { dateFr, lireCellule } from './tableau'

/**
 * Un tableur évalue une cellule qui commence par = + - ou @. Une apostrophe la
 * garde en texte. Un numéro de téléphone (« +33 6… ») ou un nombre négatif ne
 * sont pas des formules : ils restent intacts.
 */
function sansFormule(texte: string): string {
	return /^[=@\t\r]|^[+-](?![\d\s.()]+$)/.test(texte) ? `'${texte}` : texte
}

function champ(cellule: Cellule, formatColonne: FormatCellule): string {
	const { valeur, format } = lireCellule(cellule, formatColonne)
	if (valeur === null || valeur === undefined) return ''
	if (typeof valeur === 'number') {
		if (!Number.isFinite(valeur)) return ''
		// Un montant stocké 19.990000000000002 s'écrit 19,99.
		const nombre =
			format === 'euros'
				? valeur.toFixed(2)
				: String(Math.round(valeur * 1e6) / 1e6)
		return nombre.replace('.', ',')
	}
	const texte =
		format === 'date' || format === 'dateheure'
			? (dateFr(valeur, format === 'dateheure') ?? valeur)
			: sansFormule(valeur)
	return /[;"\r\n]/.test(texte) ? `"${texte.replace(/"/g, '""')}"` : texte
}

/** Plusieurs tableaux se suivent, chacun sous son nom, séparés d'une ligne vide. */
export function construireCsv(tableaux: Tableau[]): string {
	const sections = tableaux.map((t) => {
		const ligne = (cellules: Cellule[]) =>
			t.colonnes.map((c, i) => champ(cellules[i], c.format)).join(';')
		return [
			...(tableaux.length > 1 ? [champ(t.nom, 'texte')] : []),
			t.colonnes.map((c) => champ(c.titre, 'texte')).join(';'),
			...t.lignes.map(ligne),
			...(t.pied ? [ligne(t.pied)] : []),
		].join('\r\n')
	})
	return `\uFEFF${sections.join('\r\n\r\n')}\r\n`
}
