// frontend/modules/connect/pages/gift-cards/RepriseCarteDialog.tsx
// Reprendre une carte papier vendue avant PocketApp (décision D6).
//
// L'argent a été reçu avant : la reprise ne crée AUCUN document
// d'encaissement et n'entre dans aucun Z. Elle donne un code neuf, à écrire
// sur la carte papier, avec le montant restant.

import { Button } from '@/components/ui/button'
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
	type CarteCadeau,
	dateCarte,
	refusCarte,
	useReprendreCarte,
} from '@/lib/queries/gift-cards'
import { Loader2, Printer } from 'lucide-react'
import { useState } from 'react'
import { ImprimerCarteDialog } from '@/modules/cash/components/terminal/gift-card/ImprimerCarteDialog'

export function RepriseCarteDialog({
	companyId,
	onClose,
}: {
	companyId: string
	onClose: () => void
}) {
	const reprendre = useReprendreCarte()
	const [montant, setMontant] = useState('')
	const [echeance, setEcheance] = useState('')
	const [email, setEmail] = useState('')
	const [note, setNote] = useState('')
	const [erreur, setErreur] = useState<string | null>(null)
	const [carte, setCarte] = useState<CarteCadeau | null>(null)
	const [impression, setImpression] = useState(false)

	const montantNum = Number.parseFloat(montant.replace(',', '.')) || 0

	const valider = async () => {
		setErreur(null)
		try {
			setCarte(
				await reprendre.mutateAsync({
					owner_company: companyId,
					amount: montantNum,
					expires_on: echeance || undefined,
					buyer_email: email.trim() || undefined,
					note: note.trim() || undefined,
				}),
			)
		} catch (err) {
			setErreur(refusCarte(err)?.message ?? (err as Error)?.message ?? 'Échec.')
		}
	}

	return (
		<Dialog open onOpenChange={(o) => !o && onClose()}>
			<DialogContent className='sm:max-w-md'>
				<DialogHeader>
					<DialogTitle>Reprendre une carte papier</DialogTitle>
					<DialogDescription>
						Pour une carte vendue avant PocketApp. Elle reçoit un code neuf ;
						rien n'est encaissé, rien n'entre dans le Z.
					</DialogDescription>
				</DialogHeader>

				{carte ? (
					<div className='space-y-3'>
						<div className='rounded-md border bg-muted p-4 text-center'>
							<div className='font-mono text-lg font-semibold tracking-wide'>
								{carte.code_affiche}
							</div>
							<div className='mt-1 text-sm text-muted-foreground'>
								{carte.balance.toFixed(2)} € · valable jusqu'au{' '}
								{dateCarte(carte.expires_on)}
							</div>
						</div>
						<p className='text-sm text-muted-foreground'>
							Imprimez l'étiquette et collez-la sur la carte papier, ou
							écrivez-y le code.
						</p>
						<DialogFooter>
							<Button variant='outline' onClick={() => setImpression(true)}>
								<Printer className='mr-2 h-4 w-4' />
								Imprimer la carte
							</Button>
							<Button onClick={onClose}>Terminer</Button>
						</DialogFooter>
						{impression && (
							<ImprimerCarteDialog
								carte={{
									codeAffiche: carte.code_affiche,
									contenu: carte.contenu,
									valeur: carte.initial_amount,
									expiresOn: carte.expires_on,
								}}
								onClose={() => setImpression(false)}
							/>
						)}
					</div>
				) : (
					<div className='space-y-3'>
						<div className='space-y-1'>
							<Label htmlFor='reprise-montant'>
								Montant restant sur la carte
							</Label>
							<Input
								id='reprise-montant'
								inputMode='decimal'
								value={montant}
								onChange={(e) => setMontant(e.target.value)}
								placeholder='5 à 500 €'
							/>
						</div>
						<div className='space-y-1'>
							<Label htmlFor='reprise-fin'>
								Date de fin (vide : un an à partir d'aujourd'hui)
							</Label>
							<Input
								id='reprise-fin'
								type='date'
								value={echeance}
								onChange={(e) => setEcheance(e.target.value)}
							/>
						</div>
						<div className='space-y-1'>
							<Label htmlFor='reprise-email'>E-mail (facultatif)</Label>
							<Input
								id='reprise-email'
								type='email'
								value={email}
								onChange={(e) => setEmail(e.target.value)}
							/>
						</div>
						<div className='space-y-1'>
							<Label htmlFor='reprise-note'>
								Note (ex. n° de l'ancienne carte)
							</Label>
							<Input
								id='reprise-note'
								value={note}
								onChange={(e) => setNote(e.target.value)}
							/>
						</div>
						{erreur && <p className='text-sm text-destructive'>{erreur}</p>}
						<DialogFooter>
							<Button variant='outline' onClick={onClose}>
								Annuler
							</Button>
							<Button
								onClick={() => void valider()}
								disabled={montantNum <= 0 || reprendre.isPending}
							>
								{reprendre.isPending && (
									<Loader2 className='mr-2 h-4 w-4 animate-spin' />
								)}
								Créer la carte
							</Button>
						</DialogFooter>
					</div>
				)}
			</DialogContent>
		</Dialog>
	)
}
