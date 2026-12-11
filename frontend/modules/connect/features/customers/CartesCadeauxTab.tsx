// frontend/modules/connect/features/customers/CartesCadeauxTab.tsx
// L'onglet « Cartes cadeaux » de la fiche client (11 décembre 2026) : les
// cartes ASSOCIÉES à ce client, et leur fiche au clic. Lecture seule — les
// gestes passent par la fiche de la carte, comme depuis la page des cartes.

import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table'
import { useJourServeur } from '@/lib/pricing/use-jour-serveur'
import {
	type CarteCadeauRecord,
	afficherCode,
	dateCarte,
	statutEffectif,
	useCartesDuClient,
} from '@/lib/queries/gift-cards'
import { useAuth } from '@/modules/auth/AuthProvider'
import { FicheCarteDialog } from '@/modules/connect/pages/gift-cards/FicheCarteDialog'
import {
	BadgeStatut,
	formatEuros,
} from '@/modules/connect/pages/gift-cards/commun'
import { Gift, Loader2 } from 'lucide-react'
import { useState } from 'react'

export function CartesCadeauxTab({ customerId }: { customerId: string }) {
	const { data: cartes = [], isLoading } = useCartesDuClient(customerId)
	const jour = useJourServeur()
	const { user } = useAuth()
	const estAdmin = (user as { role?: string } | null)?.role === 'admin'
	const [ouverte, setOuverte] = useState<CarteCadeauRecord | null>(null)

	if (isLoading) {
		return (
			<div className='flex justify-center py-10'>
				<Loader2 className='h-5 w-5 animate-spin text-muted-foreground' />
			</div>
		)
	}
	if (cartes.length === 0) {
		return (
			<div className='flex flex-col items-center gap-2 py-10 text-center'>
				<Gift className='h-7 w-7 text-muted-foreground' />
				<p className='text-sm text-muted-foreground'>
					Aucune carte cadeau associée à ce client.
				</p>
			</div>
		)
	}

	return (
		<>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Code</TableHead>
						<TableHead>Statut</TableHead>
						<TableHead className='text-right'>Solde</TableHead>
						<TableHead className='text-right'>Montant initial</TableHead>
						<TableHead>Émise le</TableHead>
						<TableHead>Valable jusqu'au</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{cartes.map((c) => (
						<TableRow
							key={c.id}
							className='cursor-pointer hover:bg-muted/30'
							onClick={() => setOuverte(c)}
						>
							<TableCell className='font-mono text-sm'>
								{afficherCode(c.code, c.code_source)}
								{c.single_use && (
									<span className='ml-2 text-xs text-muted-foreground'>
										non sécable
									</span>
								)}
							</TableCell>
							<TableCell>
								<BadgeStatut statut={statutEffectif(c, jour)} />
							</TableCell>
							<TableCell className='text-right font-medium tabular-nums'>
								{formatEuros(c.balance)}
							</TableCell>
							<TableCell className='text-right tabular-nums text-muted-foreground'>
								{formatEuros(c.initial_amount)}
							</TableCell>
							<TableCell className='text-sm text-muted-foreground'>
								{dateCarte(c.issued_on)}
							</TableCell>
							<TableCell className='text-sm'>
								{dateCarte(c.expires_on)}
							</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
			{ouverte && (
				<FicheCarteDialog
					carte={ouverte}
					jour={jour}
					estAdmin={estAdmin}
					onClose={() => setOuverte(null)}
				/>
			)}
		</>
	)
}
