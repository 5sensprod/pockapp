// frontend/modules/cash/components/terminal/gift-card/VendreCarteCadeauDialog.tsx
// Vendre une carte cadeau au terminal (09-cartes-cadeaux.md, §5.1).
//
// La vente d'une carte n'est PAS une vente : elle ne passe ni par le panier ni
// par `POST /api/pos/ticket`, et une carte ne se vend pas dans le même ticket
// qu'un article. Elle a sa route, `POST /api/gift-cards/sell`, qui écrit le
// document d'encaissement, la carte et le mouvement espèces ensemble.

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
import { Switch } from '@/components/ui/switch'
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import { openCashDrawer } from '@/lib/pos/posPrint'
import { loadPosPrinterSettings } from '@/lib/pos/printerSettings'
import { getOrCreateDefaultCustomer } from '@/lib/queries/cash'
import {
	type VenteCarteResultat,
	dateCarte,
	refusCarte,
	useVendreCarteCadeau,
} from '@/lib/queries/gift-cards'
import { usePaymentMethods } from '@/lib/queries/payment-methods'
import { usePocketBase } from '@/lib/use-pocketbase'
import { Gift, Loader2, Printer } from 'lucide-react'
import * as React from 'react'
import {
	type ClientCarte,
	ChoixClientCarte,
	emailDuClient,
} from './ChoixClientCarte'
import { ImprimerCarteDialog } from './ImprimerCarteDialog'

// Bornes D7 — le serveur les fait respecter (backend/giftcards/cartes.go).
const MONTANT_MIN = 5
const MONTANT_MAX = 500
const MONTANTS_RAPIDES = [20, 30, 50, 100]

interface Props {
	open: boolean
	onOpenChange: (open: boolean) => void
	/** Absente depuis Connect : le serveur range la vente sur la caisse du
	 *  magasin, dans la session du jour. */
	cashRegisterId?: string
	sessionId?: string
	/** Depuis la fiche d'un client : la carte lui est associée d'office
	 *  (12 décembre 2026). On peut encore le retirer. */
	clientInitial?: ClientCarte
}

function round2(v: number) {
	return Math.round(v * 100) / 100
}

export function VendreCarteCadeauDialog({
	open,
	onOpenChange,
	cashRegisterId,
	sessionId,
	clientInitial,
}: Props) {
	const pb = usePocketBase()
	const { activeCompanyId } = useActiveCompany()
	const { paymentMethods } = usePaymentMethods(activeCompanyId)
	const vendre = useVendreCarteCadeau()

	const [montant, setMontant] = React.useState('')
	const [methodeId, setMethodeId] = React.useState<string | null>(null)
	const [recu, setRecu] = React.useState('')
	const [email, setEmail] = React.useState('')
	const [erreur, setErreur] = React.useState<string | null>(null)
	const [resultat, setResultat] = React.useState<VenteCarteResultat | null>(
		null,
	)
	const [impression, setImpression] = React.useState(false)
	// Options du 11 décembre 2026 : client associé, carte déjà imprimée, non
	// sécable.
	const [client, setClient] = React.useState<ClientCarte | null>(null)
	const [dejaImprimee, setDejaImprimee] = React.useState(false)
	const [numero, setNumero] = React.useState('')
	const [nonSecable, setNonSecable] = React.useState(false)
	// Un client choisi SANS e-mail : celui qu'on saisit est enregistré sur
	// sa fiche, pour qu'il reçoive le code et ses relevés.
	const clientSansEmail = client !== null && emailDuClient(client) === ''

	// À chaque ouverture, pas à chaque rendu : retirer le client reste possible.
	// biome-ignore lint/correctness/useExhaustiveDependencies: ouverture seule
	React.useEffect(() => {
		if (open && clientInitial) {
			setClient(clientInitial)
			setEmail(emailDuClient(clientInitial))
		}
	}, [open])

	const choisirClient = (c: ClientCarte | null) => {
		setClient(c)
		setEmail(emailDuClient(c))
	}

	// Une carte ne se paie pas avec une carte.
	const moyens =
		paymentMethods
			?.filter((m) => m.enabled && m.accounting_category !== 'gift_card')
			.sort((a, b) => a.display_order - b.display_order) ?? []
	const methode = moyens.find((m) => m.id === methodeId) ?? null
	const especes = methode?.accounting_category === 'cash'

	const montantNum = round2(Number.parseFloat(montant.replace(',', '.')) || 0)
	const recuNum = round2(Number.parseFloat(recu.replace(',', '.')) || 0)
	const montantValide = montantNum >= MONTANT_MIN && montantNum <= MONTANT_MAX
	const monnaie =
		especes && recuNum > montantNum ? round2(recuNum - montantNum) : 0
	const peutVendre =
		montantValide &&
		methode !== null &&
		(!especes || recu === '' || recuNum >= montantNum) &&
		(!dejaImprimee || numero.trim().length >= 4) &&
		!vendre.isPending

	const reinitialiser = () => {
		setMontant('')
		setMethodeId(null)
		setRecu('')
		setEmail('')
		setErreur(null)
		setResultat(null)
		setClient(null)
		setDejaImprimee(false)
		setNumero('')
		setNonSecable(false)
	}

	const fermer = (ouvert: boolean) => {
		if (!ouvert) reinitialiser()
		onOpenChange(ouvert)
	}

	const confirmer = async () => {
		if (!peutVendre || !methode || !activeCompanyId) return
		setErreur(null)
		try {
			const passage = await getOrCreateDefaultCustomer(pb, activeCompanyId)
			const adresse = email.trim()
			// L'e-mail saisi pour un client qui n'en avait pas va sur sa fiche.
			// Un échec ici n'empêche pas la vente : l'adresse part avec la carte.
			if (client && clientSansEmail && adresse) {
				await pb
					.collection('customers')
					.update(client.id, { email: adresse })
					.catch(() => {})
			}
			const r = await vendre.mutateAsync({
				owner_company: activeCompanyId,
				cash_register: cashRegisterId,
				session_id: sessionId,
				customer_id: passage,
				card_customer_id: client?.id,
				card_code: dejaImprimee ? numero.trim() : undefined,
				single_use: nonSecable || undefined,
				amount: montantNum,
				buyer_email: adresse || undefined,
				payment: {
					method_code: methode.code,
					method_label: methode.name,
					accounting_category: methode.accounting_category,
					amount_received: especes && recuNum > 0 ? recuNum : undefined,
				},
			})
			setResultat(r)
			// Le tiroir s'ouvre comme au terminal : même réglage du poste
			// (« ouverture automatique du tiroir »), tous moyens confondus. Un
			// tiroir qui ne répond pas n'annule rien : la carte est vendue.
			const imprimante = loadPosPrinterSettings()
			if (
				imprimante.enabled &&
				imprimante.printerName &&
				imprimante.autoOpenDrawer
			) {
				openCashDrawer({
					printerName: imprimante.printerName,
					width: imprimante.width,
				}).catch(() => {})
			}
		} catch (err) {
			setErreur(
				refusCarte(err)?.message ??
					(err as Error)?.message ??
					'La vente de la carte a échoué.',
			)
		}
	}

	return (
		<Dialog open={open} onOpenChange={fermer}>
			<DialogContent className='max-h-[92vh] overflow-y-auto sm:max-w-md'>
				<DialogHeader>
					<DialogTitle className='flex items-center gap-2'>
						<Gift className='h-5 w-5' />
						Vendre une carte cadeau
					</DialogTitle>
					<DialogDescription>
						Encaissement sans TVA : la TVA sera due quand la carte servira à
						payer des articles.
					</DialogDescription>
				</DialogHeader>

				{resultat ? (
					<div className='space-y-3'>
						<div className='rounded-md border bg-muted p-4 text-center'>
							<div className='font-mono text-lg font-semibold tracking-wide'>
								{resultat.card.code_affiche}
							</div>
							<div className='mt-1 text-sm text-muted-foreground'>
								{resultat.card.balance.toFixed(2)} € · valable jusqu'au{' '}
								{dateCarte(resultat.card.expires_on)}
								{resultat.card.single_use && ' · non sécable'}
							</div>
						</div>
						<p className='text-sm text-muted-foreground'>
							Encaissement {resultat.document_number}.
						</p>
						{resultat.change > 0 && (
							<div className='flex items-center justify-between rounded-md bg-muted px-3 py-2'>
								<span className='text-sm text-muted-foreground'>
									Monnaie à rendre
								</span>
								<span className='text-xl font-bold tabular-nums'>
									{resultat.change.toFixed(2)} €
								</span>
							</div>
						)}
						<DialogFooter>
							<Button variant='outline' onClick={() => setImpression(true)}>
								<Printer className='mr-2 h-4 w-4' />
								Imprimer la carte
							</Button>
							<Button onClick={() => fermer(false)}>Terminer</Button>
						</DialogFooter>
						{impression && (
							<ImprimerCarteDialog
								carte={{
									codeAffiche: resultat.card.code_affiche,
									contenu: resultat.card.contenu,
									valeur: resultat.card.initial_amount,
									expiresOn: resultat.card.expires_on,
								}}
								onClose={() => setImpression(false)}
							/>
						)}
					</div>
				) : (
					<div className='space-y-4'>
						<div className='space-y-2'>
							<Label htmlFor='montant-carte'>Montant</Label>
							<div className='flex gap-2'>
								{MONTANTS_RAPIDES.map((m) => (
									<Button
										key={m}
										type='button'
										variant={montantNum === m ? 'default' : 'outline'}
										className='flex-1'
										onClick={() => setMontant(String(m))}
									>
										{m} €
									</Button>
								))}
							</div>
							<Input
								id='montant-carte'
								inputMode='decimal'
								value={montant}
								onChange={(e) => setMontant(e.target.value)}
								placeholder={`Autre montant (${MONTANT_MIN} à ${MONTANT_MAX} €)`}
								className='text-right'
							/>
							{montant !== '' && !montantValide && (
								<p className='text-sm text-destructive'>
									Entre {MONTANT_MIN} € et {MONTANT_MAX} €.
								</p>
							)}
						</div>

						<div className='space-y-2'>
							<Label>Payée par</Label>
							<div className='grid grid-cols-3 gap-2'>
								{moyens.map((m) => (
									<Button
										key={m.id}
										type='button'
										variant={methodeId === m.id ? 'default' : 'outline'}
										className='h-12 text-xs'
										onClick={() => setMethodeId(m.id)}
									>
										{m.name}
									</Button>
								))}
							</div>
						</div>

						{especes && (
							<div className='space-y-2'>
								<Label htmlFor='recu-carte'>Reçu en espèces</Label>
								<Input
									id='recu-carte'
									inputMode='decimal'
									value={recu}
									onChange={(e) => setRecu(e.target.value)}
									placeholder={montantValide ? montantNum.toFixed(2) : ''}
									className='text-right'
								/>
								{monnaie > 0 && (
									<p className='text-sm'>
										Monnaie à rendre :{' '}
										<span className='font-semibold tabular-nums'>
											{monnaie.toFixed(2)} €
										</span>
									</p>
								)}
							</div>
						)}

						<div className='space-y-2'>
							<Label>Client (facultatif)</Label>
							<ChoixClientCarte
								companyId={activeCompanyId}
								client={client}
								onChange={choisirClient}
							/>
						</div>

						<div className='space-y-2'>
							<Label htmlFor='email-carte'>
								{client ? 'E-mail du client' : 'E-mail (facultatif)'}
							</Label>
							<Input
								id='email-carte'
								type='email'
								value={email}
								onChange={(e) => setEmail(e.target.value)}
								placeholder='Pour le code, le relevé de solde et le rappel d’échéance'
							/>
							{clientSansEmail && (
								<p className='text-xs text-amber-600'>
									Ce client n’a pas d’e-mail : saisissez-le pour qu’il reçoive
									le code et ses relevés. Il sera enregistré sur sa fiche.
								</p>
							)}
						</div>

						<div className='space-y-3 rounded-md border p-3'>
							<label
								htmlFor='carte-deja-imprimee'
								className='flex items-center justify-between gap-3'
							>
								<span className='text-sm'>
									Carte déjà imprimée
									<span className='block text-xs text-muted-foreground'>
										Garder son propre numéro au lieu d’en créer un
									</span>
								</span>
								<Switch
									id='carte-deja-imprimee'
									checked={dejaImprimee}
									onCheckedChange={setDejaImprimee}
								/>
							</label>
							{dejaImprimee && (
								<Input
									autoFocus
									value={numero}
									onChange={(e) => setNumero(e.target.value)}
									placeholder='Scanner ou saisir le numéro de la carte'
									className='font-mono uppercase'
								/>
							)}
							<label
								htmlFor='carte-non-secable'
								className='flex items-center justify-between gap-3'
							>
								<span className='text-sm'>
									Non sécable
									<span className='block text-xs text-muted-foreground'>
										Utilisable en une seule fois : le reste éventuel est perdu
									</span>
								</span>
								<Switch
									id='carte-non-secable'
									checked={nonSecable}
									onCheckedChange={setNonSecable}
								/>
							</label>
						</div>

						{erreur && <p className='text-sm text-destructive'>{erreur}</p>}

						<DialogFooter>
							<Button variant='outline' onClick={() => fermer(false)}>
								Annuler
							</Button>
							<Button onClick={() => void confirmer()} disabled={!peutVendre}>
								{vendre.isPending && (
									<Loader2 className='mr-2 h-4 w-4 animate-spin' />
								)}
								Encaisser{montantValide ? ` ${montantNum.toFixed(2)} €` : ''}
							</Button>
						</DialogFooter>
					</div>
				)}
			</DialogContent>
		</Dialog>
	)
}
