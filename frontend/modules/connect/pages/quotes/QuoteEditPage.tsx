// frontend/modules/connect/components/QuoteEditPage.tsx
// ✅ Synchronisé avec InvoiceEditPage : remises, ventilation TVA, design et UX
// ✅ FIX: Les inputs décimaux acceptent maintenant le point ET la virgule
//    Utilise des états "raw" (string) séparés pour l'affichage, comme CashTerminalPage

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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
	TableFooter,
	TableHead,
	TableHeader,
	TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import type { CustomersResponse } from '@/lib/pocketbase-types'
import { useBrands } from '@/lib/queries/brands'
import {
	type CatalogProductShape,
	useCatalogProductSearch,
} from '@/lib/queries/catalog-products'
import {
	briderLigneDocument,
	prixDeReference,
	prixPlancher,
} from '@/lib/pricing/plafond-remise'
import { remiseInitialeDeLigne } from '@/lib/pricing/promo-price'
import { usePlafondRemise } from '@/lib/pricing/use-plafond-remise'
import { usePrixFiches } from '@/lib/pricing/use-prix-fiches'
import { useJourServeur } from '@/lib/pricing/use-jour-serveur'
import { useCreateCustomer, useCustomers } from '@/lib/queries/customers'
import { useQuote, useUpdateQuote } from '@/lib/queries/quotes'
import type { InvoiceItem, QuoteStatus } from '@/lib/types/invoice.types'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import {
	ArrowLeft,
	ChevronsUpDown,
	FileText,
	Loader2,
	Minus,
	Plus,
	Search,
	Trash2,
	UserPlus,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { CustomerDialog } from '../../features/customers/CustomerDialog'
import { getUnitPriceTtcBeforeDiscount } from '../../utils/formatters'
import { AjoutRapideProduit } from '@/modules/connect/components/AjoutRapideProduit'

// =====================
// TYPES + HELPERS
// =====================

type DiscountMode = 'percent' | 'amount'
type DisplayMode = 'name' | 'designation' | 'sku'

interface UiQuoteItem extends InvoiceItem {
	id: string
	displayMode?: DisplayMode
	designation?: string
	sku?: string
	unit_price_ttc: number
	lineDiscountMode?: DiscountMode
	lineDiscountValue?: number
	// ✅ NOUVEAU: États "raw" pour l'affichage des inputs
	unitPriceRaw?: string
	lineDiscountRaw?: string
	brandName?: string // 🆕
}

interface SelectedCustomer {
	id: string
	name: string
	email?: string
	phone?: string
	address?: string
	company?: string
}

type QuoteCustomer = CustomersResponse
type QuoteProduct = CatalogProductShape

const clamp = (n: number, min: number, max: number) =>
	Math.min(max, Math.max(min, n))
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

// ✅ Fonction pour parser les entrées décimales (accepte point et virgule)
const parseDecimalInput = (value: string): number | null => {
	if (value.trim() === '') return null
	const normalized = value.replace(',', '.')
	const parsed = Number.parseFloat(normalized)
	return Number.isNaN(parsed) ? null : parsed
}

const getDisplayText = (it: UiQuoteItem) => {
	const mode = it.displayMode ?? 'name'
	if (mode === 'designation') return it.designation || it.name
	if (mode === 'sku') return it.sku || it.name
	return it.name
}

const isDisplayModeAvailable = (it: UiQuoteItem, mode: DisplayMode) => {
	switch (mode) {
		case 'name':
			return true
		case 'designation':
			return !!(it.designation && it.designation !== it.name)
		case 'sku':
			return !!(it.sku && it.sku !== it.name && it.sku !== '')
		default:
			return false
	}
}

const computeLineTotals = (it: UiQuoteItem) => {
	const qty = Math.max(0, it.quantity)
	const rate = it.tva_rate ?? 20
	const coef = 1 + rate / 100

	const baseTtc = round2(it.unit_price_ttc * qty)
	const mode = it.lineDiscountMode ?? 'percent'
	const val = it.lineDiscountValue ?? 0

	const discountTtc =
		mode === 'percent'
			? round2(baseTtc * (clamp(val, 0, 100) / 100))
			: round2(clamp(val, 0, baseTtc))

	const finalTtc = round2(baseTtc - discountTtc)
	const finalHt = round2(finalTtc / coef)
	const unitHt = qty > 0 ? round2(finalHt / qty) : 0

	return {
		unit_price_ht: unitHt,
		total_ht: finalHt,
		total_ttc: finalTtc,
		line_discount_ttc: discountTtc,
		base_ttc: baseTtc,
	}
}

const applyCartDiscountProRata = (
	lines: UiQuoteItem[],
	cartDiscountTtc: number,
) => {
	const totalTtc = lines.reduce((s, it) => round2(s + it.total_ttc), 0)
	if (totalTtc <= 0 || cartDiscountTtc <= 0) return lines

	let remaining = cartDiscountTtc
	return lines.map((it, idx) => {
		const coef = 1 + (it.tva_rate ?? 20) / 100
		const share =
			idx === lines.length - 1
				? remaining
				: round2((it.total_ttc / totalTtc) * cartDiscountTtc)

		remaining = round2(remaining - share)
		const newTotalTtc = round2(Math.max(0, it.total_ttc - share))
		const newTotalHt = round2(newTotalTtc / coef)
		const newUnitHt = it.quantity > 0 ? round2(newTotalHt / it.quantity) : 0

		return {
			...it,
			unit_price_ht: newUnitHt,
			total_ht: newTotalHt,
			total_ttc: newTotalTtc,
		}
	})
}

interface VatBreakdown {
	rate: number
	base_ht: number
	vat: number
	total_ttc: number
}

const computeVatBreakdownFromItems = (lines: InvoiceItem[]): VatBreakdown[] => {
	const map = new Map<number, VatBreakdown>()
	for (const it of lines ?? []) {
		const rate = (it as any).tva_rate ?? 0
		const ht = Number((it as any).total_ht ?? 0)
		const ttc = Number((it as any).total_ttc ?? 0)
		const vat = ttc - ht

		let entry = map.get(rate)
		if (!entry) {
			entry = { rate, base_ht: 0, vat: 0, total_ttc: 0 }
			map.set(rate, entry)
		}
		entry.base_ht = round2(entry.base_ht + ht)
		entry.vat = round2(entry.vat + vat)
		entry.total_ttc = round2(entry.total_ttc + ttc)
	}
	return Array.from(map.values()).sort((a, b) => a.rate - b.rate)
}

export function QuoteEditPage() {
	const editSearch = useSearch({ strict: false }) as {
		from?: string
		customerId?: string
	}
	const navigate = useNavigate()
	const { quoteId } = useParams({ from: '/connect/quotes/$quoteId/edit' })
	const { activeCompanyId } = useActiveCompany()

	const { data: quote, isLoading: isLoadingQuote } = useQuote(quoteId)
	const updateQuote = useUpdateQuote()
	const createCustomer = useCreateCustomer()

	// Base states
	const [quoteNumber, setQuoteNumber] = useState('')
	const [quoteDate, setQuoteDate] = useState('')
	const [validUntil, setValidUntil] = useState('')
	const [selectedCustomer, setSelectedCustomer] =
		useState<SelectedCustomer | null>(null)
	const [items, setItems] = useState<UiQuoteItem[]>([])
	const [notes, setNotes] = useState('')
	// const [currency] = useState('EUR')
	const [isInitialized, setIsInitialized] = useState(false)

	// ✅ États Promos avec valeur raw séparée (comme CashTerminalPage)
	const [cartDiscountMode, setCartDiscountMode] =
		useState<DiscountMode>('percent')
	const [cartDiscountValue, setCartDiscountValue] = useState<number>(0)
	const [cartDiscountRaw, setCartDiscountRaw] = useState<string>('')

	// UI states
	const [customerPickerOpen, setCustomerPickerOpen] = useState(false)
	const [customerSearch, setCustomerSearch] = useState('')
	const [productPickerOpen, setProductPickerOpen] = useState(false)
	const [productSearch, setProductSearch] = useState('')
	// Ligne libre : produit hors catalogue, prix TTC saisi à la main.
	const [freeItemDialogOpen, setFreeItemDialogOpen] = useState(false)
	const [freeName, setFreeName] = useState('')
	const [freePriceRaw, setFreePriceRaw] = useState('')
	const [freeTva, setFreeTva] = useState('20')
	const [newCustomerDialogOpen, setNewCustomerDialogOpen] = useState(false)

	// Queries
	const { data: customersData } = useCustomers({
		companyId: activeCompanyId ?? undefined,
	})
	// Recherche AU SERVEUR, anti-rebond compris (`useCatalogProductSearch`).
	// Remplace le chargement des 3000 produits d'AppPos filtré en mémoire.
	const { items: products } = useCatalogProductSearch({
		companyId: activeCompanyId ?? undefined,
		term: productSearch,
		// Un produit créé depuis ce sélecteur naît en brouillon (`AjoutRapideProduit`) :
		// il doit rester trouvable au document suivant, sinon il serait recréé.
		inclureBrouillons: true,
	})
	// Le jour du serveur juge la période des promos (`prixPromoActif`).
	const jour = useJourServeur()

	// Plafond de remise du vendeur (backend/remise/plafond.go refuse le reste) :
	// chaque ligne modifiée est ramenée à son prix net minimal, et la remise
	// globale est interdite.
	const plafond = usePlafondRemise()
	const fichesPrix = usePrixFiches(
		items.map((it) => it.product_id),
		plafond !== null,
	)
	const bridageRef = useRef((it: UiQuoteItem) => it)
	const plancherDe = (it: UiQuoteItem): number | null => {
		if (plafond === null) return null
		const fiche = it.product_id ? fichesPrix.get(it.product_id) : undefined
		const reference = prixDeReference(
			fiche,
			'stock',
			it.unit_price_ttc_before_discount ?? it.unit_price_ttc,
			jour,
		)
		return prixPlancher(reference, plafond)
	}
	bridageRef.current = (it: UiQuoteItem) =>
		briderLigneDocument(it, plancherDe(it))
	// Info-bulle du champ de remise : le maximum du vendeur et ce qu'il donne.
	const infoMaximum = (it: UiQuoteItem): string | undefined => {
		const plancher = plancherDe(it)
		if (plancher === null) return undefined
		return `Votre remise maximale : ${plafond} % — prix minimum ${plancher.toFixed(2)} € l'unité`
	}
	useEffect(() => {
		if (plafond === null) return
		setCartDiscountValue(0)
		setCartDiscountRaw('')
	}, [plafond])

	// La ligne de devis porte le NOM de la marque. AppPos le livrait dans
	// `expand.brand.name` ; PocketBase rend un identifiant, et les 287 marques
	// sont déjà en cache — on résout en mémoire plutôt que de demander un
	// `expand` à chaque page (même raison que `catalog-rows.ts`).
	const { data: brandList } = useBrands({
		companyId: activeCompanyId ?? undefined,
	})
	const brandNameById = useMemo(
		() => new Map((brandList ?? []).map((b) => [b.id, b.name])),
		[brandList],
	)

	const customers = (customersData?.items ?? []) as QuoteCustomer[]

	const filteredCustomers = useMemo(() => {
		const term = customerSearch.toLowerCase()
		return customers.filter((c) => {
			return (
				c.name.toLowerCase().includes(term) ||
				(c.email ?? '').toLowerCase().includes(term) ||
				(c.phone ?? '').includes(customerSearch)
			)
		})
	}, [customers, customerSearch])

	useEffect(() => {
		if (!quote || isInitialized) return

		setQuoteNumber(quote.number)
		setQuoteDate(quote.date?.split('T')[0] || '')
		setValidUntil(quote.valid_until?.split('T')[0] || '')
		setNotes(quote.notes || '')

		if (quote.expand?.customer) {
			const c = quote.expand.customer
			setSelectedCustomer({
				id: c.id,
				name: c.name,
				email: c.email,
				phone: c.phone,
				address: c.address,
				company: c.company,
			})
		}

		if (quote.items && Array.isArray(quote.items)) {
			const uiItems: UiQuoteItem[] = quote.items.map((it, index) => {
				const qty = Math.max(0, it.quantity ?? 0)
				const tvaRate = it.tva_rate ?? 20

				// P.U. TTC d'origine : champ persiste, ou reconstruction legacy
				const inferredUnitTtc = getUnitPriceTtcBeforeDiscount({
					...it,
					quantity: qty,
					tva_rate: tvaRate,
				})

				// ✅ RESTAURER les remises ligne depuis le backend
				const lineDiscountMode = (it as any).line_discount_mode || 'percent'
				const lineDiscountValue = (it as any).line_discount_value || 0
				const lineDiscountRaw =
					lineDiscountValue > 0 ? lineDiscountValue.toString() : ''

				const draft: UiQuoteItem = {
					...it,
					id: `existing-${index}-${Date.now()}-${Math.random()
						.toString(16)
						.slice(2)}`,
					displayMode: 'name',
					designation: it.name,
					sku: '',
					brandName: (it as any).brand_name ?? undefined, // 🆕 restaurer depuis le backend
					unit_price_ttc: inferredUnitTtc,
					unitPriceRaw: inferredUnitTtc.toString(),
					lineDiscountMode,
					lineDiscountValue,
					lineDiscountRaw,
					unit_price_ht: it.unit_price_ht ?? 0,
					total_ht: it.total_ht ?? 0,
					total_ttc: it.total_ttc ?? 0,
				}
				return { ...draft, ...computeLineTotals(draft) }
			})
			setItems(uiItems)
		}

		// ✅ RESTAURER les remises panier depuis le backend
		const savedCartDiscountMode = (quote as any).cart_discount_mode || 'percent'
		const savedCartDiscountValue = (quote as any).cart_discount_value || 0
		setCartDiscountMode(savedCartDiscountMode)
		setCartDiscountValue(savedCartDiscountValue)
		setCartDiscountRaw(
			savedCartDiscountValue > 0 ? savedCartDiscountValue.toString() : '',
		)
		setIsInitialized(true)
	}, [quote, isInitialized])

	// =====================
	// ACTIONS PRODUITS
	// =====================

	const setLineDisplayMode = (itemId: string, mode: DisplayMode) => {
		setItems((prev) =>
			prev.map((it) => (it.id === itemId ? { ...it, displayMode: mode } : it)),
		)
	}

	const addProduct = (product: QuoteProduct) => {
		const tvaRate = product.tax_rate ?? 20
		// `catalog_v2` ne porte plus `price_ht` : le prix de vente est TTC.
		let unitTtc = typeof product.price_ttc === 'number' ? product.price_ttc : 0

		unitTtc = round2(unitTtc)
		const id = `item-${Date.now()}-${Math.random().toString(16).slice(2)}`

		const draft: UiQuoteItem = {
			id,
			product_id: product.id,
			name: product.name,
			designation: (product as any).designation ?? product.name,
			sku: (product as any).sku ?? '',
			brandName: product.brand ? brandNameById.get(product.brand) : undefined,
			displayMode: 'name',
			quantity: 1,
			tva_rate: tvaRate,
			unit_price_ttc: unitTtc,
			unitPriceRaw: unitTtc.toString(),
			lineDiscountRaw: '',
			// Soldé ou en promotion : remise de ligne sur le prix d'origine.
			...remiseInitialeDeLigne(product, jour),
			unit_price_ht: 0,
			total_ht: 0,
			total_ttc: 0,
		}

		const totals = computeLineTotals(draft)
		setItems((prev) => [...prev, { ...draft, ...totals }])
		setProductPickerOpen(false)
		setProductSearch('')
	}

	// Ajoute une ligne sans `product_id` : hors catalogue, donc hors mouvement
	// de stock — les conversions filtrent déjà sur `product_id`.
	const addFreeItem = () => {
		const name = freeName.trim()
		if (!name) {
			toast.error('Veuillez saisir une désignation')
			return
		}
		const parsed = parseDecimalInput(freePriceRaw)
		if (parsed === null || parsed < 0) {
			toast.error('Veuillez saisir un prix TTC valide')
			return
		}
		const unitTtc = round2(parsed)
		const id = `item-${Date.now()}-${Math.random().toString(16).slice(2)}`

		const draft: UiQuoteItem = {
			id,
			name,
			designation: name,
			sku: '',
			displayMode: 'name',
			quantity: 1,
			tva_rate: Number(freeTva),
			unit_price_ttc: unitTtc,
			unitPriceRaw: unitTtc.toString(),
			lineDiscountMode: 'percent',
			lineDiscountValue: 0,
			lineDiscountRaw: '',
			unit_price_ht: 0,
			total_ht: 0,
			total_ttc: 0,
		}

		const totals = computeLineTotals(draft)
		setItems((prev) => [...prev, { ...draft, ...totals }])
		setFreeItemDialogOpen(false)
		setFreeName('')
		setFreePriceRaw('')
		setFreeTva('20')
	}

	const updateQuantity = (itemId: string, delta: number) => {
		setItems(
			(prev) =>
				prev
					.map((it) => {
						if (it.id !== itemId) return it
						const q = Math.max(0, it.quantity + delta)
						if (q === 0) return null
						const next = { ...it, quantity: q }
						const bridee = bridageRef.current(next)
						return { ...bridee, ...computeLineTotals(bridee) }
					})
					.filter(Boolean) as UiQuoteItem[],
		)
	}

	// ✅ NOUVEAU: Gestion du prix unitaire avec état raw
	const handleUnitPriceChange = useCallback((itemId: string, raw: string) => {
		setItems((prev) =>
			prev.map((it) => {
				if (it.id !== itemId) return it

				const parsed = parseDecimalInput(raw)
				const newUnitTtc =
					parsed !== null ? round2(Math.max(0, parsed)) : it.unit_price_ttc

				const next = {
					...it,
					unitPriceRaw: raw,
					unit_price_ttc: newUnitTtc,
				}
				const bridee = bridageRef.current(next)
				return { ...bridee, ...computeLineTotals(bridee) }
			}),
		)
	}, [])

	// ✅ NOUVEAU: Gestion de la remise ligne avec état raw
	const updateLineDiscount = useCallback(
		(itemId: string, mode: DiscountMode, raw: string) => {
			setItems((prev) =>
				prev.map((it) => {
					if (it.id !== itemId) return it

					const parsed = parseDecimalInput(raw)
					let newValue = it.lineDiscountValue ?? 0

					if (parsed !== null) {
						newValue = Math.max(0, parsed)
					} else if (raw.trim() === '') {
						newValue = 0
					}

					const next: UiQuoteItem = {
						...it,
						lineDiscountMode: mode,
						lineDiscountValue: newValue,
						lineDiscountRaw: raw,
					}
					const bridee = bridageRef.current(next)
					return { ...bridee, ...computeLineTotals(bridee) }
				}),
			)
		},
		[],
	)

	// ✅ NOUVEAU: Changement du mode de remise ligne (garde la valeur raw)
	const setLineDiscountMode = useCallback(
		(itemId: string, mode: DiscountMode) => {
			setItems((prev) =>
				prev.map((it) => {
					if (it.id !== itemId) return it
					const next: UiQuoteItem = {
						...it,
						lineDiscountMode: mode,
					}
					const bridee = bridageRef.current(next)
					return { ...bridee, ...computeLineTotals(bridee) }
				}),
			)
		},
		[],
	)

	const removeItem = (itemId: string) => {
		setItems((prev) => prev.filter((it) => it.id !== itemId))
	}

	// ✅ NOUVEAU: Gestion de la remise panier avec état raw (comme CashTerminalPage)
	const handleCartDiscountChange = useCallback(
		(raw: string) => {
			setCartDiscountRaw(raw)

			if (raw.trim() === '') {
				setCartDiscountValue(0)
				return
			}

			const parsed = parseDecimalInput(raw)
			if (parsed === null) return

			if (cartDiscountMode === 'percent') {
				setCartDiscountValue(clamp(parsed, 0, 100))
			} else {
				setCartDiscountValue(Math.max(0, parsed))
			}
		},
		[cartDiscountMode],
	)

	// =====================
	// CALCULS TOTAUX
	// =====================

	const subTotals = items.reduce(
		(acc, it) => {
			const computed = computeLineTotals(it)
			return {
				ht: round2(acc.ht + computed.total_ht),
				ttc: round2(acc.ttc + computed.total_ttc),
				lineDiscountTtc: round2(
					acc.lineDiscountTtc + computed.line_discount_ttc,
				),
			}
		},
		{ ht: 0, ttc: 0, lineDiscountTtc: 0 },
	)

	const cartDiscountTtc =
		cartDiscountMode === 'percent'
			? round2(subTotals.ttc * (clamp(cartDiscountValue, 0, 100) / 100))
			: round2(clamp(cartDiscountValue, 0, subTotals.ttc))

	const vatContext = useMemo(() => {
		const normalized: UiQuoteItem[] = items.map((it) => ({
			...it,
			...computeLineTotals(it),
		}))
		const withCartDiscount = applyCartDiscountProRata(
			normalized,
			cartDiscountTtc,
		)
		const invoiceItems: InvoiceItem[] = withCartDiscount.map(
			({
				id,
				displayMode,
				designation,
				sku,
				unit_price_ttc,
				unitPriceRaw,
				lineDiscountMode,
				lineDiscountValue,
				lineDiscountRaw,
				brandName,
				...rest
			}) => ({
				...rest,
				name: getDisplayText({
					id,
					displayMode,
					designation,
					sku,
					unit_price_ttc,

					brandName,
					...rest,
				} as UiQuoteItem),
				// ✅ SAUVEGARDER les remises ligne
				line_discount_mode: lineDiscountMode,
				line_discount_value: lineDiscountValue,
				// ✅ PERSISTER le P.U. TTC d'origine (avant remise)
				unit_price_ttc_before_discount: unit_price_ttc,
			}),
		)
		const breakdown = computeVatBreakdownFromItems(invoiceItems)
		const finalTotals = invoiceItems.reduce(
			(acc, it) => ({
				ht: round2(acc.ht + it.total_ht),
				tva: round2(acc.tva + (it.total_ttc - it.total_ht)),
				ttc: round2(acc.ttc + it.total_ttc),
			}),
			{ ht: 0, tva: 0, ttc: 0 },
		)
		return { invoiceItems, breakdown, finalTotals }
	}, [items, cartDiscountTtc])

	// =====================
	// SUBMIT
	// =====================

	const handleQuickCreateCustomer = async () => {
		if (!customerSearch.trim() || !activeCompanyId) return
		try {
			const newCustomer = await createCustomer.mutateAsync({
				name: customerSearch,
				owner_company: activeCompanyId,
			})
			setSelectedCustomer({ id: newCustomer.id, name: newCustomer.name })
			setCustomerPickerOpen(false)
			setCustomerSearch('')
			toast.success(`Client "${customerSearch}" créé`)
		} catch (error) {
			console.error(error)
			toast.error('Erreur lors de la création du client')
		}
	}

	const handleSubmit = async (status: QuoteStatus = 'draft') => {
		if (!activeCompanyId) {
			toast.error('Aucune entreprise sélectionnée')
			return
		}
		if (!selectedCustomer) {
			toast.error('Veuillez sélectionner un client')
			return
		}
		if (items.length === 0) {
			toast.error('Veuillez ajouter au moins un produit')
			return
		}

		try {
			await updateQuote.mutateAsync({
				id: quoteId,
				data: {
					date: quoteDate,
					valid_until: validUntil || undefined,
					customer: selectedCustomer.id,
					status,
					items: vatContext.invoiceItems,
					total_ht: vatContext.finalTotals.ht,
					total_tva: vatContext.finalTotals.tva,
					total_ttc: vatContext.finalTotals.ttc,
					notes: notes || undefined,
					cart_discount_mode: cartDiscountMode,
					cart_discount_value: cartDiscountValue,
					cart_discount_ttc: cartDiscountTtc,
					line_discounts_total_ttc: subTotals.lineDiscountTtc,
					vat_breakdown: vatContext.breakdown,
				},
			})
			toast.success(`Devis ${quoteNumber} mis à jour`)
			navigate({
				to: '/connect/quotes/$quoteId',
				params: { quoteId },
				search: editSearch.from ? (editSearch as any) : undefined,
			})
		} catch (error) {
			console.error('Erreur lors de la mise à jour du devis', error)
			toast.error('Erreur lors de la mise à jour du devis')
		}
	}

	if (isLoadingQuote) {
		return (
			<div className='flex h-96 items-center justify-center'>
				<Loader2 className='h-8 w-8 animate-spin text-muted-foreground' />
			</div>
		)
	}

	if (!quote) {
		return (
			<div className='container mx-auto px-6 py-8 max-w-6xl'>
				<p className='text-muted-foreground'>Devis introuvable.</p>
			</div>
		)
	}

	return (
		<div className='container mx-auto px-6 py-8 max-w-6xl'>
			<div className='flex items-center gap-4 mb-6'>
				<Button
					variant='ghost'
					size='icon'
					onClick={() =>
						navigate({
							to: '/connect/quotes/$quoteId',
							params: { quoteId },
							search: editSearch.from ? (editSearch as any) : undefined,
						})
					}
				>
					<ArrowLeft className='h-5 w-5' />
				</Button>
				<div className='flex-1'>
					<h1 className='text-2xl font-bold flex items-center gap-2'>
						<FileText className='h-6 w-6' />
						Modifier le devis {quoteNumber}
					</h1>
					<p className='text-muted-foreground'>
						Modifiez les informations du devis
					</p>
				</div>
			</div>

			<div className='grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px] items-stretch'>
				<div className='grid gap-6 grid-rows-[auto_auto]'>
					<Card>
						<CardHeader className='pb-3'>
							<CardTitle className='text-lg'>Informations</CardTitle>
						</CardHeader>
						<CardContent className='grid grid-cols-3 gap-4'>
							<div>
								<Label>Numéro</Label>
								<Input
									value={quoteNumber}
									disabled
									className='bg-muted text-muted-foreground'
								/>
							</div>
							<div>
								<Label>Date</Label>
								<Input
									type='date'
									value={quoteDate}
									onChange={(e) => setQuoteDate(e.target.value)}
								/>
							</div>
							<div>
								<Label>Valide jusqu&apos;au</Label>
								<Input
									type='date'
									value={validUntil}
									onChange={(e) => setValidUntil(e.target.value)}
								/>
							</div>
						</CardContent>
					</Card>

					<Card>
						<CardHeader className='pb-3'>
							<CardTitle className='text-lg'>Client</CardTitle>
						</CardHeader>
						<CardContent className='space-y-3'>
							{selectedCustomer ? (
								<div className='flex items-start justify-between gap-4 p-3 border rounded-lg bg-muted/30'>
									<div className='min-w-0'>
										<p className='font-medium truncate'>
											{selectedCustomer.name}
										</p>
										{selectedCustomer.email && (
											<p className='text-sm text-muted-foreground truncate'>
												{selectedCustomer.email}
											</p>
										)}
										{selectedCustomer.address && (
											<p className='text-sm text-muted-foreground line-clamp-2'>
												{selectedCustomer.address}
											</p>
										)}
									</div>
									<Button
										variant='outline'
										size='sm'
										onClick={() => setSelectedCustomer(null)}
									>
										Changer
									</Button>
								</div>
							) : (
								<>
									<Button
										variant='outline'
										className='w-full justify-between'
										onClick={() => setCustomerPickerOpen(true)}
									>
										Sélectionner un client
										<ChevronsUpDown className='ml-2 h-4 w-4 opacity-50' />
									</Button>
									<Dialog
										open={customerPickerOpen}
										onOpenChange={setCustomerPickerOpen}
									>
										<DialogContent className='max-w-lg'>
											<DialogHeader>
												<DialogTitle>Choisir un client</DialogTitle>
												<DialogDescription>
													Recherchez un client ou créez-en un nouveau.
												</DialogDescription>
											</DialogHeader>
											<div className='space-y-3'>
												<Input
													placeholder='Rechercher un client...'
													value={customerSearch}
													onChange={(e) => setCustomerSearch(e.target.value)}
												/>
												<div className='max-h-64 overflow-y-auto border rounded-md'>
													{filteredCustomers.length === 0 ? (
														<div className='p-4 text-center text-sm text-muted-foreground'>
															<p className='mb-3'>Aucun client trouvé</p>
															{customerSearch && (
																<Button
																	size='sm'
																	onClick={handleQuickCreateCustomer}
																	className='gap-2'
																>
																	<UserPlus className='h-4 w-4' />
																	Créer &quot;{customerSearch}&quot;
																</Button>
															)}
														</div>
													) : (
														<ul className='divide-y'>
															{filteredCustomers.map((customer) => (
																<li key={customer.id}>
																	<button
																		type='button'
																		className='w-full px-3 py-2 text-left hover:bg-muted flex items-center justify-between gap-2'
																		onClick={() => {
																			setSelectedCustomer({
																				id: customer.id,
																				name: customer.name,
																				email: customer.email,
																				phone: customer.phone,
																				address: customer.address,
																				company: customer.company,
																			})
																			setCustomerPickerOpen(false)
																		}}
																	>
																		<div className='min-w-0'>
																			<p className='font-medium truncate'>
																				{customer.name}
																			</p>
																			{customer.email && (
																				<p className='text-xs text-muted-foreground truncate'>
																					{customer.email}
																				</p>
																			)}
																		</div>
																	</button>
																</li>
															))}
														</ul>
													)}
												</div>
												<div className='pt-2 border-t'>
													<Button
														variant='ghost'
														size='sm'
														className='w-full gap-2'
														onClick={() => {
															setCustomerPickerOpen(false)
															setNewCustomerDialogOpen(true)
														}}
													>
														<UserPlus className='h-4 w-4' />
														Nouveau client complet
													</Button>
												</div>
											</div>
										</DialogContent>
									</Dialog>
								</>
							)}
						</CardContent>
					</Card>
				</div>

				<Card className='h-full'>
					<CardHeader>
						<CardTitle className='text-lg'>Récapitulatif</CardTitle>
					</CardHeader>
					<CardContent className='space-y-4'>
						<div className='space-y-2'>
							<div className='flex justify-between text-sm'>
								<span className='text-muted-foreground'>Client</span>
								<span className='font-medium'>
									{selectedCustomer?.name || '-'}
								</span>
							</div>
							<div className='flex justify-between text-sm'>
								<span className='text-muted-foreground'>Articles</span>
								<span className='font-medium'>{items.length}</span>
							</div>
						</div>

						<div className='space-y-2 pt-2 border-t'>
							<div className='text-sm font-medium'>Promotion globale</div>
							{plafond !== null ? (
								<p className='text-xs text-muted-foreground'>
									Remise globale non autorisée pour votre compte
								</p>
							) : (
								<div className='flex items-center gap-2'>
									<select
										className='h-9 rounded-md border bg-background text-foreground px-2 text-sm'
										value={cartDiscountMode}
										onChange={(e) =>
											setCartDiscountMode(e.target.value as DiscountMode)
										}
									>
										<option value='percent'>%</option>
										<option value='amount'>€</option>
									</select>
									{/* ✅ FIX: Utilise cartDiscountRaw au lieu de cartDiscountValue */}
									<Input
										type='text'
										inputMode='decimal'
										className='h-9'
										placeholder='0'
										value={cartDiscountRaw}
										onChange={(e) => handleCartDiscountChange(e.target.value)}
									/>
								</div>
							)}
						</div>

						<div className='border-t pt-3 space-y-2 text-sm'>
							<div className='flex justify-between'>
								<span className='text-muted-foreground'>Sous-total TTC</span>
								<span>{subTotals.ttc.toFixed(2)} €</span>
							</div>
							<div className='flex justify-between'>
								<span className='text-muted-foreground'>Remises lignes</span>
								<span>-{subTotals.lineDiscountTtc.toFixed(2)} €</span>
							</div>
							<div className='flex justify-between'>
								<span className='text-muted-foreground'>Remise globale</span>
								<span>-{cartDiscountTtc.toFixed(2)} €</span>
							</div>

							<div className='pt-2 border-t space-y-1'>
								<div className='flex justify-between'>
									<span className='text-muted-foreground'>Total HT</span>
									<span>{vatContext.finalTotals.ht.toFixed(2)} €</span>
								</div>
								<div className='flex justify-between'>
									<span className='text-muted-foreground'>Total TVA</span>
									<span>{vatContext.finalTotals.tva.toFixed(2)} €</span>
								</div>
								{vatContext.breakdown.length > 0 && (
									<div className='pl-3 space-y-1 text-xs text-muted-foreground'>
										{vatContext.breakdown.map((vb) => (
											<div key={vb.rate} className='flex justify-between'>
												<span>
													TVA {vb.rate}% sur {vb.base_ht.toFixed(2)} € HT
												</span>
												<span>{vb.vat.toFixed(2)} €</span>
											</div>
										))}
									</div>
								)}
							</div>

							<div className='border-t pt-2 flex justify-between font-bold'>
								<span>Total TTC</span>
								<span className='text-lg'>
									{vatContext.finalTotals.ttc.toFixed(2)} €
								</span>
							</div>
						</div>

						<div className='space-y-2 pt-2'>
							<Button
								className='w-full'
								onClick={() => handleSubmit(quote?.status)}
								disabled={updateQuote.isPending}
							>
								{updateQuote.isPending && (
									<Loader2 className='h-4 w-4 animate-spin mr-2' />
								)}
								Enregistrer
							</Button>
							{quote?.status === 'draft' && (
								<Button
									variant='outline'
									className='w-full'
									onClick={() => handleSubmit('sent')}
									disabled={updateQuote.isPending}
								>
									Enregistrer et envoyer
								</Button>
							)}
							<Button
								variant='ghost'
								className='w-full'
								onClick={() =>
									navigate({
										to: '/connect/quotes/$quoteId',
										params: { quoteId },
										search: editSearch.from ? (editSearch as any) : undefined,
									})
								}
							>
								Annuler
							</Button>
						</div>
					</CardContent>
				</Card>
			</div>

			<div className='mt-6 space-y-6'>
				<Card>
					<CardHeader className='flex flex-row items-center justify-between'>
						<CardTitle className='text-lg'>Produits</CardTitle>
						<div className='flex items-center gap-2'>
							<Button
								size='sm'
								variant='outline'
								className='gap-2'
								onClick={() => setFreeItemDialogOpen(true)}
							>
								<Plus className='h-4 w-4' />
								Hors catalogue
							</Button>
							<Button
								size='sm'
								className='gap-2'
								onClick={() => setProductPickerOpen(true)}
							>
								<Plus className='h-4 w-4' />
								Ajouter
							</Button>
						</div>
					</CardHeader>
					<CardContent>
						{items.length === 0 ? (
							<div className='text-center py-8 text-muted-foreground'>
								<Search className='h-8 w-8 mx-auto mb-2 opacity-50' />
								<p>Aucun produit ajouté</p>
							</div>
						) : (
							<Table className='[&_td]:px-2 [&_td]:py-1.5 [&_th]:h-9 [&_th]:px-2'>
								<TableHeader>
									<TableRow>
										<TableHead className='min-w-[220px]'>Produit</TableHead>
										<TableHead className='text-center w-24'>Qté</TableHead>
										<TableHead className='text-right w-24'>P.U. TTC</TableHead>
										<TableHead className='w-32'>Promo</TableHead>
										<TableHead className='text-right'>TVA</TableHead>
										<TableHead className='text-right'>Total TTC</TableHead>
										<TableHead className='w-10' />
									</TableRow>
								</TableHeader>
								<TableBody>
									{items.map((item) => {
										const currentDisplayMode = item.displayMode ?? 'name'
										const showSelector =
											isDisplayModeAvailable(item, 'designation') ||
											isDisplayModeAvailable(item, 'sku')
										return (
											<TableRow key={item.id}>
												<TableCell className='font-medium'>
													<div className='flex flex-col items-start gap-1'>
														<div className='min-w-0 w-full break-words overflow-hidden'>
															{getDisplayText(item)}
															{item.brandName && (
																<span className='text-muted-foreground text-xs ml-1'>
																	{item.brandName}
																</span>
															)}
														</div>
														{showSelector && (
															<Select
																value={currentDisplayMode}
																onValueChange={(v) =>
																	setLineDisplayMode(item.id, v as DisplayMode)
																}
															>
																<SelectTrigger className='h-6 w-[100px] text-xs'>
																	<SelectValue />
																</SelectTrigger>
																<SelectContent>
																	<SelectItem value='name'>Nom</SelectItem>
																	{isDisplayModeAvailable(
																		item,
																		'designation',
																	) && (
																		<SelectItem value='designation'>
																			Désignation
																		</SelectItem>
																	)}
																	{isDisplayModeAvailable(item, 'sku') && (
																		<SelectItem value='sku'>SKU</SelectItem>
																	)}
																</SelectContent>
															</Select>
														)}
													</div>
												</TableCell>

												<TableCell>
													<div className='flex items-center justify-center gap-1'>
														<Button
															variant='outline'
															size='icon'
															className='h-7 w-7'
															onClick={() => updateQuantity(item.id, -1)}
														>
															<Minus className='h-3 w-3' />
														</Button>
														<span className='w-6 text-center'>
															{item.quantity}
														</span>
														<Button
															variant='outline'
															size='icon'
															className='h-7 w-7'
															onClick={() => updateQuantity(item.id, 1)}
														>
															<Plus className='h-3 w-3' />
														</Button>
													</div>
												</TableCell>

												<TableCell className='text-right'>
													{/* ✅ FIX: Utilise unitPriceRaw au lieu de unit_price_ttc */}
													<Input
														type='text'
														inputMode='decimal'
														className='h-7 w-20 ml-auto text-right'
														value={
															item.unitPriceRaw ??
															item.unit_price_ttc.toString()
														}
														onChange={(e) =>
															handleUnitPriceChange(item.id, e.target.value)
														}
													/>
												</TableCell>

												<TableCell>
													<div className='flex items-center gap-1'>
														<select
															className='h-7 rounded-md border bg-background text-foreground px-1 text-xs'
															value={item.lineDiscountMode ?? 'percent'}
															onChange={(e) =>
																setLineDiscountMode(
																	item.id,
																	e.target.value as DiscountMode,
																)
															}
														>
															<option value='percent'>%</option>
															<option value='amount'>€</option>
														</select>
														{/* ✅ FIX: Utilise lineDiscountRaw au lieu de lineDiscountValue */}
														<Input
															type='text'
															inputMode='decimal'
															className='h-7 w-16'
															placeholder='0'
															title={infoMaximum(item)}
															value={item.lineDiscountRaw ?? ''}
															onChange={(e) =>
																updateLineDiscount(
																	item.id,
																	item.lineDiscountMode ?? 'percent',
																	e.target.value,
																)
															}
														/>
													</div>
												</TableCell>

												<TableCell className='text-right'>
													{item.tva_rate}%
												</TableCell>

												<TableCell className='text-right font-medium'>
													{item.total_ttc.toFixed(2)} €
												</TableCell>

												<TableCell>
													<Button
														variant='ghost'
														size='icon'
														className='h-7 w-7 text-red-500'
														onClick={() => removeItem(item.id)}
													>
														<Trash2 className='h-4 w-4' />
													</Button>
												</TableCell>
											</TableRow>
										)
									})}
								</TableBody>
								<TableFooter>
									{/* Sous-total avant remises (si des remises existent) */}
									{(subTotals.lineDiscountTtc > 0 || cartDiscountTtc > 0) && (
										<TableRow>
											<TableCell
												colSpan={5}
												className='text-right text-muted-foreground'
											>
												Sous-total TTC
											</TableCell>
											<TableCell className='text-right'>
												{subTotals.ttc.toFixed(2)} €
											</TableCell>
											<TableCell />
										</TableRow>
									)}

									{/* Remises lignes */}
									{subTotals.lineDiscountTtc > 0 && (
										<TableRow>
											<TableCell
												colSpan={5}
												className='text-right text-green-600 italic'
											>
												Remises lignes
											</TableCell>
											<TableCell className='text-right text-green-600 italic'>
												-{subTotals.lineDiscountTtc.toFixed(2)} €
											</TableCell>
											<TableCell />
										</TableRow>
									)}

									{/* Remise globale */}
									{cartDiscountTtc > 0 && (
										<TableRow>
											<TableCell
												colSpan={5}
												className='text-right text-green-600 italic'
											>
												Remise globale
												{cartDiscountMode === 'percent' &&
													cartDiscountValue > 0 &&
													` (${cartDiscountValue}%)`}
											</TableCell>
											<TableCell className='text-right text-green-600 italic'>
												-{cartDiscountTtc.toFixed(2)} €
											</TableCell>
											<TableCell />
										</TableRow>
									)}

									{/* Total HT */}
									<TableRow>
										<TableCell colSpan={5} className='text-right'>
											Total HT
										</TableCell>
										<TableCell className='text-right'>
											{vatContext.finalTotals.ht.toFixed(2)} €
										</TableCell>
										<TableCell />
									</TableRow>

									{/* Total TVA avec ventilation */}
									<TableRow>
										<TableCell colSpan={5} className='text-right'>
											Total TVA
										</TableCell>
										<TableCell className='text-right'>
											{vatContext.finalTotals.tva.toFixed(2)} €
										</TableCell>
										<TableCell />
									</TableRow>

									{/* Ventilation TVA détaillée (si multi-taux) */}
									{vatContext.breakdown.length > 1 &&
										vatContext.breakdown.map((vb) => (
											<TableRow key={vb.rate}>
												<TableCell
													colSpan={5}
													className='text-right text-xs text-muted-foreground italic pl-8'
												>
													dont TVA {vb.rate}% sur {vb.base_ht.toFixed(2)} € HT
												</TableCell>
												<TableCell className='text-right text-xs text-muted-foreground italic'>
													{vb.vat.toFixed(2)} €
												</TableCell>
												<TableCell />
											</TableRow>
										))}

									{/* Total TTC Final */}
									<TableRow className='font-bold border-t-2'>
										<TableCell colSpan={5} className='text-right'>
											Total TTC Final
										</TableCell>
										<TableCell className='text-right text-lg'>
											{vatContext.finalTotals.ttc.toFixed(2)} €
										</TableCell>
										<TableCell />
									</TableRow>
								</TableFooter>
							</Table>
						)}
					</CardContent>
				</Card>

				<Card>
					<CardHeader>
						<CardTitle className='text-lg'>Notes</CardTitle>
					</CardHeader>
					<CardContent>
						<Textarea
							placeholder='Notes ou conditions particulières...'
							value={notes}
							onChange={(e) => setNotes(e.target.value)}
							rows={3}
						/>
					</CardContent>
				</Card>
			</div>

			<CustomerDialog
				open={newCustomerDialogOpen}
				onOpenChange={setNewCustomerDialogOpen}
			/>

			<Dialog open={productPickerOpen} onOpenChange={setProductPickerOpen}>
				<DialogContent className='max-w-lg'>
					<DialogHeader>
						<DialogTitle>Ajouter un produit</DialogTitle>
						<DialogDescription>
							Recherchez un produit dans le catalogue.
						</DialogDescription>
					</DialogHeader>
					<div className='space-y-3'>
						<Input
							placeholder='Rechercher un produit...'
							value={productSearch}
							onChange={(e) => setProductSearch(e.target.value)}
						/>
						<div className='max-h-64 overflow-y-auto border rounded-md'>
							{products.length === 0 ? (
								<div className='p-4 text-center text-sm text-muted-foreground'>
									Aucun produit trouvé
								</div>
							) : (
								<ul className='divide-y'>
									{products.map((product) => (
										<li key={product.id}>
											<button
												type='button'
												className='w-full px-3 py-2 text-left hover:bg-muted flex items-center justify-between'
												onClick={() => addProduct(product)}
											>
												<div>
													<p className='font-medium'>{product.name}</p>
													{(product as any).price_ttc != null && (
														<p className='text-xs text-muted-foreground'>
															{Number((product as any).price_ttc).toFixed(2)} €
															TTC
														</p>
													)}
												</div>
											</button>
										</li>
									))}
								</ul>
							)}
						</div>
						<AjoutRapideProduit terme={productSearch} onCree={addProduct} />
					</div>
				</DialogContent>
			</Dialog>
			<Dialog open={freeItemDialogOpen} onOpenChange={setFreeItemDialogOpen}>
				<DialogContent className='max-w-lg'>
					<DialogHeader>
						<DialogTitle>Produit hors catalogue</DialogTitle>
						<DialogDescription>
							Saisissez une désignation et son prix de vente TTC.
						</DialogDescription>
					</DialogHeader>
					<div className='space-y-3'>
						<Input
							placeholder='Désignation'
							value={freeName}
							onChange={(e) => setFreeName(e.target.value)}
						/>
						<div className='flex gap-2'>
							<Input
								className='flex-1'
								inputMode='decimal'
								placeholder='Prix TTC'
								value={freePriceRaw}
								onChange={(e) => setFreePriceRaw(e.target.value)}
							/>
							<Select value={freeTva} onValueChange={setFreeTva}>
								<SelectTrigger className='w-32'>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value='20'>TVA 20 %</SelectItem>
									<SelectItem value='10'>TVA 10 %</SelectItem>
									<SelectItem value='5.5'>TVA 5,5 %</SelectItem>
									<SelectItem value='0'>TVA 0 %</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<Button type='button' className='w-full' onClick={addFreeItem}>
							<Plus className='h-4 w-4 mr-2' />
							Ajouter cette ligne
						</Button>
					</div>
				</DialogContent>
			</Dialog>
		</div>
	)
}
