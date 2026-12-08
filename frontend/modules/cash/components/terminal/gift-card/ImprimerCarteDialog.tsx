// frontend/modules/cash/components/terminal/gift-card/ImprimerCarteDialog.tsx
// Imprimer l'étiquette d'une carte cadeau sur l'étiqueteuse (§7).
//
// Même transport que l'étiquette produit (`PrintLabelDialog`) : la largeur du
// rouleau et la marge d'entraînement sont demandées au PILOTE, jamais
// devinées ; la longueur se calcule depuis le contenu.

import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import {
	DEFAULT_LABEL_LENGTH_MM,
	labelPageSizeQueryOptions,
	loadLabelPrinter,
	longueurDemandee,
	margeEntrainement,
	saveLabelPrinter,
	usePrintLabelMutation,
} from '@/lib/labels/label-printing'
import {
	type CarteAImprimer,
	rendreEtiquetteCarte,
} from '@/lib/labels/render-gift-card-label'
import { printersQueryOptions } from '@/lib/pos/printerQueries'
import { useCompany } from '@/lib/queries/companies'
import { usePocketBase } from '@/lib/use-pocketbase'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Printer } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'

const PX_APERCU = 12

export function ImprimerCarteDialog({
	carte,
	onClose,
}: {
	carte: Omit<CarteAImprimer, 'magasin'>
	onClose: () => void
}) {
	const pb = usePocketBase()
	const { activeCompanyId } = useActiveCompany()
	const { data: societe } = useCompany(activeCompanyId ?? undefined)
	const [imprimante, setImprimante] = useState(loadLabelPrinter)
	const imprimantes = useQuery(printersQueryOptions)
	const sonde = useQuery(
		labelPageSizeQueryOptions(pb, imprimante, DEFAULT_LABEL_LENGTH_MM),
	)

	useEffect(() => {
		if (imprimante || !imprimantes.data?.length) return
		const brother = imprimantes.data.find((n) => /brother|ql-/i.test(n))
		setImprimante(brother || imprimantes.data[0])
	}, [imprimantes.data, imprimante])

	const media = useMemo(() => {
		if (!sonde.data) return null
		const long = Math.max(sonde.data.widthMm, sonde.data.heightMm)
		return {
			largeur: Math.min(sonde.data.widthMm, sonde.data.heightMm),
			entrainement: margeEntrainement(long),
		}
	}, [sonde.data])

	const complete: CarteAImprimer = useMemo(
		() => ({
			...carte,
			magasin: societe?.trade_name || societe?.name || undefined,
		}),
		[carte, societe],
	)

	const [apercu, setApercu] = useState<string | null>(null)
	useEffect(() => {
		if (!media) return
		let annule = false
		rendreEtiquetteCarte(complete, media.largeur, PX_APERCU)
			.then((r) => !annule && setApercu(r.image))
			.catch(() => !annule && setApercu(null))
		return () => {
			annule = true
		}
	}, [complete, media])

	const imprimer = usePrintLabelMutation()
	const lancer = async () => {
		if (!media || !imprimante) return
		saveLabelPrinter(imprimante)
		const r = await rendreEtiquetteCarte(complete, media.largeur)
		await imprimer.mutateAsync({
			image: r.image,
			printerName: imprimante,
			copies: 1,
			lengthMm: longueurDemandee(r.longueurMm, media.entrainement),
		})
		onClose()
	}

	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogContent className='sm:max-w-md'>
				<DialogHeader>
					<DialogTitle>Imprimer la carte</DialogTitle>
					<DialogDescription>
						Le code de la carte — code-barres et code lisible — à coller sur la
						carte physique.
					</DialogDescription>
				</DialogHeader>

				<div className='space-y-3'>
					<div className='space-y-1'>
						<Label htmlFor='imprimante-carte' className='text-xs'>
							Étiqueteuse
						</Label>
						<Select value={imprimante} onValueChange={setImprimante}>
							<SelectTrigger id='imprimante-carte'>
								<SelectValue placeholder='Choisir une imprimante' />
							</SelectTrigger>
							<SelectContent>
								{(imprimantes.data ?? []).map((n) => (
									<SelectItem key={n} value={n}>
										{n}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>

					<div className='flex min-h-40 items-center justify-center rounded-md border bg-muted/40 p-3'>
						{sonde.isError ? (
							<p className='text-sm text-destructive'>
								Le pilote de cette imprimante ne répond pas.
							</p>
						) : apercu ? (
							<img
								src={apercu}
								alt='Aperçu de la carte'
								className='max-h-72 border bg-white shadow-sm'
							/>
						) : (
							<Loader2 className='h-5 w-5 animate-spin text-muted-foreground' />
						)}
					</div>
				</div>

				<DialogFooter>
					<Button variant='outline' onClick={onClose}>
						Fermer
					</Button>
					<Button
						onClick={() => void lancer()}
						disabled={!media || !imprimante || imprimer.isPending}
					>
						{imprimer.isPending ? (
							<Loader2 className='mr-2 h-4 w-4 animate-spin' />
						) : (
							<Printer className='mr-2 h-4 w-4' />
						)}
						Imprimer
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}
