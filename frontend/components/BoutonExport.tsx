// frontend/components/BoutonExport.tsx
//
// LE bouton « Exporter » de toutes les listes : un seul bouton, deux formats.
//
// `construire` n'est appelé qu'au choix du format : c'est là que l'écran relit
// TOUTES les lignes de son filtre. Une liste paginée ne tient que sa page
// courante, et exporter 30 lignes sur 400 sans le dire serait pire que ne rien
// exporter.

import { Button, type ButtonProps } from '@/components/ui/button'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import { construireCsv } from '@/lib/export/csv'
import type { Tableau } from '@/lib/export/tableau'
import {
	type PeriodeExport,
	blobCsv,
	libellePeriode,
	nomDuFichier,
	telecharger,
} from '@/lib/export/telecharger'
import type { DocumentProps } from '@react-pdf/renderer'
import {
	ChevronDown,
	Download,
	FileSpreadsheet,
	FileText,
	Loader2,
} from 'lucide-react'
import { type ReactElement, useState } from 'react'
import { toast } from 'sonner'

export interface ContenuExport {
	/** Le début du nom de fichier, sans accent ni espace. */
	fichier: string
	titre: string
	periode?: PeriodeExport
	/** Les filtres en cours, écrits dans l'en-tête du PDF. */
	filtres?: (string | false | null | undefined)[]
	tableaux: Tableau[]
	/** Un PDF propre à l'écran (graphiques…). Par défaut : le PDF de liste. */
	documentPdf?: (entreprise?: string) => Promise<ReactElement<DocumentProps>>
}

export function BoutonExport({
	construire,
	disabled,
	size,
	className,
}: {
	construire: () => ContenuExport | Promise<ContenuExport>
	disabled?: boolean
	size?: ButtonProps['size']
	className?: string
}) {
	const [enCours, setEnCours] = useState(false)
	const { activeCompanyId, companies } = useActiveCompany()

	const exporter = async (format: 'csv' | 'pdf') => {
		setEnCours(true)
		try {
			const contenu = await construire()
			if (contenu.tableaux.every((t) => t.lignes.length === 0)) {
				toast.error('Rien à exporter pour ces filtres')
				return
			}
			const nom = `${nomDuFichier(contenu.fichier, contenu.periode)}.${format}`
			telecharger(
				format === 'csv'
					? blobCsv(construireCsv(contenu.tableaux))
					: await fabriquerPdf(
							contenu,
							companies.find((c) => c.id === activeCompanyId)?.name,
						),
				nom,
			)
			toast.success(`${format.toUpperCase()} enregistré`)
		} catch (erreur) {
			console.error(`Export ${format} :`, erreur)
			toast.error(`Le ${format.toUpperCase()} n'a pas pu être produit`)
		} finally {
			setEnCours(false)
		}
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					type='button'
					variant='outline'
					size={size}
					className={className}
					disabled={disabled || enCours}
				>
					{enCours ? (
						<Loader2 className='h-4 w-4 mr-2 animate-spin' />
					) : (
						<Download className='h-4 w-4 mr-2' />
					)}
					Exporter
					<ChevronDown className='h-4 w-4 ml-1 opacity-60' />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align='end'>
				<DropdownMenuItem onSelect={() => void exporter('pdf')}>
					<FileText className='h-4 w-4 mr-2' />
					PDF, à imprimer
				</DropdownMenuItem>
				<DropdownMenuItem onSelect={() => void exporter('csv')}>
					<FileSpreadsheet className='h-4 w-4 mr-2' />
					CSV, pour un tableur
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	)
}

// Les deux bibliothèques PDF pèsent lourd : chargées au clic seulement.
async function fabriquerPdf(
	contenu: ContenuExport,
	entreprise?: string,
): Promise<Blob> {
	if (contenu.documentPdf) {
		const { pdf } = await import('@react-pdf/renderer')
		return await pdf(await contenu.documentPdf(entreprise)).toBlob()
	}
	const { construireListePdf } = await import('@/lib/export/liste-pdf')
	return construireListePdf({
		titre: contenu.titre,
		sousTitres: [
			entreprise ?? '',
			libellePeriode(contenu.periode),
			...(contenu.filtres ?? []).filter((f): f is string => !!f),
		],
		tableaux: contenu.tableaux,
	}).output('blob')
}
