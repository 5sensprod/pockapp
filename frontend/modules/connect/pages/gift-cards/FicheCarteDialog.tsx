// frontend/modules/connect/pages/gift-cards/FicheCarteDialog.tsx
// La fiche d'une carte : son journal, et les gestes d'administrateur.
//
// Le solde affiché est celui que le serveur rend après chaque geste ; le
// journal est la collection `gift_card_movements`, dont la somme EST le solde.

import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
	type CarteCadeau,
	type CarteCadeauRecord,
	type MouvementCarte,
	afficherCode,
	contenuCode,
	dateCarte,
	refusCarte,
	statutEffectif,
	useEmailCarte,
	useEnvoyerReleve,
	useGesteCarte,
	useMouvementsCarte,
} from '@/lib/queries/gift-cards'
import { useNavigate } from '@tanstack/react-router'
import { Loader2, Mail, Printer, User } from 'lucide-react'
import { useState } from 'react'
import { ImprimerCarteDialog } from '@/modules/cash/components/terminal/gift-card/ImprimerCarteDialog'
import { BadgeStatut, formatEuros } from './commun'

const LIBELLES_MOUVEMENT: Record<MouvementCarte['kind'], string> = {
	emission: 'Émission',
	utilisation: 'Achat',
	recredit: 'Recrédit (avoir)',
	expiration: 'Expiration',
	annulation: 'Annulation',
	ajustement: 'Ajustement',
	prolongation: 'Prolongation',
	abandon: 'Solde abandonné (non sécable)',
}

type Geste = 'cancel' | 'adjust' | 'extend'

export function FicheCarteDialog({
	carte,
	jour,
	estAdmin,
	onClose,
}: {
	carte: CarteCadeauRecord
	jour: string | null
	estAdmin: boolean
	onClose: () => void
}) {
	// Ce qu'un geste a rendu remplace la ligne de la liste, déjà périmée.
	const [apres, setApres] = useState<CarteCadeau | null>(null)
	const vue = {
		...carte,
		...(apres
			? {
					balance: apres.balance,
					expires_on: apres.expires_on,
					status: apres.status,
				}
			: {}),
	}
	const statut = statutEffectif(vue, jour)
	const vendeur =
		carte.seller_name ||
		carte.expand?.created_by?.name ||
		carte.expand?.created_by?.email ||
		''
	const { data: mouvements = [], isLoading } = useMouvementsCarte(carte.id)

	const [geste, setGeste] = useState<Geste | null>(null)
	const [impression, setImpression] = useState(false)

	// E-mail : l'adresse et l'issue du dernier envoi, tenues ici parce que la
	// ligne de la liste qui a ouvert la fiche ne se met pas à jour.
	const [email, setEmail] = useState(carte.buyer_email ?? '')
	const [emailEnregistre, setEmailEnregistre] = useState(
		carte.buyer_email ?? '',
	)
	const [etatEnvoi, setEtatEnvoi] = useState<{
		ok: boolean
		texte: string
	} | null>(
		carte.last_email_error
			? {
					ok: false,
					texte: `Dernier envoi en échec : ${carte.last_email_error}`,
				}
			: carte.last_email_at
				? {
						ok: true,
						texte: `Dernier e-mail envoyé le ${new Date(carte.last_email_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`,
					}
				: null,
	)
	const enregistrerEmail = useEmailCarte()
	const envoyerReleve = useEnvoyerReleve()

	const sauverEmail = async () => {
		try {
			await enregistrerEmail.mutateAsync({
				carteId: carte.id,
				email: email.trim(),
			})
			setEmailEnregistre(email.trim())
			setEtatEnvoi({ ok: true, texte: 'Adresse enregistrée.' })
		} catch (err) {
			setEtatEnvoi({
				ok: false,
				texte: refusCarte(err)?.message ?? 'Adresse non enregistrée.',
			})
		}
	}

	const releve = async () => {
		try {
			await envoyerReleve.mutateAsync(carte.id)
			setEtatEnvoi({ ok: true, texte: `Relevé envoyé à ${emailEnregistre}.` })
		} catch (err) {
			setEtatEnvoi({
				ok: false,
				texte: refusCarte(err)?.message ?? "L'e-mail n'est pas parti.",
			})
		}
	}
	const [motif, setMotif] = useState('')
	const [montant, setMontant] = useState('')
	const [echeance, setEcheance] = useState('')
	const [erreur, setErreur] = useState<string | null>(null)
	const executer = useGesteCarte()

	const ouvrir = (g: Geste) => {
		setGeste(g)
		setMotif('')
		setMontant('')
		setEcheance('')
		setErreur(null)
	}

	const valider = async () => {
		if (!geste) return
		setErreur(null)
		try {
			const r = await executer.mutateAsync({
				carteId: carte.id,
				geste,
				motif: motif.trim(),
				montant:
					geste === 'adjust'
						? Number.parseFloat(montant.replace(',', '.')) || 0
						: undefined,
				expires_on: geste === 'extend' ? echeance : undefined,
			})
			setApres(r)
			setGeste(null)
		} catch (err) {
			setErreur(refusCarte(err)?.message ?? (err as Error)?.message ?? 'Échec.')
		}
	}

	// Une carte associée à un client mène à sa fiche ; sinon la fiche de la
	// carte reste ce qu'elle est (11 décembre 2026).
	const navigate = useNavigate()
	const client = carte.expand?.customer
	const clientLie =
		client && client.name !== 'Client de passage' ? client : null
	const voirClient = () => {
		if (!clientLie) return
		onClose()
		navigate({
			to: '/connect/customers/$customerId',
			params: { customerId: clientLie.id },
			search: { tab: 'gift-cards' } as never,
		})
	}

	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogContent className='max-h-[92vh] overflow-y-auto sm:max-w-2xl'>
				<DialogHeader>
					<DialogTitle className='flex flex-wrap items-center gap-2 font-mono tracking-wide'>
						{afficherCode(carte.code, carte.code_source)}
						{carte.code_source === 'saisi' && (
							<span className='rounded bg-muted px-1.5 py-0.5 font-sans text-xs font-normal text-muted-foreground'>
								numéro de la carte imprimée
							</span>
						)}
						{carte.single_use && (
							<span className='rounded bg-amber-100 px-1.5 py-0.5 font-sans text-xs font-normal text-amber-800 dark:bg-amber-950 dark:text-amber-200'>
								non sécable
							</span>
						)}
					</DialogTitle>
					<DialogDescription>
						Vendue le {dateCarte(carte.issued_on)}
						{vendeur ? ` par ${vendeur}` : ''}
						{carte.expand?.sale_document?.number
							? ` · encaissement ${carte.expand.sale_document.number}`
							: ''}
						{carte.buyer_email ? ` · ${carte.buyer_email}` : ''}
					</DialogDescription>
				</DialogHeader>

				{clientLie && (
					<button
						type='button'
						onClick={voirClient}
						className='flex items-center gap-2 rounded-md border px-3 py-2 text-left text-sm hover:bg-muted'
					>
						<User className='h-4 w-4 text-muted-foreground' />
						<span>
							Carte de <span className='font-medium'>{clientLie.name}</span>
						</span>
						<span className='ml-auto text-xs text-muted-foreground'>
							Voir la fiche client →
						</span>
					</button>
				)}

				<div className='grid grid-cols-3 gap-3'>
					<div className='rounded-md border p-3'>
						<div className='text-xs text-muted-foreground'>Solde</div>
						<div className='text-xl font-semibold tabular-nums'>
							{formatEuros(vue.balance)}
						</div>
						<div className='text-xs text-muted-foreground'>
							sur {formatEuros(carte.initial_amount)}
						</div>
					</div>
					<div className='rounded-md border p-3'>
						<div className='text-xs text-muted-foreground'>Statut</div>
						<div className='mt-1'>
							<BadgeStatut statut={statut} />
						</div>
					</div>
					<div className='rounded-md border p-3'>
						<div className='text-xs text-muted-foreground'>Valable</div>
						<div className='text-sm'>
							du {dateCarte(carte.issued_on)}
							<br />
							au{' '}
							<span className='font-medium'>{dateCarte(vue.expires_on)}</span>
						</div>
					</div>
				</div>

				<div className='space-y-1.5'>
					<Label htmlFor='email-carte-fiche' className='text-xs'>
						E-mail du client (décompte après chaque achat, rappel un mois avant
						la fin)
					</Label>
					<div className='flex gap-2'>
						<Input
							id='email-carte-fiche'
							type='email'
							value={email}
							onChange={(e) => setEmail(e.target.value)}
							placeholder='client@exemple.fr'
						/>
						<Button
							variant='outline'
							onClick={() => void sauverEmail()}
							disabled={
								email.trim() === emailEnregistre || enregistrerEmail.isPending
							}
						>
							Enregistrer
						</Button>
						<Button
							variant='outline'
							onClick={() => void releve()}
							disabled={
								emailEnregistre === '' ||
								email.trim() !== emailEnregistre ||
								envoyerReleve.isPending
							}
						>
							{envoyerReleve.isPending ? (
								<Loader2 className='mr-2 h-4 w-4 animate-spin' />
							) : (
								<Mail className='mr-2 h-4 w-4' />
							)}
							Envoyer le relevé
						</Button>
					</div>
					{etatEnvoi && (
						<p
							className={`text-xs ${etatEnvoi.ok ? 'text-muted-foreground' : 'text-destructive'}`}
						>
							{etatEnvoi.texte}
						</p>
					)}
				</div>

				{carte.note && (
					<p className='text-sm text-muted-foreground'>Note : {carte.note}</p>
				)}

				<div className='max-h-64 overflow-y-auto rounded-md border'>
					{isLoading ? (
						<div className='flex justify-center py-6'>
							<Loader2 className='h-5 w-5 animate-spin text-muted-foreground' />
						</div>
					) : (
						<table className='w-full text-sm'>
							<thead className='bg-muted/40 text-left text-xs text-muted-foreground'>
								<tr>
									<th className='px-3 py-2 font-medium'>Date</th>
									<th className='px-3 py-2 font-medium'>Mouvement</th>
									<th className='px-3 py-2 font-medium'>Document</th>
									<th className='px-3 py-2 text-right font-medium'>Montant</th>
									<th className='px-3 py-2 text-right font-medium'>Solde</th>
								</tr>
							</thead>
							<tbody>
								{mouvements.map((m) => (
									<tr key={m.id} className='border-t align-top'>
										<td className='px-3 py-2 text-muted-foreground'>
											{new Date(m.created).toLocaleString('fr-FR', {
												dateStyle: 'short',
												timeStyle: 'short',
											})}
										</td>
										<td className='px-3 py-2'>
											{LIBELLES_MOUVEMENT[m.kind]}
											{m.reason && (
												<div className='text-xs text-muted-foreground'>
													{m.reason}
												</div>
											)}
										</td>
										<td className='px-3 py-2 font-mono text-xs'>
											{m.expand?.invoice?.number ?? ''}
										</td>
										<td
											className={`px-3 py-2 text-right tabular-nums ${m.amount < 0 ? 'text-destructive' : ''}`}
										>
											{m.amount === 0
												? '—'
												: `${m.amount > 0 ? '+' : ''}${formatEuros(m.amount)}`}
										</td>
										<td className='px-3 py-2 text-right tabular-nums'>
											{formatEuros(m.balance_after)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					)}
				</div>

				{statut === 'active' && (
					<div className='flex justify-end'>
						<Button
							size='sm'
							variant='outline'
							onClick={() => setImpression(true)}
						>
							<Printer className='mr-2 h-4 w-4' />
							Réimprimer l'étiquette
						</Button>
					</div>
				)}
				{impression && (
					<ImprimerCarteDialog
						carte={{
							codeAffiche: afficherCode(carte.code, carte.code_source),
							contenu: contenuCode(carte.code, carte.code_source),
							valeur: carte.initial_amount,
							expiresOn: vue.expires_on,
						}}
						onClose={() => setImpression(false)}
					/>
				)}

				{estAdmin && statut !== 'annulee' && (
					<div className='space-y-3 border-t pt-3'>
						<div className='flex flex-wrap gap-2'>
							<Button
								size='sm'
								variant={geste === 'adjust' ? 'default' : 'outline'}
								onClick={() => ouvrir('adjust')}
							>
								Ajuster le solde
							</Button>
							<Button
								size='sm'
								variant={geste === 'extend' ? 'default' : 'outline'}
								onClick={() => ouvrir('extend')}
							>
								Prolonger
							</Button>
							<Button
								size='sm'
								variant={geste === 'cancel' ? 'destructive' : 'outline'}
								onClick={() => ouvrir('cancel')}
							>
								Annuler la carte
							</Button>
						</div>

						{geste && (
							<div className='space-y-2 rounded-md bg-muted/40 p-3'>
								{geste === 'adjust' && (
									<div className='space-y-1'>
										<Label htmlFor='ajust'>
											Montant (négatif pour retirer)
										</Label>
										<Input
											id='ajust'
											inputMode='decimal'
											value={montant}
											onChange={(e) => setMontant(e.target.value)}
											placeholder='ex. 10 ou -5'
										/>
									</div>
								)}
								{geste === 'extend' && (
									<div className='space-y-1'>
										<Label htmlFor='echeance'>Nouvelle date de fin</Label>
										<Input
											id='echeance'
											type='date'
											value={echeance}
											onChange={(e) => setEcheance(e.target.value)}
										/>
									</div>
								)}
								{geste === 'cancel' && (
									<p className='text-sm'>
										Le solde ({formatEuros(vue.balance)}) passe à zéro et la
										carte ne pourra plus servir. Ce geste ne se défait pas.
									</p>
								)}
								<div className='space-y-1'>
									<Label htmlFor='motif'>Motif (obligatoire)</Label>
									<Input
										id='motif'
										value={motif}
										onChange={(e) => setMotif(e.target.value)}
									/>
								</div>
								{erreur && <p className='text-sm text-destructive'>{erreur}</p>}
								<div className='flex justify-end gap-2'>
									<Button
										size='sm'
										variant='ghost'
										onClick={() => setGeste(null)}
									>
										Fermer
									</Button>
									<Button
										size='sm'
										variant={geste === 'cancel' ? 'destructive' : 'default'}
										onClick={() => void valider()}
										disabled={motif.trim() === '' || executer.isPending}
									>
										{executer.isPending && (
											<Loader2 className='mr-2 h-4 w-4 animate-spin' />
										)}
										Valider
									</Button>
								</div>
							</div>
						)}
					</div>
				)}
			</DialogContent>
		</Dialog>
	)
}
