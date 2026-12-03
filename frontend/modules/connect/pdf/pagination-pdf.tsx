// frontend/modules/connect/pdf/pagination-pdf.tsx
//
// Pagination commune aux factures, devis et bons de commande.
//
// - En haut des pages 2 et suivantes : « Facture n° … (suite) ».
// - En bas de chaque page, SEULEMENT si le document en a plusieurs :
//   « Facture n° … — page 2 / 3 ».
//
// Les deux textes sont `fixed` et en position absolue : ils se posent dans les
// marges de la page, qui doivent donc leur laisser la place
// (`MARGES_PAGE_PAGINEE`).

import { StyleSheet, Text } from '@react-pdf/renderer'

/** Marges verticales d'une page qui porte la pagination. */
export const MARGES_PAGE_PAGINEE = {
	paddingTop: 30,
	paddingBottom: 34,
} as const

const styles = StyleSheet.create({
	suite: {
		position: 'absolute',
		top: 12,
		left: 36,
		right: 36,
		fontSize: 8,
		color: '#888',
		textAlign: 'right',
	},
	// Calé par le HAUT (A4 = 841,89 pt) : le texte est mesuré vide au premier
	// passage de mise en page, et calé par le bas il se dessinait sous le bord.
	numero: {
		position: 'absolute',
		top: 841.89 - 24,
		left: 36,
		right: 36,
		fontSize: 8,
		color: '#888',
		textAlign: 'right',
	},
})

export function PaginationPdf({ libelle }: { libelle: string }) {
	return (
		<>
			<Text
				fixed
				style={styles.suite}
				render={({ pageNumber }) =>
					pageNumber > 1 ? `${libelle} (suite)` : ''
				}
			/>
			<Text
				fixed
				style={styles.numero}
				render={({ pageNumber, totalPages }) =>
					totalPages > 1
						? `${libelle} — page ${pageNumber} / ${totalPages}`
						: ''
				}
			/>
		</>
	)
}
