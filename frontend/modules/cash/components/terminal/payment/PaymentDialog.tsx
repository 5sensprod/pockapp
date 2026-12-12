// frontend/modules/cash/components/terminal/payment/PaymentDialog.tsx
// ✅ VERSION MULTIPAIEMENT - Montant libre par moyen de paiement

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
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import { useHasAnyOpenCashSession } from '@/lib/queries/cash'
import {
	type CarteCadeau,
	dateCarte,
	lireCarteCadeau,
	refusCarte,
} from '@/lib/queries/gift-cards'
import { usePaymentMethods } from '@/lib/queries/payment-methods'
import { usePocketBase } from '@/lib/use-pocketbase'
import {
	AlertTriangle,
	ArrowRightLeft,
	Banknote,
	CreditCard,
	DollarSign,
	Gift,
	Loader2,
	Plus,
	Receipt,
	Ticket,
	Trash2,
} from 'lucide-react'
import * as React from 'react'
import type { PaymentEntry, PaymentMethod } from '../types/payment'

interface PaymentDialogProps {
	totalTtc: number
	// Multipaiement : liste des lignes déjà saisies
	paymentEntries: PaymentEntry[]
	onPaymentEntriesChange: (entries: PaymentEntry[]) => void
	// Rétrocompat : moyen sélectionné pour le 1er ajout depuis PaymentButtons
	initialMethod?: PaymentMethod | null
	isProcessing: boolean
	onCancel: () => void
	onConfirm: (entries: PaymentEntry[]) => void | Promise<void>
	/** Reçoit les moyens tels qu'ils partiraient, ligne en cours comprise. */
	onPreviewReceipt?: (entries: PaymentEntry[]) => void | Promise<void>
}

// Mapping des icônes
const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
	Banknote,
	CreditCard,
	Receipt,
	ArrowRightLeft,
	DollarSign,
	Gift,
	Ticket,
}

function round2(v: number) {
	return Math.round(v * 100) / 100
}

export function PaymentDialog({
	totalTtc,
	paymentEntries,
	onPaymentEntriesChange,
	initialMethod,
	isProcessing,
	onCancel,
	onConfirm,
	onPreviewReceipt,
}: PaymentDialogProps) {
	const { activeCompanyId } = useActiveCompany()
	const { paymentMethods, isLoading } = usePaymentMethods(activeCompanyId)

	// Méthode actuellement sélectionnée dans le sélecteur (pour ajouter une nouvelle ligne)
	const [pendingMethod, setPendingMethod] =
		React.useState<PaymentMethod | null>(initialMethod ?? null)
	// Montant pour la ligne en cours de saisie
	const [pendingAmount, setPendingAmount] = React.useState<string>('')

	// Carte cadeau de la ligne en cours (09-cartes-cadeaux.md, §5.2) : le code
	// est lu par le serveur, qui rend solde et échéance. Le débit, lui, n'a
	// lieu qu'à l'enregistrement du ticket.
	const pb = usePocketBase()
	const [codeCarte, setCodeCarte] = React.useState('')
	const [carte, setCarte] = React.useState<CarteCadeau | null>(null)
	const [erreurCarte, setErreurCarte] = React.useState<string | null>(null)
	const [lectureCarte, setLectureCarte] = React.useState(false)
	const oublierCarte = () => {
		setCodeCarte('')
		setCarte(null)
		setErreurCarte(null)
	}

	const enabledMethods =
		paymentMethods
			?.filter((m) => m.enabled)
			.sort((a, b) => a.display_order - b.display_order) ?? []

	// Montant déjà couvert par les lignes validées
	const paidSoFar = round2(paymentEntries.reduce((sum, e) => sum + e.amount, 0))
	const remaining = round2(totalTtc - paidSoFar)

	const pendingIsGift = pendingMethod?.accounting_category === 'gift_card'

	const verifierCarte = async () => {
		if (!activeCompanyId || codeCarte.trim() === '') return
		setLectureCarte(true)
		setErreurCarte(null)
		setCarte(null)
		try {
			const lue = await lireCarteCadeau(pb, activeCompanyId, codeCarte)
			if (lue.status !== 'active' || lue.balance <= 0) {
				setErreurCarte(
					lue.status === 'expiree'
						? `Carte expirée le ${dateCarte(lue.expires_on)}.`
						: lue.status === 'annulee'
							? 'Cette carte a été annulée.'
							: 'Cette carte est épuisée.',
				)
				return
			}
			setCarte(lue)
			const aPayer = remaining > 0 ? remaining : totalTtc
			setPendingAmount(Math.min(lue.balance, aPayer).toFixed(2))
		} catch (err) {
			setErreurCarte(
				refusCarte(err)?.message ?? 'Lecture de la carte impossible.',
			)
		} finally {
			setLectureCarte(false)
		}
	}

	// Quand on sélectionne un moyen, pré-remplir le montant restant
	const handleSelectMethod = (m: PaymentMethod) => {
		oublierCarte()
		setPendingMethod(m)
		// Pré-remplir avec le restant si aucun montant saisi
		if (pendingAmount === '' || pendingAmount === '0') {
			setPendingAmount(remaining > 0 ? remaining.toFixed(2) : '')
		}
	}

	// Initialiser le montant quand initialMethod change (ouverture depuis PaymentButtons)
	React.useEffect(() => {
		if (initialMethod && paymentEntries.length === 0) {
			setPendingMethod(initialMethod)
			setPendingAmount(totalTtc.toFixed(2))
		}
	}, [initialMethod, totalTtc, paymentEntries.length])

	// La ligne en cours, telle qu'elle partira. Une ligne carte cadeau n'existe
	// qu'avec une carte LUE et un montant dans son solde.
	const ligneEnCours = (amount: number): PaymentEntry | null => {
		if (!pendingMethod || amount <= 0) return null
		if (pendingIsGift) {
			if (!carte || amount > carte.balance + 0.005) return null
			return {
				method: pendingMethod,
				amount,
				giftCardCode: carte.code,
				giftCardLabel: carte.code_affiche,
			}
		}
		return { method: pendingMethod, amount }
	}

	// Ajouter la ligne en cours à la liste
	const handleAddEntry = () => {
		const amount = round2(Number.parseFloat(pendingAmount) || 0)
		const ligne = ligneEnCours(amount)
		if (!ligne) return

		onPaymentEntriesChange([...paymentEntries, ligne])

		// Préparer la prochaine ligne : montant restant
		const newRemaining = round2(remaining - amount)
		setPendingAmount(newRemaining > 0 ? newRemaining.toFixed(2) : '')
		setPendingMethod(null)
		oublierCarte()
	}

	// Supprimer une ligne validée
	const handleRemoveEntry = (index: number) => {
		onPaymentEntriesChange(paymentEntries.filter((_, i) => i !== index))
	}

	const pendingIsCash = pendingMethod?.accounting_category === 'cash'
	const pendingAmountNum = round2(Number.parseFloat(pendingAmount) || 0)

	// Monnaie à rendre = excédent total si au moins une ligne espèces impliquée
	const cashChange = React.useMemo(() => {
		const hasCash =
			pendingIsCash ||
			paymentEntries.some((e) => e.method.accounting_category === 'cash')
		if (!hasCash) return 0
		const totalPaidIfConfirmed = round2(
			paidSoFar +
				(pendingMethod && pendingAmountNum > 0 ? pendingAmountNum : 0),
		)
		return round2(Math.max(0, totalPaidIfConfirmed - totalTtc))
	}, [
		paymentEntries,
		pendingIsCash,
		pendingAmountNum,
		paidSoFar,
		totalTtc,
		pendingMethod,
	])

	// La commande est confirmable si le total couvert >= totalTtc
	// On permet aussi de confirmer avec la ligne "en cours" si elle couvre le reste
	const totalIfConfirmed = round2(
		paidSoFar + (pendingMethod && pendingAmountNum > 0 ? pendingAmountNum : 0),
	)
	// Une carte ne rend pas de monnaie : sa ligne ne dépasse pas le reste dû.
	const carteDepasse =
		pendingIsGift && pendingAmountNum > Math.max(remaining, 0) + 0.005
	const ligneCarteInvalide =
		pendingIsGift &&
		pendingAmountNum > 0 &&
		(carteDepasse || ligneEnCours(pendingAmountNum) === null)
	const canConfirm =
		!isProcessing &&
		!ligneCarteInvalide &&
		(paymentEntries.length > 0 || pendingMethod !== null) &&
		totalIfConfirmed >= totalTtc - 0.005

	// Auto-valider la ligne en cours si elle couvre exactement le reste et qu'on confirme
	const handleConfirm = async () => {
		if (!canConfirm) return
		const enCours = ligneEnCours(pendingAmountNum)
		const finalEntries: PaymentEntry[] = enCours
			? [...paymentEntries, enCours]
			: [...paymentEntries]
		onPaymentEntriesChange(finalEntries)
		await onConfirm(finalEntries)
	}

	const moyensPourApercu = (): PaymentEntry[] => {
		const enCours = ligneEnCours(pendingAmountNum)
		return enCours ? [...paymentEntries, enCours] : [...paymentEntries]
	}

	return (
		<Dialog open={true} onOpenChange={onCancel}>
			<DialogContent
				className='sm:max-w-lg'
				onOpenAutoFocus={(e) => e.preventDefault()}
			>
				<DialogHeader>
					<DialogTitle>Paiement</DialogTitle>
					<DialogDescription>
						Total à encaisser :{' '}
						<span className='font-semibold text-foreground'>
							{totalTtc.toFixed(2)} €
						</span>
					</DialogDescription>
				</DialogHeader>

				<div className='space-y-4'>
					{/* Lignes de paiement déjà ajoutées */}
					{paymentEntries.length > 0 && (
						<div className='space-y-1.5'>
							{paymentEntries.map((entry, i) => {
								const IconComponent =
									iconMap[entry.method.icon || 'Receipt'] || Receipt
								return (
									<div
										key={`entry-${i}-${entry.method.id}`}
										className='flex items-center gap-2 rounded-md border bg-muted px-3 py-2'
									>
										<div
											className='flex h-8 w-8 flex-shrink-0 items-center justify-center rounded'
											style={{
												backgroundColor: entry.method.color || '#f8fafc',
												color: entry.method.text_color || '#475569',
											}}
										>
											<IconComponent className='h-4 w-4' />
										</div>
										<span className='flex-1 text-sm font-medium'>
											{entry.method.name}
											{entry.giftCardLabel && (
												<span className='ml-2 font-mono text-xs text-muted-foreground'>
													{entry.giftCardLabel}
												</span>
											)}
										</span>
										<span className='text-sm font-semibold tabular-nums'>
											{entry.amount.toFixed(2)} €
										</span>
										<Button
											type='button'
											variant='ghost'
											size='icon'
											className='h-7 w-7 text-muted-foreground hover:text-destructive'
											onClick={() => handleRemoveEntry(i)}
										>
											<Trash2 className='h-3.5 w-3.5' />
										</Button>
									</div>
								)
							})}

							{/* Résumé solde */}
							<div className='flex items-center justify-between rounded-md bg-muted/50 px-3 py-1.5 text-sm'>
								<span className='text-muted-foreground'>
									{remaining > 0.005
										? 'Reste à payer'
										: remaining < -0.005
											? 'Monnaie à rendre'
											: 'Soldé ✓'}
								</span>
								<span
									className={`font-semibold tabular-nums ${
										remaining > 0.005
											? 'text-destructive'
											: remaining < -0.005
												? 'text-emerald-600'
												: 'text-emerald-600'
									}`}
								>
									{Math.abs(remaining).toFixed(2)} €
								</span>
							</div>
						</div>
					)}

					{/* Sélecteur de moyen pour la prochaine ligne */}
					{(remaining > 0.005 || paymentEntries.length === 0) && (
						<div className='space-y-3'>
							{isLoading ? (
								<div className='flex items-center justify-center py-6'>
									<Loader2 className='h-5 w-5 animate-spin text-muted-foreground' />
								</div>
							) : (
								<div className='grid grid-cols-3 gap-2'>
									{enabledMethods.map((method) => {
										const IconComponent =
											iconMap[method.icon || 'Receipt'] || Receipt
										const isSelected = pendingMethod?.id === method.id
										const isDefaultColor =
											!method.color ||
											method.color === '#f8fafc' ||
											method.color === '#ffffff'

										return (
											<button
												key={method.id}
												type='button'
												onClick={() => handleSelectMethod(method)}
												style={
													isSelected
														? {
																backgroundColor: isDefaultColor
																	? 'hsl(var(--primary))'
																	: method.color,
																borderColor: isDefaultColor
																	? 'hsl(var(--primary))'
																	: method.color,
																color: isDefaultColor
																	? 'hsl(var(--primary-foreground))'
																	: method.text_color ||
																		'hsl(var(--primary-foreground))',
																borderWidth: '2px',
																borderStyle: 'solid',
															}
														: {
																backgroundColor: 'transparent',
																borderColor: 'hsl(var(--border))',
																color: 'hsl(var(--foreground))',
																borderWidth: '1px',
																borderStyle: 'solid',
															}
												}
												className='h-16 w-full flex flex-col items-center justify-center gap-1 rounded-md text-sm font-medium transition-colors cursor-pointer'
											>
												<IconComponent className='h-4 w-4' />
												<span className='text-[11px] leading-tight text-center'>
													{method.name}
												</span>
											</button>
										)
									})}
								</div>
							)}

							{/* Carte cadeau : le code d'abord, le montant ensuite */}
							{pendingIsGift && (
								<div className='space-y-1.5'>
									<div className='flex gap-2'>
										<Input
											autoFocus
											value={codeCarte}
											onChange={(e) => {
												setCodeCarte(e.target.value)
												setCarte(null)
												setErreurCarte(null)
											}}
											onKeyDown={(e) => {
												if (e.key === 'Enter') {
													e.preventDefault()
													void verifierCarte()
												}
											}}
											className='h-12 flex-1 font-mono uppercase'
											placeholder='Scanner ou saisir le code de la carte'
										/>
										<Button
											type='button'
											variant='outline'
											className='h-12'
											onClick={() => void verifierCarte()}
											disabled={lectureCarte || codeCarte.trim() === ''}
										>
											{lectureCarte ? (
												<Loader2 className='h-4 w-4 animate-spin' />
											) : (
												'Vérifier'
											)}
										</Button>
									</div>
									{carte && (
										<div className='flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm'>
											<span className='font-mono text-xs'>
												{carte.code_affiche}
											</span>
											<span>
												Solde{' '}
												<span className='font-semibold tabular-nums'>
													{carte.balance.toFixed(2)} €
												</span>
												<span className='text-muted-foreground'>
													{' '}
													· jusqu'au {dateCarte(carte.expires_on)}
												</span>
											</span>
										</div>
									)}
									{erreurCarte && (
										<p className='text-sm text-destructive'>{erreurCarte}</p>
									)}
									{carte && pendingAmountNum > carte.balance + 0.005 && (
										<p className='text-sm text-destructive'>
											Le montant dépasse le solde de la carte.
										</p>
									)}
									{carte?.single_use &&
										pendingAmountNum > 0 &&
										carte.balance - pendingAmountNum > 0.005 && (
											// Non sécable : la carte ne sert qu'une fois. Ce qui
											// reste après ce paiement est abandonné par le serveur
											// (Debiter, backend/giftcards/cartes.go).
											<p className='rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-200'>
												Carte non sécable : elle ne sert qu’une fois. Les{' '}
												<strong>
													{(carte.balance - pendingAmountNum).toFixed(2)} €
												</strong>{' '}
												restants seront perdus.
											</p>
										)}
									{carteDepasse && (
										<p className='text-sm text-destructive'>
											Une carte cadeau ne rend pas de monnaie : le montant ne
											peut pas dépasser le reste à payer.
										</p>
									)}
								</div>
							)}

							{/* Input montant pour la ligne en cours */}
							{pendingMethod && (!pendingIsGift || carte) && (
								<div className='space-y-2'>
									<div className='flex gap-2'>
										<Input
											type='number'
											step='0.01'
											min='0.01'
											value={pendingAmount}
											onChange={(e) => setPendingAmount(e.target.value)}
											className='text-lg h-12 text-right flex-1'
											placeholder='Montant'
											onKeyDown={(e) => {
												if (e.key === 'Enter') {
													e.preventDefault()
													// Si c'est la seule ligne et couvre le total → confirmer direct
													if (
														paymentEntries.length === 0 &&
														round2(Number.parseFloat(pendingAmount) || 0) >=
															totalTtc - 0.005
													) {
														handleConfirm()
													} else {
														handleAddEntry()
													}
												}
											}}
										/>
										{/* Bouton "Ajouter" uniquement si d'autres lignes existent déjà ou si le montant ne couvre pas tout */}
										{(paymentEntries.length > 0 ||
											(pendingAmountNum > 0 &&
												pendingAmountNum < totalTtc - 0.005)) && (
											<Button
												type='button'
												variant='outline'
												className='h-12 px-3'
												onClick={handleAddEntry}
												disabled={pendingAmountNum <= 0}
											>
												<Plus className='h-4 w-4 mr-1' />
												Ajouter
											</Button>
										)}
									</div>

									{/* Monnaie à rendre si espèces */}
									{pendingIsCash && cashChange > 0 && (
										<div className='flex items-center justify-between rounded-lg bg-muted px-3 py-2'>
											<span className='text-sm text-muted-foreground'>
												Monnaie à rendre
											</span>
											<span className='text-xl font-bold text-primary tabular-nums'>
												{cashChange.toFixed(2)} €
											</span>
										</div>
									)}
								</div>
							)}
						</div>
					)}
				</div>

				<DialogFooter className='flex gap-2 sm:justify-between'>
					<div className='flex gap-2'>
						<Button
							variant='outline'
							onClick={onCancel}
							disabled={isProcessing}
						>
							Payer plus tard
						</Button>
						{onPreviewReceipt && (
							<Button
								type='button'
								variant='outline'
								onClick={() => onPreviewReceipt(moyensPourApercu())}
								disabled={isProcessing}
							>
								Aperçu
							</Button>
						)}
					</div>

					<Button onClick={handleConfirm} disabled={!canConfirm}>
						{isProcessing ? (
							<>
								<Loader2 className='h-4 w-4 mr-2 animate-spin' />
								Traitement...
							</>
						) : (
							<>
								<Receipt className='h-4 w-4 mr-2' />
								Confirmer
							</>
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	)
}

// ============================================================================
// PaymentDialogContent — contenu sans wrapper <Dialog>
// Même logique que PaymentDialog, à utiliser dans un DialogContent existant.
// ============================================================================

export interface PaymentDialogContentProps extends PaymentDialogProps {
	title?: string
}

export function PaymentDialogContent({
	totalTtc,
	paymentEntries,
	onPaymentEntriesChange,
	initialMethod,
	isProcessing,
	onCancel,
	onConfirm,
	onPreviewReceipt,
	title,
}: PaymentDialogContentProps) {
	const { activeCompanyId } = useActiveCompany()
	const { paymentMethods, isLoading } = usePaymentMethods(activeCompanyId)
	const { hasOpenSession, isLoading: isLoadingSession } =
		useHasAnyOpenCashSession(activeCompanyId ?? undefined)

	const [pendingMethod, setPendingMethod] =
		React.useState<PaymentMethod | null>(initialMethod ?? null)
	const [pendingAmount, setPendingAmount] = React.useState<string>('')

	// Hors caisse, pas de carte cadeau : le règlement d'une facture ne sait pas
	// encore débiter une carte (lot 1, 09-cartes-cadeaux.md). La proposer ici,
	// ce serait rouvrir le paiement « carte cadeau » que rien ne contrôle.
	const enabledMethods =
		paymentMethods
			?.filter((m) => m.enabled && m.accounting_category !== 'gift_card')
			.sort((a, b) => a.display_order - b.display_order) ?? []

	const paidSoFar = round2(paymentEntries.reduce((sum, e) => sum + e.amount, 0))
	const remaining = round2(totalTtc - paidSoFar)

	const handleSelectMethod = (m: PaymentMethod) => {
		setPendingMethod(m)
		if (pendingAmount === '' || pendingAmount === '0') {
			setPendingAmount(remaining > 0 ? remaining.toFixed(2) : '')
		}
	}

	React.useEffect(() => {
		if (initialMethod && paymentEntries.length === 0) {
			setPendingMethod(initialMethod)
			setPendingAmount(totalTtc.toFixed(2))
		}
	}, [initialMethod, totalTtc, paymentEntries.length])

	const handleAddEntry = () => {
		if (!pendingMethod) return
		const amount = round2(Number.parseFloat(pendingAmount) || 0)
		if (amount <= 0) return
		onPaymentEntriesChange([
			...paymentEntries,
			{ method: pendingMethod, amount },
		])
		const newRemaining = round2(remaining - amount)
		setPendingAmount(newRemaining > 0 ? newRemaining.toFixed(2) : '')
		setPendingMethod(null)
	}

	const handleRemoveEntry = (index: number) => {
		onPaymentEntriesChange(paymentEntries.filter((_, i) => i !== index))
	}

	const pendingIsCash = pendingMethod?.accounting_category === 'cash'
	const pendingAmountNum = round2(Number.parseFloat(pendingAmount) || 0)

	const cashChange = React.useMemo(() => {
		const hasCash =
			pendingIsCash ||
			paymentEntries.some((e) => e.method.accounting_category === 'cash')
		if (!hasCash) return 0
		const totalPaidIfConfirmed = round2(
			paidSoFar +
				(pendingMethod && pendingAmountNum > 0 ? pendingAmountNum : 0),
		)
		return round2(Math.max(0, totalPaidIfConfirmed - totalTtc))
	}, [
		paymentEntries,
		pendingIsCash,
		pendingAmountNum,
		paidSoFar,
		totalTtc,
		pendingMethod,
	])

	const totalIfConfirmed = round2(
		paidSoFar + (pendingMethod && pendingAmountNum > 0 ? pendingAmountNum : 0),
	)
	const canConfirm =
		!isProcessing &&
		hasOpenSession &&
		(paymentEntries.length > 0 || pendingMethod !== null) &&
		totalIfConfirmed >= totalTtc - 0.005

	const handleConfirm = async () => {
		const finalEntries: PaymentEntry[] =
			pendingMethod && pendingAmountNum > 0
				? [
						...paymentEntries,
						{ method: pendingMethod, amount: pendingAmountNum },
					]
				: [...paymentEntries]
		onPaymentEntriesChange(finalEntries)
		await onConfirm(finalEntries)
	}

	const moyensPourApercu = (): PaymentEntry[] =>
		pendingMethod && pendingAmountNum > 0
			? [...paymentEntries, { method: pendingMethod, amount: pendingAmountNum }]
			: [...paymentEntries]

	return (
		<>
			{title && (
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
				</DialogHeader>
			)}

			<div className='space-y-4'>
				{paymentEntries.length > 0 && (
					<div className='space-y-1.5'>
						{paymentEntries.map((entry, i) => {
							const IconComponent =
								iconMap[entry.method.icon || 'Receipt'] || Receipt
							return (
								<div
									key={`entry-${i}-${entry.method.id}`}
									className='flex items-center gap-2 rounded-md border bg-muted px-3 py-2'
								>
									<div
										className='flex h-8 w-8 flex-shrink-0 items-center justify-center rounded'
										style={{
											backgroundColor: entry.method.color || '#f8fafc',
											color: entry.method.text_color || '#475569',
										}}
									>
										<IconComponent className='h-4 w-4' />
									</div>
									<span className='flex-1 text-sm font-medium'>
										{entry.method.name}
									</span>
									<span className='text-sm font-semibold tabular-nums'>
										{entry.amount.toFixed(2)} €
									</span>
									<Button
										type='button'
										variant='ghost'
										size='icon'
										className='h-7 w-7 text-muted-foreground hover:text-destructive'
										onClick={() => handleRemoveEntry(i)}
									>
										<Trash2 className='h-3.5 w-3.5' />
									</Button>
								</div>
							)
						})}
						<div className='flex items-center justify-between rounded-md bg-muted/50 px-3 py-1.5 text-sm'>
							<span className='text-muted-foreground'>
								{remaining > 0.005
									? 'Reste à payer'
									: remaining < -0.005
										? 'Monnaie à rendre'
										: 'Soldé ✓'}
							</span>
							<span
								className={`font-semibold tabular-nums ${
									remaining > 0.005 ? 'text-destructive' : 'text-emerald-600'
								}`}
							>
								{Math.abs(remaining).toFixed(2)} €
							</span>
						</div>
					</div>
				)}

				{(remaining > 0.005 || paymentEntries.length === 0) && (
					<div className='space-y-3'>
						{isLoading ? (
							<div className='flex items-center justify-center py-6'>
								<Loader2 className='h-5 w-5 animate-spin text-muted-foreground' />
							</div>
						) : (
							<div className='grid grid-cols-3 gap-2'>
								{enabledMethods.map((method) => {
									const IconComponent =
										iconMap[method.icon || 'Receipt'] || Receipt
									const isSelected = pendingMethod?.id === method.id
									const isDefaultColor =
										!method.color ||
										method.color === '#f8fafc' ||
										method.color === '#ffffff'
									return (
										<button
											key={method.id}
											type='button'
											onClick={() => handleSelectMethod(method)}
											style={
												isSelected
													? {
															backgroundColor: isDefaultColor
																? 'hsl(var(--primary))'
																: method.color,
															borderColor: isDefaultColor
																? 'hsl(var(--primary))'
																: method.color,
															color: isDefaultColor
																? 'hsl(var(--primary-foreground))'
																: method.text_color ||
																	'hsl(var(--primary-foreground))',
															borderWidth: '2px',
															borderStyle: 'solid',
														}
													: {
															backgroundColor: 'transparent',
															borderColor: 'hsl(var(--border))',
															color: 'hsl(var(--foreground))',
															borderWidth: '1px',
															borderStyle: 'solid',
														}
											}
											className='h-16 w-full flex flex-col items-center justify-center gap-1 rounded-md text-sm font-medium transition-colors cursor-pointer'
										>
											<IconComponent className='h-4 w-4' />
											<span className='text-[11px] leading-tight text-center'>
												{method.name}
											</span>
										</button>
									)
								})}
							</div>
						)}

						{pendingMethod && (
							<div className='space-y-2'>
								<div className='flex gap-2'>
									<Input
										type='number'
										step='0.01'
										min='0.01'
										value={pendingAmount}
										onChange={(e) => setPendingAmount(e.target.value)}
										className='text-lg h-12 text-right flex-1'
										placeholder='Montant'
										onKeyDown={(e) => {
											if (e.key === 'Enter') {
												e.preventDefault()
												if (
													paymentEntries.length === 0 &&
													round2(Number.parseFloat(pendingAmount) || 0) >=
														totalTtc - 0.005
												) {
													handleConfirm()
												} else {
													handleAddEntry()
												}
											}
										}}
									/>
									{(paymentEntries.length > 0 ||
										(pendingAmountNum > 0 &&
											pendingAmountNum < totalTtc - 0.005)) && (
										<Button
											type='button'
											variant='outline'
											className='h-12 px-3'
											onClick={handleAddEntry}
											disabled={pendingAmountNum <= 0}
										>
											<Plus className='h-4 w-4 mr-1' />
											Ajouter
										</Button>
									)}
								</div>
								{pendingIsCash && cashChange > 0 && (
									<div className='flex items-center justify-between rounded-lg bg-muted px-3 py-2'>
										<span className='text-sm text-muted-foreground'>
											Monnaie à rendre
										</span>
										<span className='text-xl font-bold text-primary tabular-nums'>
											{cashChange.toFixed(2)} €
										</span>
									</div>
								)}
							</div>
						)}
					</div>
				)}
			</div>

			{!isLoadingSession && !hasOpenSession && (
				<div className='flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900 p-3 text-sm text-amber-800 dark:text-amber-400'>
					<AlertTriangle className='h-4 w-4 mt-0.5 shrink-0' />
					<span>
						Aucune session de caisse n'est ouverte. Ouvrez une session pour
						pouvoir enregistrer ce paiement, ou choisissez « Payer plus tard ».
					</span>
				</div>
			)}

			<DialogFooter className='flex gap-2 sm:justify-between'>
				<div className='flex gap-2'>
					<Button variant='outline' onClick={onCancel} disabled={isProcessing}>
						Payer plus tard
					</Button>
					{onPreviewReceipt && (
						<Button
							type='button'
							variant='outline'
							onClick={() => onPreviewReceipt(moyensPourApercu())}
							disabled={isProcessing}
						>
							Aperçu
						</Button>
					)}
				</div>
				<Button onClick={handleConfirm} disabled={!canConfirm}>
					{isProcessing ? (
						<>
							<Loader2 className='h-4 w-4 mr-2 animate-spin' />
							Traitement...
						</>
					) : (
						<>
							<Receipt className='h-4 w-4 mr-2' />
							Confirmer
						</>
					)}
				</Button>
			</DialogFooter>
		</>
	)
}
