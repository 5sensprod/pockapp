// frontend/modules/cash/CashTerminalPage.tsx
import { useParams } from '@tanstack/react-router'
import {
	Gift,
	Loader2,
	Monitor,
	Package,
	ShoppingCart,
	Vault,
} from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import { releaseControl, takeControl, useDisplay } from '@/lib/pos/display'
import { openReceiptPreviewWindow } from '@/lib/pos/posPreview'
import { openCashDrawer, printReceipt } from '@/lib/pos/posPrint'
import { loadPosPrinterSettings } from '@/lib/pos/printerSettings'
import { useScanner } from '@/lib/pos/scanner'
import { useCustomerDisplay } from '@/lib/pos/useCustomerDisplay'
import {
	getOrCreateDefaultCustomer,
	useActiveCashSession,
	useFondsDuJour,
	useOpenCashSession,
	useZReportList,
} from '@/lib/queries/cash'
import {
	type CatalogProductShape,
	useCatalogProductSearch,
} from '@/lib/queries/catalog-products'
import { type Company, getLogoUrl, useCompany } from '@/lib/queries/companies'
import { fetchAsDataUrl } from '@/lib/queries/logoToDataUrl'
import { cartItemToPosItem, useCreatePosTicket } from '@/lib/queries/pos'
import { recordSale } from '@/lib/queries/stock-adjust'
import { useStockSync } from '@/lib/sync/stock-sync'
import { usePocketBase } from '@/lib/use-pocketbase'
import { useAuth } from '@/modules/auth/AuthProvider'
import { CreateProductDialog } from '@/modules/cash/CreateProductDialog'
import { CashModuleShell } from './CashModuleShell'
import { OpenSessionDialog } from './components/sessions/OpenSessionDialog'
import { VendreCarteCadeauDialog } from './components/terminal/gift-card/VendreCarteCadeauDialog'

import { useOpenCashDrawerMutation } from '@/lib/pos/printerQueries'
import {
	CartPanel,
	PaymentDialog,
	type PaymentEntry,
	type PaymentMethod,
	type PaymentStep,
	type PosProduct,
	ProductsPanel,
	SuccessView,
	getEffectiveUnitTtc,
	getLineTotalTtc,
	getMainPaymentMethodCode,
	paymentEntriesToApiPayload,
	useBarcodeScanner,
	useCartCalculations,
	useCartManager,
} from './components/terminal'

// Bouton tiroir — isolé pour éviter re-render du terminal entier
function TerminalDrawerButton() {
	const openDrawer = useOpenCashDrawerMutation()
	return (
		<button
			type='button'
			onClick={() => openDrawer.mutate()}
			disabled={openDrawer.isPending}
			className='inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-xs font-medium
				border border-border/50 text-foreground hover:bg-muted/30 hover:border-border
				disabled:opacity-40 disabled:cursor-not-allowed transition-all'
		>
			{openDrawer.isPending ? (
				<Loader2 className='h-3 w-3 animate-spin' />
			) : (
				<Vault className='h-3 w-3' />
			)}
			Ouvrir tiroir
		</button>
	)
}

export function CashTerminalPage() {
	const { cashRegisterId } = useParams({
		from: '/cash/terminal/$cashRegisterId/',
	})
	const { activeCompanyId } = useActiveCompany()
	const { user } = useAuth()
	const pb = usePocketBase()

	const [productSearch, setProductSearch] = React.useState('')
	const [cartDiscountMode, setCartDiscountMode] = React.useState<
		'percent' | 'amount'
	>('percent')
	const [cartDiscountValue, setCartDiscountValue] = React.useState(0)
	const [cartDiscountRaw, setCartDiscountRaw] = React.useState('')
	const [paymentStep, setPaymentStep] = React.useState<PaymentStep>('cart')
	const [paymentEntries, setPaymentEntries] = React.useState<PaymentEntry[]>([])
	const [initialPaymentMethod, setInitialPaymentMethod] =
		React.useState<PaymentMethod | null>(null)
	const [isProcessing, setIsProcessing] = React.useState(false)
	const [editingLineId, setEditingLineId] = React.useState<string | null>(null)
	const [showCreateProductDialog, setShowCreateProductDialog] =
		React.useState(false)
	const [productNotFoundBarcode, setProductNotFoundBarcode] = React.useState('')
	const [productInitialName, setProductInitialName] = React.useState('')
	// ── Onglet mobile — AU NIVEAU RACINE (règle des hooks React) ──────────────
	const [mobileTab, setMobileTab] = React.useState<
		'products' | 'cart' | 'payment'
	>('products')

	const searchInputRef = React.useRef<HTMLInputElement>(null)

	const { data: activeSession, isLoading: isSessionLoading } =
		useActiveCashSession(cashRegisterId)

	// ── Le rituel du matin (E-5, 29 août 2026) ───────────────────────────────
	//
	// Tant que la journée n'a pas commencé, le terminal n'affiche pas les
	// produits : il affiche le dernier Z et un bouton. Le fonds proposé est le
	// tiroir de la veille au soir — calculé, jamais ressaisi
	// (backend/reports/fonds_reporte.go).
	const isSessionOpen = activeSession?.status === 'open'
	const { data: zReports } = useZReportList(cashRegisterId, { limit: 1 })
	const { data: fondsDuJour } = useFondsDuJour(activeCompanyId ?? undefined)
	const openSession = useOpenCashSession()
	const [showOuvertureDialog, setShowOuvertureDialog] = React.useState(false)
	// Vente d'une carte cadeau : hors panier, hors ticket (09-cartes-cadeaux.md).
	const [showVenteCarte, setShowVenteCarte] = React.useState(false)

	const dernierZ = zReports?.[0] ?? null

	const handleCommencerLaJournee = React.useCallback(
		async (openingFloat: number) => {
			if (!activeCompanyId) {
				toast.error('Entreprise manquante')
				return
			}
			try {
				await openSession.mutateAsync({
					ownerCompanyId: activeCompanyId,
					cashRegisterId,
					openingFloat,
					openedBy: user?.id,
				})
			} catch (error) {
				// Le message vient du serveur et il est explicite — « la journée
				// du 31 août est clôturée par Z-2026-000066 ». Sans ce toast,
				// le refus était MUET et le bouton paraissait mort.
				toast.error(
					error instanceof Error
						? error.message
						: "Impossible d'ouvrir la journée",
				)
				throw error
			}
			setShowOuvertureDialog(false)
			toast.success('Journée ouverte')
		},
		[activeCompanyId, cashRegisterId, openSession, user?.id],
	)

	// Le catalogue vient de PocketBase depuis le 19 août 2026 (front E) : plus
	// de connexion à attendre pour encaisser, et la recherche part au serveur —
	// code-barres, référence ou nom, les trois sont interrogés.
	const { items: catalogItems } = useCatalogProductSearch({
		companyId: activeCompanyId ?? undefined,
		term: productSearch,
		// Un produit né en caisse est un brouillon (`CreateProductDialog`) : il doit
		// rester trouvable au scan et à la recherche tant qu'il n'est pas publié.
		inclureBrouillons: true,
	})

	// L'image est résolue ICI, une fois : la grille et le panier reçoivent une
	// URL, jamais un nom de fichier.
	const products: PosProduct[] = React.useMemo(
		() =>
			catalogItems.map((p: CatalogProductShape) => ({
				id: p.id,
				name: p.name,
				designation: p.designation ?? null,
				sku: p.sku ?? null,
				barcode: p.barcode ?? null,
				price_ttc: p.price_ttc ?? null,
				promo_price_ttc: p.promo_price_ttc ?? null,
				sale_state: p.sale_state ?? null,
				promo_start: p.promo_start ?? null,
				promo_end: p.promo_end ?? null,
				stock_b: p.stock_b ?? null,
				stock_b_price_ttc: p.stock_b_price_ttc ?? null,
				stock: p.stock ?? null,
				tax_rate: p.tax_rate ?? null,
				imageUrl: p.image ? pb.files.getUrl(p, p.image) : null,
			})),
		[catalogItems, pb],
	)

	const createPosTicket = useCreatePosTicket()

	const { data: activeCompany } = useCompany(activeCompanyId ?? undefined)

	const getCompanyLogoBase64 = React.useCallback(async (): Promise<
		string | undefined
	> => {
		if (!activeCompany) return undefined
		const url = getLogoUrl(pb, activeCompany as Company)
		if (!url) return undefined
		return await fetchAsDataUrl(url)
	}, [activeCompany, pb])

	const { hasControl } = useDisplay()

	React.useEffect(() => {
		takeControl().catch(() => {
			toast.warning('Affichage client contrôlé par un autre appareil')
		})
		return () => {
			releaseControl().catch(() => {})
		}
	}, [])

	const cartManager = useCartManager(cashRegisterId)
	// Le stock vendu part vers le site par un toast, après l'encaissement.
	const { proposerApresMouvement } = useStockSync()
	const { subtotalTtc, totalTtc, totalVat, discountAmount, vatBreakdown } =
		useCartCalculations({
			cart: cartManager.cart,
			cartDiscountMode,
			cartDiscountValue,
		})

	const amountReceived = React.useMemo(() => {
		const cashEntry = paymentEntries.find(
			(e) => e.method.accounting_category === 'cash',
		)
		return cashEntry ? cashEntry.amount.toFixed(2) : ''
	}, [paymentEntries])

	const selectedPaymentMethod: PaymentMethod | null =
		paymentEntries[0]?.method ?? initialPaymentMethod ?? null

	const change = React.useMemo(() => {
		const received = Number.parseFloat(amountReceived) || 0
		return received - totalTtc
	}, [amountReceived, totalTtc])

	const displayPhase = React.useMemo(() => {
		if (paymentStep === 'success') return 'success'
		if (paymentStep === 'payment') {
			if (change > 0) return 'change'
			return 'payment'
		}
		if (cartManager.lastAddedItem) return 'item'
		if (cartManager.cart.length > 0) return 'total'
		return 'idle'
	}, [paymentStep, change, cartManager.lastAddedItem, cartManager.cart.length])

	useCustomerDisplay({
		total: totalTtc,
		itemCount: cartManager.cart.length,
		currentItem: cartManager.lastAddedItem,
		paymentMethod: selectedPaymentMethod?.name,
		received: Number.parseFloat(amountReceived) || undefined,
		change: change > 0 ? change : undefined,
		phase: displayPhase,
		enabled: hasControl,
	})

	const recentScansRef = React.useRef<Map<string, number>>(new Map())

	const isDuplicateScan = React.useCallback((barcode: string): boolean => {
		const now = Date.now()
		const lastScanTime = recentScansRef.current.get(barcode)
		if (lastScanTime && now - lastScanTime < 2000) return true
		recentScansRef.current.set(barcode, now)
		return false
	}, [])

	const handleBarcodeScan = React.useCallback(
		(barcode: string, source: 'hid' | 'websocket' = 'hid') => {
			console.log(`[POS] Scan reçu (${source}):`, barcode)
			if (isDuplicateScan(barcode)) return
			setProductSearch(barcode)
		},
		[isDuplicateScan],
	)

	useBarcodeScanner({
		enabled: paymentStep === 'cart',
		onScan: (barcode) => handleBarcodeScan(barcode, 'hid'),
	})

	useScanner((barcode) => {
		if (paymentStep === 'cart') handleBarcodeScan(barcode, 'websocket')
	})

	React.useEffect(() => {
		if (paymentStep === 'cart' && searchInputRef.current) {
			searchInputRef.current.focus()
		}
	}, [paymentStep])

	const lastAutoAddRef = React.useRef<string | null>(null)

	React.useEffect(() => {
		if (
			products.length === 1 &&
			productSearch.length > 2 &&
			lastAutoAddRef.current !== productSearch
		) {
			const product = products[0]
			const isExactMatch =
				product.barcode === productSearch || product.sku === productSearch
			if (isExactMatch) {
				lastAutoAddRef.current = productSearch
				cartManager.addToCart(product)
				setProductSearch('')
				setTimeout(() => {
					searchInputRef.current?.focus()
				}, 0)
			}
		}
	}, [products, productSearch, cartManager])

	React.useEffect(() => {
		if (!productSearch) lastAutoAddRef.current = null
	}, [productSearch])

	const handleProductCreated = React.useCallback(
		(product: CatalogProductShape) => {
			// Le produit sort de PocketBase : le panier attend une ligne déjà
			// résolue, image comprise.
			cartManager.addToCart({
				id: product.id,
				name: product.name,
				designation: product.designation ?? null,
				sku: product.sku ?? null,
				barcode: product.barcode ?? null,
				price_ttc: product.price_ttc ?? null,
				promo_price_ttc: product.promo_price_ttc ?? null,
				sale_state: product.sale_state ?? null,
				promo_start: product.promo_start ?? null,
				promo_end: product.promo_end ?? null,
				stock_b: product.stock_b ?? null,
				stock_b_price_ttc: product.stock_b_price_ttc ?? null,
				stock: product.stock ?? null,
				tax_rate: product.tax_rate ?? null,
				imageUrl: product.image
					? pb.files.getUrl(product, product.image)
					: null,
			})
			toast.success(`${product.name} ajouté au panier`)
			setTimeout(() => {
				searchInputRef.current?.focus()
			}, 100)
		},
		[cartManager, pb],
	)

	const handleCreateProductClick = React.useCallback(() => {
		if (productSearch.trim()) {
			const isBarcode = /^\d{8,}$/.test(productSearch.trim())
			if (isBarcode) {
				setProductNotFoundBarcode(productSearch.trim())
				setProductInitialName('')
			} else {
				setProductInitialName(productSearch.trim())
				setProductNotFoundBarcode('')
			}
		} else {
			setProductInitialName('')
			setProductNotFoundBarcode('')
		}
		setShowCreateProductDialog(true)
		setProductSearch('')
	}, [productSearch])

	// Plafond de remise actif : la remise globale est remise à zéro, y compris
	// celle d'un panier repris de l'attente.
	const remiseGlobaleInterdite = cartManager.plafond !== null
	React.useEffect(() => {
		if (!remiseGlobaleInterdite) return
		setCartDiscountValue(0)
		setCartDiscountRaw('')
	}, [remiseGlobaleInterdite])

	const handleChangeCartDiscount = React.useCallback(
		(raw: string) => {
			setCartDiscountRaw(raw)
			if (raw.trim() === '') {
				setCartDiscountValue(0)
				return
			}
			const normalized = raw.replace(',', '.')
			const v = Number.parseFloat(normalized)
			if (Number.isNaN(v)) return
			if (cartDiscountMode === 'percent') {
				setCartDiscountValue(Math.max(0, Math.min(100, v)))
			} else {
				setCartDiscountValue(Math.max(0, v))
			}
		},
		[cartDiscountMode],
	)

	const handlePaymentClick = React.useCallback(
		(method: PaymentMethod) => {
			if (cartManager.cart.length === 0) {
				toast.error('Le panier est vide')
				return
			}
			setInitialPaymentMethod(method)
			setPaymentEntries([])
			setPaymentStep('payment')
		},
		[cartManager.cart.length],
	)

	const clearAll = React.useCallback(() => {
		cartManager.clearCartAndStore()
		setCartDiscountMode('percent')
		setCartDiscountValue(0)
		setCartDiscountRaw('')
		setPaymentStep('cart')
		setPaymentEntries([])
		setInitialPaymentMethod(null)
		setEditingLineId(null)
	}, [cartManager])

	const buildReceiptPayload = React.useCallback(
		async (args: {
			invoiceNumber: string
			dateLabel: string
			totalTtcValue: number
			taxAmountValue: number
			totalSavingsValue?: number
			/** Les moyens RÉELLEMENT encaissés. La fenêtre de paiement les passe à
			 * `handleConfirmPayment` sans remplir `paymentEntries` : relire l'état
			 * imprimait « Autre » (carte cadeau, 12 décembre 2026). */
			entries?: PaymentEntry[]
		}) => {
			const moyens = args.entries ?? paymentEntries
			const especes = moyens.filter(
				(e) => e.method.accounting_category === 'cash',
			)
			const recuEspeces = especes.reduce((s, e) => s + e.amount, 0)
			const horsEspeces = moyens
				.filter((e) => e.method.accounting_category !== 'cash')
				.reduce((s, e) => s + e.amount, 0)
			const monnaie = args.entries
				? Math.max(0, recuEspeces - (args.totalTtcValue - horsEspeces))
				: change
			const lineDiscountsTotalTtc = cartManager.cart.reduce((sum, item) => {
				const baseTtc = item.unitPrice * item.quantity
				const effectiveTtc = getLineTotalTtc(item)
				return sum + (baseTtc - effectiveTtc)
			}, 0)
			const cartDiscountAmount = discountAmount
			const grandSubtotal = subtotalTtc + lineDiscountsTotalTtc
			const companyLogoBase64 = await getCompanyLogoBase64().catch(
				() => undefined,
			)

			return {
				companyLogoBase64,
				invoiceNumber: args.invoiceNumber,
				dateLabel: args.dateLabel,
				sellerName: user?.name || user?.username || '',
				items: cartManager.cart.map((it) => {
					const displayMode = it.displayMode || 'name'
					let displayName = it.name
					if (displayMode === 'designation')
						displayName = it.designation || it.name
					else if (displayMode === 'sku') displayName = it.sku || it.name
					// Même mention que la ligne enregistrée (`cartItemToPosItem`) : le
					// reçu remis au client ne doit pas taire une unité Stock B.
					if (it.stockCounter === 'stock_b')
						displayName = `${displayName} (Stock B)`
					const hasDiscount = it.lineDiscountValue && it.lineDiscountValue > 0
					const baseUnitTtc = it.unitPrice
					const effectiveUnitTtc = getEffectiveUnitTtc(it)
					let discountText = null
					if (hasDiscount) {
						if (it.lineDiscountMode === 'percent')
							discountText = `-${it.lineDiscountValue}%`
						else {
							const discount = baseUnitTtc - effectiveUnitTtc
							discountText = `-${discount.toFixed(2)}€`
						}
					}
					return {
						name: displayName,
						qty: it.quantity,
						unitTtc: effectiveUnitTtc,
						totalTtc: getLineTotalTtc(it),
						tvaRate: it.tvaRate,
						hasDiscount,
						baseUnitTtc: hasDiscount ? baseUnitTtc : undefined,
						discountText,
					}
				}),
				grandSubtotal,
				lineDiscountsTotal:
					lineDiscountsTotalTtc > 0 ? lineDiscountsTotalTtc : undefined,
				subtotalTtc,
				discountAmount: cartDiscountAmount > 0 ? cartDiscountAmount : undefined,
				discountPercent:
					cartDiscountMode === 'percent' && cartDiscountValue > 0
						? cartDiscountValue
						: undefined,
				totalTtc: args.totalTtcValue,
				taxAmount: args.taxAmountValue,
				totalSavings:
					(args.totalSavingsValue ?? 0) > 0
						? args.totalSavingsValue
						: undefined,
				paymentMethod:
					moyens.length > 0
						? moyens.map((e) => e.method.name).join(' + ')
						: 'Autre',
				received: especes.length > 0 ? recuEspeces : undefined,
				change: especes.length > 0 ? monnaie : undefined,
				vatBreakdown: vatBreakdown.map((vb) => ({
					rate: vb.rate,
					baseHt: vb.base_ht,
					vat: vb.vat,
					totalTtc: vb.total_ttc,
				})),
			}
		},
		[
			cartDiscountMode,
			cartDiscountValue,
			cartManager.cart,
			change,
			discountAmount,
			getCompanyLogoBase64,
			paymentEntries,
			subtotalTtc,
			user,
			vatBreakdown,
		],
	)

	const handleConfirmPayment = React.useCallback(
		async (finalEntries?: PaymentEntry[]) => {
			if (!activeCompanyId) {
				toast.error('Entreprise manquante')
				return
			}
			const entries = finalEntries ?? paymentEntries
			if (entries.length === 0) {
				toast.error('Aucun moyen de paiement sélectionné')
				return
			}
			const totalPaid = entries.reduce((sum, e) => sum + e.amount, 0)
			if (totalPaid < totalTtc - 0.005) {
				toast.error('Paiements insuffisants')
				return
			}

			const printerSettings = loadPosPrinterSettings()
			setIsProcessing(true)
			try {
				const defaultCustomerId = await getOrCreateDefaultCustomer(
					pb,
					activeCompanyId,
				)
				const apiPayments = paymentEntriesToApiPayload(entries)
				const mainMethodCode = getMainPaymentMethodCode(entries)
				const cashEntry = entries.find(
					(e) => e.method.accounting_category === 'cash',
				)

				const result = await createPosTicket.mutateAsync({
					owner_company: activeCompanyId,
					cash_register: cashRegisterId,
					// Facultatif depuis le 29 août 2026 : sans session connue, le
					// backend ouvre — ou retrouve — celle du jour (E-1).
					session_id: activeSession?.id,
					customer_id: defaultCustomerId,
					items: cartManager.cart.map(cartItemToPosItem),
					payment_method: mainMethodCode,
					payment_method_label:
						entries.length > 1
							? entries.map((e) => e.method.name).join(' + ')
							: entries[0]?.method.type === 'custom'
								? entries[0].method.name
								: undefined,
					amount_paid: cashEntry ? cashEntry.amount : undefined,
					payments: apiPayments,
					cart_discount_mode:
						cartDiscountValue > 0 ? cartDiscountMode : undefined,
					cart_discount_value:
						cartDiscountValue > 0 ? cartDiscountValue : undefined,
				})

				const ticket = result.ticket
				const backendTotals = result.totals
				try {
					await recordSale(
						pb,
						cartManager.cart.map((item) => ({
							productId: item.productId,
							productName: item.name ?? '',
							productSku: item.sku ?? '',
							quantity: item.quantity,
							// Une ligne Stock B décrémente le compteur B, pas le neuf.
							counter: item.stockCounter ?? 'stock',
						})),
						{ sourceId: ticket.number },
					)
				} catch (stockError) {
					toast.warning(
						'Vente enregistrée mais erreur de synchronisation du stock',
					)
				}

				// Le site, lui, affiche encore l'ancien stock. La question se pose
				// dans un toast qui attend — jamais une modale : la caisse doit
				// rester utilisable, et le client suivant peut déjà être là.
				// **Sans `await`** : l'encaissement n'attend pas une réponse du site.
				void proposerApresMouvement(
					cartManager.cart.map((item) => ({
						productId: item.productId,
						productName: item.name ?? '',
					})),
					{ reference: ticket.number },
				)

				if (printerSettings.enabled && printerSettings.printerName) {
					if (printerSettings.autoPrint) {
						const receiptPayload = await buildReceiptPayload({
							invoiceNumber: ticket.number,
							dateLabel: new Date().toLocaleString('fr-FR'),
							totalTtcValue: backendTotals.total_ttc,
							taxAmountValue: backendTotals.total_tva,
							totalSavingsValue:
								backendTotals.line_discounts_ttc +
								backendTotals.cart_discount_ttc,
							entries,
						})
						await printReceipt({
							printerName: printerSettings.printerName,
							width: printerSettings.width,
							companyId: activeCompanyId,
							receipt: receiptPayload,
						})
					}
					// Tiroir-caisse — ouverture auto si activé (tous moyens de paiement)
					if (printerSettings.autoOpenDrawer) {
						await openCashDrawer({
							printerName: printerSettings.printerName,
							width: printerSettings.width,
						})
					}
				}

				toast.success(`Ticket ${ticket.number} créé`)
				setPaymentStep('success')
				setTimeout(() => clearAll(), 500)
			} catch (error: any) {
				toast.error(error.message || 'Erreur lors de la création du ticket')
			} finally {
				setIsProcessing(false)
			}
		},
		[
			activeCompanyId,
			activeSession,
			buildReceiptPayload,
			cartDiscountMode,
			cartDiscountValue,
			cartManager.cart,
			cashRegisterId,
			clearAll,
			createPosTicket,
			paymentEntries,
			pb,
			proposerApresMouvement,
			totalTtc,
		],
	)

	// ── Early returns APRÈS tous les hooks ────────────────────────────────────
	if (isSessionLoading) {
		return (
			<CashModuleShell
				forcedRegisterId={cashRegisterId}
				pageTitle='Terminal'
				pageIcon={Monitor}
			>
				<div className='flex flex-1 items-center justify-center py-24'>
					<Loader2 className='h-8 w-8 animate-spin text-muted-foreground' />
				</div>
			</CashModuleShell>
		)
	}

	// ── La journée n'a pas commencé ──────────────────────────────────────────
	//
	// Le geste du matin est explicite — décision du propriétaire, 29 août 2026 —
	// mais il ne demande AUCUNE saisie de mémoire : le fonds est proposé.
	if (!isSessionOpen) {
		return (
			<CashModuleShell
				forcedRegisterId={cashRegisterId}
				pageTitle='Terminal'
				pageIcon={Monitor}
			>
				<div className='flex flex-1 flex-col items-center justify-center gap-6 py-24'>
					<div className='text-center space-y-2'>
						<h2 className='text-xl font-semibold'>
							La journée n'a pas commencé
						</h2>
						{dernierZ ? (
							<p className='text-sm text-muted-foreground'>
								Dernière clôture :{' '}
								<span className='font-medium text-foreground'>
									{dernierZ.number}
								</span>{' '}
								du{' '}
								{new Date(dernierZ.date).toLocaleDateString('fr-FR', {
									day: '2-digit',
									month: 'long',
									year: 'numeric',
								})}
							</p>
						) : (
							<p className='text-sm text-muted-foreground'>
								Aucun rapport Z n'a encore été émis sur cette caisse.
							</p>
						)}
						{fondsDuJour && (
							<p className='text-sm text-muted-foreground'>
								Tiroir de la veille au soir :{' '}
								<span className='font-medium text-foreground'>
									{fondsDuJour.fonds.toFixed(2)} €
								</span>
							</p>
						)}
					</div>

					<Button size='lg' onClick={() => setShowOuvertureDialog(true)}>
						Commencer la journée
					</Button>
				</div>

				<OpenSessionDialog
					open={showOuvertureDialog}
					onOpenChange={setShowOuvertureDialog}
					onSubmit={handleCommencerLaJournee}
					lastKnownFloat={fondsDuJour?.fonds ?? null}
					origineDuFonds={fondsDuJour ?? null}
					lastClosedAtLabel={
						dernierZ
							? new Date(dernierZ.date).toLocaleDateString('fr-FR')
							: null
					}
					isSubmitting={openSession.isPending}
				/>
			</CashModuleShell>
		)
	}

	if (paymentStep === 'payment') {
		return (
			<PaymentDialog
				totalTtc={totalTtc}
				paymentEntries={paymentEntries}
				onPaymentEntriesChange={setPaymentEntries}
				initialMethod={initialPaymentMethod}
				isProcessing={isProcessing}
				onCancel={() => setPaymentStep('cart')}
				onConfirm={handleConfirmPayment}
				onPreviewReceipt={async (moyens) => {
					try {
						if (!activeCompanyId) throw new Error('Entreprise manquante')
						const printerSettings = loadPosPrinterSettings()
						const width = (printerSettings.width === 80 ? 80 : 58) as 58 | 80
						const previewReceipt = await buildReceiptPayload({
							invoiceNumber: 'PREVIEW',
							dateLabel: new Date().toLocaleString('fr-FR'),
							totalTtcValue: totalTtc,
							taxAmountValue: totalVat,
							totalSavingsValue: undefined,
							entries: moyens,
						})
						await openReceiptPreviewWindow({
							width,
							companyId: activeCompanyId,
							receipt: previewReceipt,
						})
					} catch (e: any) {
						toast.error(e?.message || "Impossible d'afficher l'aperçu")
					}
				}}
			/>
		)
	}

	if (paymentStep === 'success') {
		return <SuccessView onNewSale={clearAll} />
	}

	// ── paymentStep === 'cart' — rendu principal ───────────────────────────────
	const headerRight = (
		<div className='flex items-center gap-2'>
			{/* Le voyant annonçait la connexion à AppPos. Le catalogue est
			    désormais local : il n'y a plus de lien réseau à surveiller pour
			    encaisser, et un voyant toujours vert ne dirait rien. */}
			<div className='flex items-center gap-1.5 text-xs text-muted-foreground'>
				<span className='h-2 w-2 rounded-full bg-emerald-500 shrink-0' />
				<span className='hidden tablet:inline'>Catalogue local</span>
			</div>
			<Button
				variant='outline'
				size='sm'
				onClick={() => setShowVenteCarte(true)}
				title='Vendre une carte cadeau'
			>
				<Gift className='h-4 w-4 tablet:mr-1.5' />
				<span className='hidden tablet:inline'>Carte cadeau</span>
			</Button>
			<VendreCarteCadeauDialog
				open={showVenteCarte}
				onOpenChange={setShowVenteCarte}
				cashRegisterId={cashRegisterId}
				sessionId={activeSession?.id}
			/>
			<TerminalDrawerButton />
		</div>
	)

	const cartProps = {
		cart: cartManager.cart,
		onParkCart: () => cartManager.parkCart(),
		onClearCart: clearAll,
		onUpdateQuantity: cartManager.updateQuantity,
		subtotalTtc,
		totalVat,
		totalTtc,
		vatBreakdown,
		cartDiscountMode,
		cartDiscountRaw,
		discountAmount,
		onCartDiscountModeChange: setCartDiscountMode,
		onCartDiscountChange: handleChangeCartDiscount,
		// Un vendeur au plafond de remise ne fait pas de remise globale
		// (backend/remise/plafond.go la refuse).
		cartDiscountLocked: cartManager.plafond !== null,
		plancherDe: cartManager.plancherDe,
		plafond: cartManager.plafond,
		onPaymentClick: handlePaymentClick,
		getEffectiveUnitTtc,
		getLineTotalTtc,
		setLineDiscountMode: cartManager.setLineDiscountMode,
		setLineDiscountValue: cartManager.setLineDiscountValue,
		clearLineDiscount: (id: string) => {
			cartManager.setLineDiscountMode(id, 'percent')
			cartManager.setLineDiscountValue(id, '')
		},
		toggleItemDisplayMode: cartManager.toggleItemDisplayMode,
		setItemStockCounter: cartManager.setItemStockCounter,
		editingLineId,
		setEditingLineId,
		setUnitPrice: cartManager.setUnitPrice,
		clearUnitPrice: cartManager.clearUnitPrice,
	}

	const productsPanel = (
		<ProductsPanel
			productSearch={productSearch}
			onProductSearchChange={setProductSearch}
			searchInputRef={searchInputRef}
			products={products}
			onAddToCart={(p) => {
				cartManager.addToCart(p)
				setMobileTab('cart')
			}}
			onCreateProductClick={handleCreateProductClick}
		/>
	)

	const parkedCartsBar = cartManager.parkedCarts.length > 0 && (
		<div className='rounded-lg border bg-card p-3 shrink-0'>
			<div className='mb-2 text-sm font-medium'>
				Paniers en attente ({cartManager.parkedCarts.length})
			</div>
			<div className='flex flex-wrap gap-2'>
				{cartManager.parkedCarts.map((parked) => (
					<button
						key={parked.id}
						type='button'
						onClick={() => cartManager.unparkCart(parked.id)}
						className='rounded bg-primary px-3 py-1.5 text-xs text-primary-foreground hover:bg-primary/90'
					>
						{parked.items.length} article{parked.items.length > 1 ? 's' : ''}
						<span className='ml-2 opacity-70'>
							{new Date(parked.parkedAt).toLocaleTimeString('fr-FR', {
								hour: '2-digit',
								minute: '2-digit',
							})}
						</span>
					</button>
				))}
			</div>
		</div>
	)

	return (
		<CashModuleShell
			forcedRegisterId={cashRegisterId}
			pageTitle='Terminal'
			pageIcon={Monitor}
			headerRight={headerRight}
		>
			{/* ── DESKTOP : layout côte à côte ──────────────────────── */}
			<div className='hidden desktop:block container mx-auto px-6 py-2'>
				<main
					className='flex gap-4'
					style={{
						height: 'calc(100vh - var(--header-h) - var(--subheader-h) - 2rem)',
					}}
				>
					{/* ProductsPanel — prend l'espace restant, scroll interne */}
					<section
						className='flex flex-col gap-3 min-w-0 overflow-hidden'
						style={{ flex: '1 1 0' }}
					>
						{productsPanel}
					</section>
					{/* CartPanel — largeur fixe plus généreuse, hauteur complète */}
					<aside
						className='flex flex-col gap-3 shrink-0 overflow-hidden'
						style={{ width: '460px' }}
					>
						{parkedCartsBar}
						<CartPanel {...cartProps} />
					</aside>
				</main>
			</div>

			{/* ── MOBILE : 2 onglets ────────────────────────────────── */}
			<div className='desktop:hidden flex flex-col h-full'>
				{/* Barre d'onglets sticky en haut */}
				<div className='shrink-0 border-b bg-background/95 backdrop-blur-sm sticky top-subheader z-30'>
					<div className='grid grid-cols-2'>
						<button
							type='button'
							onClick={() => setMobileTab('products')}
							className={`flex flex-col items-center justify-center gap-1 py-3 text-xs font-medium transition-colors ${
								mobileTab === 'products'
									? 'text-primary border-b-2 border-primary'
									: 'text-muted-foreground'
							}`}
						>
							<Package className='h-5 w-5' />
							Produits
						</button>

						<button
							type='button'
							onClick={() => setMobileTab('cart')}
							className={`relative flex flex-col items-center justify-center gap-1 py-3 text-xs font-medium transition-colors ${
								mobileTab === 'cart'
									? 'text-primary border-b-2 border-primary'
									: 'text-muted-foreground'
							}`}
						>
							<div className='relative'>
								<ShoppingCart className='h-5 w-5' />
								{cartManager.cart.length > 0 && (
									<span className='absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-primary text-[10px] font-bold text-primary-foreground flex items-center justify-center'>
										{cartManager.cart.length > 9
											? '9+'
											: cartManager.cart.length}
									</span>
								)}
							</div>
							Panier
						</button>
					</div>
				</div>

				{/* Contenu de l'onglet actif */}
				<div className='flex-1 overflow-auto p-3'>
					{mobileTab === 'products' && (
						<div className='h-full flex flex-col gap-3'>{productsPanel}</div>
					)}
					{mobileTab === 'cart' && (
						<div className='h-full flex flex-col gap-3'>
							{parkedCartsBar}
							<CartPanel {...cartProps} />
						</div>
					)}
				</div>
			</div>

			<CreateProductDialog
				open={showCreateProductDialog}
				onOpenChange={setShowCreateProductDialog}
				initialBarcode={productNotFoundBarcode}
				initialName={productInitialName}
				onProductCreated={handleProductCreated}
			/>
		</CashModuleShell>
	)
}
