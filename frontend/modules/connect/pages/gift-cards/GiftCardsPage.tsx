// frontend/modules/connect/pages/gift-cards/GiftCardsPage.tsx
// Les cartes cadeaux du magasin (09-cartes-cadeaux.md, §6).
//
// Lecture seule ici : la liste vient de la collection, l'ENCOURS de
// `GET /api/gift-cards/summary` — calculé en Go, jamais sommé côté React.
// Les gestes (annuler, ajuster, prolonger, reprendre) passent par les routes
// d'administrateur ; le serveur refuse un vendeur, l'écran ne fait que cacher.

import { ModulePageShell } from '@/components/module-ui/ModulePageShell'
import { Input } from '@/components/ui/input'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table'
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import { useDebounce } from '@/lib/hooks/useDebounce'
import { useJourServeur } from '@/lib/pricing/use-jour-serveur'
import {
	type CarteCadeauRecord,
	type FiltreCartes,
	afficherCode,
	dateCarte,
	statutEffectif,
	useCartesCadeaux,
	useEncoursCartes,
} from '@/lib/queries/gift-cards'
import { useAuth } from '@/modules/auth/AuthProvider'
import { Button } from '@/components/ui/button'
import { VendreCarteCadeauDialog } from '@/modules/cash/components/terminal/gift-card/VendreCarteCadeauDialog'
import { Gift, Loader2, Plus, Search } from 'lucide-react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { manifest } from '../../manifest'
import { BadgeStatut, formatEuros } from './commun'
import { FicheCarteDialog } from './FicheCarteDialog'

const FILTRES: [FiltreCartes, string][] = [
	['toutes', 'Toutes'],
	['actives', 'Actives'],
	['expirent', 'Expirent dans 30 jours'],
	['epuisees', 'Épuisées'],
	['expirees', 'Expirées'],
	['annulees', 'Annulées'],
]

export function GiftCardsPage() {
	const { activeCompanyId } = useActiveCompany()
	const { user } = useAuth()
	const estAdmin = (user as { role?: string } | null)?.role === 'admin'
	const jour = useJourServeur()

	const [filtre, setFiltre] = useState<FiltreCartes>('actives')
	const [recherche, setRecherche] = useState('')
	const rechercheDiffere = useDebounce(recherche, 300)
	const [ouverte, setOuverte] = useState<CarteCadeauRecord | null>(null)
	const [vente, setVente] = useState(false)
	// `?vendre=1` — le menu « Créer » de la barre du haut ouvre la vente
	// (12 décembre 2026). Le paramètre est retiré dès l'ouverture : revenir
	// sur la page ne relance pas une vente.
	const navigate = useNavigate()
	const { vendre } = useSearch({ strict: false }) as { vendre?: unknown }
	useEffect(() => {
		if (vendre === undefined) return
		setVente(true)
		navigate({ to: '/connect/gift-cards', search: {}, replace: true })
	}, [vendre, navigate])

	const { data, isLoading } = useCartesCadeaux({
		companyId: activeCompanyId ?? undefined,
		filtre,
		recherche: rechercheDiffere,
		jour,
	})
	const { data: encours } = useEncoursCartes(activeCompanyId ?? undefined)
	const cartes = data?.items ?? []

	return (
		<ModulePageShell
			manifest={manifest}
			actions={
				<Button size='sm' onClick={() => setVente(true)}>
					<Plus className='mr-1.5 h-4 w-4' />
					Vendre une carte
				</Button>
			}
		>
			<div className='space-y-4'>
				<div className='grid gap-3 sm:grid-cols-3'>
					<Chiffre
						titre='Encours'
						valeur={encours ? formatEuros(encours.encours) : '…'}
						note='Ce que le magasin doit aux porteurs de cartes actives'
					/>
					<Chiffre
						titre='Cartes actives'
						valeur={encours ? String(encours.actives) : '…'}
					/>
					<Chiffre
						titre='Expirent dans 30 jours'
						valeur={encours ? String(encours.expirent_30j) : '…'}
						note={
							encours && encours.expirent_30j > 0
								? `${formatEuros(encours.expirent_30j_montant)} de solde`
								: undefined
						}
					/>
				</div>

				<div className='flex flex-col gap-2 sm:flex-row'>
					<div className='relative flex-1'>
						<Search className='absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground' />
						<Input
							value={recherche}
							onChange={(e) => setRecherche(e.target.value)}
							placeholder='Code, client, e-mail ou note…'
							className='pl-9'
						/>
					</div>
					<Select
						value={filtre}
						onValueChange={(v) => setFiltre(v as FiltreCartes)}
					>
						<SelectTrigger className='w-full sm:w-56'>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{FILTRES.map(([v, l]) => (
								<SelectItem key={v} value={v}>
									{l}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>

				{isLoading || !jour ? (
					<div className='flex justify-center py-16'>
						<Loader2 className='h-6 w-6 animate-spin text-muted-foreground' />
					</div>
				) : cartes.length === 0 ? (
					<div className='flex flex-col items-center gap-3 py-16 text-center'>
						<div className='flex h-14 w-14 items-center justify-center rounded-2xl bg-muted'>
							<Gift className='h-7 w-7 text-muted-foreground' />
						</div>
						<p className='font-semibold'>Aucune carte cadeau</p>
						<p className='text-sm text-muted-foreground'>
							Vendez-en une avec le bouton « Vendre une carte », ici ou au
							terminal de caisse.
						</p>
					</div>
				) : (
					<div className='overflow-hidden rounded-lg border bg-card'>
						<Table>
							<TableHeader>
								<TableRow className='bg-muted/40 hover:bg-muted/40'>
									<TableHead>Code</TableHead>
									<TableHead>Client</TableHead>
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
										</TableCell>
										<TableCell>
											{c.expand?.customer?.name ?? c.buyer_email ?? '—'}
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
					</div>
				)}
			</div>

			{ouverte && (
				<FicheCarteDialog
					carte={ouverte}
					jour={jour}
					estAdmin={estAdmin}
					onClose={() => setOuverte(null)}
				/>
			)}
			<VendreCarteCadeauDialog open={vente} onOpenChange={setVente} />
		</ModulePageShell>
	)
}

function Chiffre({
	titre,
	valeur,
	note,
}: {
	titre: string
	valeur: string
	note?: string
}) {
	return (
		<div className='rounded-lg border bg-card p-4'>
			<div className='text-sm text-muted-foreground'>{titre}</div>
			<div className='mt-1 text-2xl font-semibold tabular-nums'>{valeur}</div>
			{note && <div className='mt-1 text-xs text-muted-foreground'>{note}</div>}
		</div>
	)
}
