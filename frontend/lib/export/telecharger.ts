// frontend/lib/export/telecharger.ts
//
// Le nom et le dépôt d'un export sur le poste. Rien ne part sur le réseau.

import { formatLocalDateInputValue } from '@/lib/hooks/usePeriodFilter'

import { dateFr } from './tableau'

export interface PeriodeExport {
	du?: string
	au?: string
}

/**
 * « factures-2026-12-01-au-2026-12-28 » pour une période, sinon le jour de
 * l'export : un fichier retrouvé six mois plus tard doit dire ce qu'il couvre.
 */
export function nomDuFichier(
	base: string,
	{ du, au }: PeriodeExport = {},
	jour = new Date(),
): string {
	if (du && au) return `${base}-${du}-au-${au}`
	if (du) return `${base}-depuis-${du}`
	if (au) return `${base}-jusqu-au-${au}`
	return `${base}-${formatLocalDateInputValue(jour)}`
}

/** « Du 01/12/2026 au 28/12/2026 », ou rien si aucune borne n'est posée. */
export function libellePeriode({ du, au }: PeriodeExport = {}): string {
	if (du && au) return `Du ${dateFr(du)} au ${dateFr(au)}`
	if (du) return `Depuis le ${dateFr(du)}`
	if (au) return `Jusqu'au ${dateFr(au)}`
	return ''
}

export function telecharger(blob: Blob, nom: string) {
	const url = URL.createObjectURL(blob)
	const lien = document.createElement('a')
	lien.href = url
	lien.download = nom
	document.body.appendChild(lien)
	lien.click()
	document.body.removeChild(lien)
	URL.revokeObjectURL(url)
}

export const blobCsv = (csv: string) =>
	new Blob([csv], { type: 'text/csv;charset=utf-8' })
