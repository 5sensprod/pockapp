// frontend/modules/stats/reports/lib/use-export-rapport.tsx
// ═══════════════════════════════════════════════════════════════════════════
// L'EXPORT DU RAPPORT DE STOCK — PDF OU CSV
// ═══════════════════════════════════════════════════════════════════════════
// Remplace `hooks/useAdvancedPDFExport.js` d'AppPos, qui postait les options à
// `/api/products/stock/statistics/export-pdf` et téléchargeait le blob rendu
// par le serveur. Le document est maintenant fabriqué sur le poste : le PDF par
// `@react-pdf/renderer` — l'outil du rapport Z et des factures —, le CSV
// par `lib/export/csv.ts` (28 décembre 2026).
//
// Ce que le hook fait, et rien de plus : demander au Go les nombres, les passer
// au document choisi, poser le fichier. Il n'additionne rien, et les deux
// formats partent des MÊMES réponses.
// ═══════════════════════════════════════════════════════════════════════════

import { construireCsv } from '@/lib/export/csv'
import { blobCsv, nomDuFichier, telecharger } from '@/lib/export/telecharger'
import { formatLocalDateInputValue } from '@/lib/hooks/usePeriodFilter'
import { pdf } from '@react-pdf/renderer'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { StockReportPDF } from '../pdf/StockReportPDF'
import type { InfosEntreprise } from '../pdf/StockReportPDF'
import { tableauxRapportStock } from './tableaux-stock'
import { useDetailStock } from './use-detail-stock'
import type { StatistiquesStock } from './use-statistiques-stock'

export interface OptionsExport {
	format?: 'csv' | 'pdf'
	reportType?: 'summary' | 'detailed'
	includeCompanyInfo?: boolean
	includeCharts?: boolean
	sortBy?: string
	sortOrder?: string
	groupByCategory?: boolean
	selectedCategories?: string[]
	includeUncategorized?: boolean
	isSimplified?: boolean
	companyInfo?: InfosEntreprise
}

export function useExportRapport(
	stats: StatistiquesStock | undefined,
	companyId?: string,
) {
	const [isExporting, setIsExporting] = useState(false)
	const chargerDetail = useDetailStock()

	const exporterRapport = useCallback(
		async (options: OptionsExport = {}) => {
			if (!stats) {
				toast.error('Les statistiques ne sont pas chargées, rien à exporter')
				return
			}

			const libelle = options.format === 'csv' ? 'CSV' : 'PDF'
			const base = `rapport-stock-${options.reportType === 'detailed' ? 'detaille' : 'synthese'}`
			setIsExporting(true)
			try {
				// Le détail n'est demandé QUE pour un rapport détaillé : c'est la
				// requête qui lit les 2999 fiches, et un rapport de synthèse n'en
				// imprime aucune.
				const detail =
					options.reportType === 'detailed'
						? await chargerDetail({
								groupByCategory: options.groupByCategory,
								selectedCategories: options.selectedCategories,
								includeUncategorized: options.includeUncategorized,
								isSimplified: options.isSimplified,
								sortBy: options.sortBy,
								sortOrder: options.sortOrder,
								companyId,
							})
						: null

				if (options.format === 'csv') {
					const tableaux = tableauxRapportStock(
						stats,
						detail,
						options.includeCompanyInfo ? options.companyInfo : undefined,
						formatLocalDateInputValue(new Date()),
					)
					telecharger(
						blobCsv(construireCsv(tableaux)),
						`${nomDuFichier(base)}.csv`,
					)
				} else {
					const blob = await pdf(
						<StockReportPDF
							stats={stats}
							detail={detail}
							entreprise={options.companyInfo}
							includeCompanyInfo={options.includeCompanyInfo}
							includeCharts={options.includeCharts}
						/>,
					).toBlob()
					telecharger(blob, `${nomDuFichier(base)}.pdf`)
				}
				toast.success(`Rapport de stock enregistré (${libelle})`)
			} catch (erreur) {
				console.error('Export du rapport de stock :', erreur)
				toast.error(`Le ${libelle} n'a pas pu être produit`)
				throw erreur
			} finally {
				setIsExporting(false)
			}
		},
		[stats, chargerDetail, companyId],
	)

	return { isExporting, exporterRapport }
}
