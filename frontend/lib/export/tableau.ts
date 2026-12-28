// frontend/lib/export/tableau.ts
// ═══════════════════════════════════════════════════════════════════════════
// CE QU'ON EXPORTE : DES TABLEAUX, INDÉPENDANTS DU FORMAT
// ═══════════════════════════════════════════════════════════════════════════
// Un écran décrit ses colonnes UNE fois ; `csv.ts` et `ListePdf.tsx` les
// écrivent chacun à leur façon. Ce module ne calcule RIEN : un total posé en
// `pied` vient du serveur, jamais d'une addition faite ici.

export type FormatCellule =
	| 'texte'
	| 'nombre'
	| 'euros'
	| 'pourcent'
	| 'date'
	| 'dateheure'

export type Valeur = string | number | null | undefined

/** Une valeur seule prend le format de sa colonne ; l'objet impose le sien. */
export type Cellule = Valeur | { valeur: Valeur; format: FormatCellule }

export interface ColonneTableau {
	titre: string
	format: FormatCellule
	/** Largeur relative dans le PDF. Absente : la colonne n'est que dans le CSV —
	 *  une page A4 ne porte pas vingt colonnes lisibles. */
	pdf?: number
}

export interface Tableau {
	nom: string
	colonnes: ColonneTableau[]
	lignes: Cellule[][]
	/** Ligne de total, aux mêmes rangs que les colonnes. */
	pied?: Cellule[]
}

export interface Colonne<T> {
	titre: string
	valeur: (ligne: T) => Cellule
	format?: FormatCellule
	pdf?: number
}

/** Un tableau à partir d'une liste d'objets et de la description des colonnes. */
export function tableauDepuis<T>(
	nom: string,
	colonnes: Colonne<T>[],
	elements: readonly T[],
	pied?: Cellule[],
): Tableau {
	return {
		nom,
		colonnes: colonnes.map(({ titre, format = 'texte', pdf }) => ({
			titre,
			format,
			pdf,
		})),
		lignes: elements.map((e) => colonnes.map((c) => c.valeur(e))),
		pied,
	}
}

/** La valeur d'une cellule et le format qui s'y applique. */
export function lireCellule(cellule: Cellule, formatColonne: FormatCellule) {
	return typeof cellule === 'object' && cellule !== null
		? cellule
		: { valeur: cellule, format: formatColonne }
}

const deux = (n: number) => String(n).padStart(2, '0')

/**
 * « 28/12/2026 », avec l'heure si demandée ; `null` si la date est illisible.
 * « AAAA-MM-JJ » est un jour : aucun fuseau ne s'y applique. Un horodatage
 * PocketBase est en UTC : il est rendu en heure LOCALE, comme à l'écran.
 */
export function dateFr(texte: string, avecHeure = false): string | null {
	const jour = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texte)
	if (jour) return `${jour[3]}/${jour[2]}/${jour[1]}`
	const d = new Date(texte.replace(' ', 'T'))
	if (Number.isNaN(d.getTime())) return null
	const date = `${deux(d.getDate())}/${deux(d.getMonth() + 1)}/${d.getFullYear()}`
	return avecHeure
		? `${date} ${deux(d.getHours())}:${deux(d.getMinutes())}`
		: date
}
