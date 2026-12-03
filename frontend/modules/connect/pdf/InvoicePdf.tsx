// frontend/modules/connect/components/InvoicePdf.tsx
// ✅ VERSION CORRIGÉE - Support TVA multi-taux avec vat_breakdown stocké
// ✅ Titre dynamique selon le type de document (FACTURE/AVOIR/TICKET)
// ✅ Utilise payment_terms du client en priorité

import type {
	CompaniesResponse,
	CustomersResponse,
} from '@/lib/pocketbase-types'
import type { InvoiceResponse } from '@/lib/types/invoice.types'
import {
	Document,
	Image,
	Page,
	StyleSheet,
	Text,
	View,
} from '@react-pdf/renderer'
import {
	getUnitPriceTtcBeforeDiscount,
	resolvePaymentMethodLabel,
	round2,
	type PaymentMethodLabelSource,
} from '../utils/formatters'
import { MARGES_PAGE_PAGINEE, PaginationPdf } from './pagination-pdf'

const styles = StyleSheet.create({
	// Mise en page resserrée le 3 décembre 2026 : une facture complète (banque,
	// règlement, mentions, garanties) passait sur deux pages dès 4 lignes.
	// Gardien : pagination.test.tsx.
	page: {
		paddingHorizontal: 36,
		...MARGES_PAGE_PAGINEE,
		fontSize: 11,
		fontFamily: 'Helvetica',
		lineHeight: 1.3,
	},

	header: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'flex-start',
		marginBottom: 8,
		paddingBottom: 6,
		borderBottomWidth: 1,
		borderBottomColor: '#ddd',
		borderBottomStyle: 'solid',
	},
	companyBlock: {
		maxWidth: '60%',
	},
	logo: {
		width: 64,
		height: 64,
		objectFit: 'contain',
	},
	companyName: {
		fontSize: 18,
		fontWeight: 'bold',
		marginBottom: 4,
	},
	companyLine: {
		fontSize: 10,
		color: '#444',
	},
	invoiceInfo: {
		alignItems: 'flex-end',
	},
	invoiceTitle: {
		fontSize: 20,
		fontWeight: 'bold',
		marginBottom: 6,
	},
	invoiceInfoLine: {
		fontSize: 11,
	},

	sectionTitle: {
		fontSize: 12,
		fontWeight: 'bold',
		marginBottom: 4,
		marginTop: 6,
	},
	sectionBox: {
		borderWidth: 0.5,
		borderColor: '#ddd',
		borderStyle: 'solid',
		borderRadius: 4,
		padding: 8,
	},

	headerParties: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		marginBottom: 6,
	},
	headerPartyLeft: {
		flex: 1,
		paddingRight: 12,
	},
	headerPartyRight: {
		flex: 1,
		paddingLeft: 12,
		borderLeftWidth: 0.5,
		borderLeftColor: '#ddd',
		borderLeftStyle: 'solid',
	},
	partyLabel: {
		fontSize: 9,
		fontWeight: 'bold',
		color: '#888',
		textTransform: 'uppercase',
		marginBottom: 4,
		letterSpacing: 0.5,
	},
	customerBlock: {
		marginBottom: 4,
		fontSize: 11,
	},
	customerLine: {
		fontSize: 11,
	},

	tableHeader: {
		flexDirection: 'row',
		borderBottomWidth: 1,
		borderBottomColor: '#ccc',
		borderBottomStyle: 'solid',
		paddingVertical: 3,
		backgroundColor: '#f3f3f3',
	},
	tableHeaderText: {
		fontSize: 10,
		fontWeight: 'bold',
	},
	tableRow: {
		flexDirection: 'row',
		paddingVertical: 3,
		borderBottomWidth: 0.5,
		borderBottomColor: '#eee',
		borderBottomStyle: 'solid',
	},
	tableRowAlt: {
		backgroundColor: '#fafafa',
	},
	colDescription: {
		flex: 3,
	},
	colQty: {
		flex: 0.7,
		textAlign: 'right',
	},
	colUnit: {
		flex: 1.1,
		textAlign: 'right',
	},
	colUnitBefore: {
		textAlign: 'right',
		fontSize: 8,
		color: '#888',
		textDecoration: 'line-through',
	},
	colDiscount: {
		flex: 0.9,
		textAlign: 'right',
	},
	colTva: {
		flex: 0.8,
		textAlign: 'right',
	},
	colTotal: {
		flex: 1.2,
		textAlign: 'right',
	},

	// Règlement et banque à GAUCHE des totaux : cette zone restait vide, et
	// ces blocs s'empilaient sous les totaux.
	recap: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		marginTop: 10,
		gap: 12,
	},
	recapGauche: {
		flex: 1,
		gap: 6,
	},
	totalsBlock: {
		marginLeft: 'auto',
		width: 230,
		padding: 8,
		borderWidth: 0.8,
		borderColor: '#ccc',
		borderStyle: 'solid',
		borderRadius: 4,
	},
	totalsRow: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		marginBottom: 3,
	},
	totalsLabel: {
		fontSize: 11,
	},
	totalsValue: {
		fontSize: 11,
	},
	totalsGrand: {
		marginTop: 4,
		paddingTop: 6,
		borderTopWidth: 1,
		borderTopColor: '#000',
		borderTopStyle: 'solid',
	},
	totalsGrandText: {
		fontSize: 13,
		fontWeight: 'bold',
	},
	totalsDiscount: {
		fontSize: 11,
		fontStyle: 'italic',
		color: '#16a34a',
	},
	// ✅ Styles pour la ventilation TVA
	totalsTvaBreakdown: {
		fontSize: 10,
		color: '#555',
		fontStyle: 'italic',
		paddingLeft: 8,
	},
	totalsTvaSection: {
		marginTop: 2,
		paddingTop: 4,
		borderTopWidth: 0.5,
		borderTopColor: '#ddd',
		borderTopStyle: 'solid',
	},

	notes: {
		marginTop: 10,
		fontSize: 10,
		color: '#555',
	},
	footerLegal: {
		marginTop: 10,
		fontSize: 8,
		color: '#444',
		borderTopWidth: 0.5,
		borderTopColor: '#ddd',
		borderTopStyle: 'solid',
		paddingTop: 5,
	},
	warranties: {
		marginTop: 5,
		fontSize: 8,
		color: '#888',
		textAlign: 'center',
		paddingTop: 4,
		borderTopWidth: 0.5,
		borderTopColor: '#eee',
		borderTopStyle: 'solid',
	},

	bankBlock: {
		fontSize: 9,
		padding: 6,
		borderWidth: 0.5,
		borderColor: '#ddd',
		borderStyle: 'solid',
		borderRadius: 4,
	},
	bankTitle: {
		fontSize: 10,
		fontWeight: 'bold',
		marginBottom: 2,
	},
})

export type DepositPdfData =
	| {
			type: 'deposit' // Vue depuis une facture d'acompte
			parentInvoice: InvoiceResponse
	  }
	| {
			type: 'balance' // Vue depuis une facture de solde
			parentInvoice: InvoiceResponse
			deposits: InvoiceResponse[]
	  }
	| {
			type: 'parent' // Vue depuis la facture d'origine (avec acomptes)
			deposits: InvoiceResponse[]
	  }

export interface InvoicePdfProps {
	invoice: InvoiceResponse
	customer?: CustomersResponse
	company?: CompaniesResponse
	companyLogoUrl?: string | null
	depositPdfData?: DepositPdfData // 🆕
	paymentMethods?: readonly PaymentMethodLabelSource[]
}

// ✅ Type pour la ventilation TVA
interface VatBreakdown {
	rate: number
	base_ht: number
	vat: number
	total_ttc: number
}

// ✅ Helper pour convertir payment_terms en jours
const getPaymentTermsDays = (
	paymentTerms?: string,
): number | 'immediate' | null => {
	switch (paymentTerms) {
		case 'immediate':
			return 'immediate'
		case '30_days':
			return 30
		case '45_days':
			return 45
		case '60_days':
			return 60
		default:
			return null
	}
}

export function InvoicePdfDocument({
	invoice,
	customer,
	company,
	companyLogoUrl,
	depositPdfData,
	paymentMethods = [],
}: InvoicePdfProps) {
	const formatCurrency = (amount: number | string) => {
		const num = typeof amount === 'string' ? Number.parseFloat(amount) : amount
		if (!Number.isFinite(num)) return '0,00 €'

		// Séparation partie entière / décimale
		const fixed = Math.abs(num).toFixed(2)
		const [intPart, decPart] = fixed.split('.')

		// Séparateur de milliers = espace insécable normal (U+00A0)
		// supporté par Helvetica, contrairement au narrow no-break space
		const intWithSpaces = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')

		const sign = num < 0 ? '-' : ''
		return `${sign}${intWithSpaces},${decPart} €`
	}

	const formatDate = (dateStr?: string) =>
		dateStr
			? new Date(dateStr).toLocaleDateString('fr-FR', {
					day: '2-digit',
					month: '2-digit',
					year: 'numeric',
				})
			: ''

	const companyName = company?.trade_name || company?.name || 'Votre entreprise'

	const soldBy = (invoice as any)?.expand?.sold_by
	const sellerName =
		soldBy?.name ||
		soldBy?.username ||
		soldBy?.email ||
		(invoice as any)?.sold_by ||
		''

	const addressLine1 = company?.address_line1 || ''
	const addressLine2 = company?.address_line2 || ''

	const addressLine3 = [
		company?.zip_code || '',
		company?.city || '',
		company?.country || '',
	]
		.filter((p) => p && p.trim().length > 0)
		.join(' ')

	const legalLines: string[] = []

	if (company?.legal_form) legalLines.push(company.legal_form)

	if (typeof company?.share_capital === 'number' && company.share_capital > 0) {
		const capitalStr = company.share_capital
			.toFixed(0)
			.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')
		legalLines.push(`Capital social : ${capitalStr} €`)
	}

	if (company?.siren) legalLines.push(`SIREN : ${company.siren}`)
	if (company?.siret) legalLines.push(`SIRET : ${company.siret}`)
	if (company?.rcs) legalLines.push(`RCS : ${company.rcs}`)
	if (company?.ape_naf) legalLines.push(`Code APE/NAF : ${company.ape_naf}`)
	if (company?.vat_number)
		legalLines.push(`TVA intracom : ${company.vat_number}`)

	const contactParts: string[] = []
	if (company?.phone) contactParts.push(`Tél. : ${company.phone}`)
	if (company?.email) contactParts.push(`Email : ${company.email}`)
	const contactLine =
		contactParts.length > 0 ? contactParts.join(' - ') : undefined

	const websiteLine = company?.website ? `Site : ${company.website}` : undefined

	const cartDiscountTtc = (invoice as any)?.cart_discount_ttc || 0
	const cartDiscountMode = (invoice as any)?.cart_discount_mode || 'percent'
	const cartDiscountValue = (invoice as any)?.cart_discount_value || 0

	const lineDiscountsTotalTtc = (invoice as any)?.line_discounts_total_ttc || 0
	const hasDiscounts = cartDiscountTtc > 0 || lineDiscountsTotalTtc > 0
	const subTotalBeforeDiscounts =
		invoice.total_ttc + cartDiscountTtc + lineDiscountsTotalTtc

	// ✅ Calculer les délais de paiement
	const customerPaymentTerms = (customer as any)?.payment_terms
	const customerPaymentDays = getPaymentTermsDays(customerPaymentTerms)
	const paymentTermsText = (() => {
		if (customerPaymentDays === 'immediate') {
			return 'Paiement immédiat.'
		}
		if (typeof customerPaymentDays === 'number') {
			return `Paiement à ${customerPaymentDays} jours.`
		}
		return null
	})()

	const getVatBreakdown = (): VatBreakdown[] => {
		const storedBreakdown = (invoice as any)?.vat_breakdown

		if (Array.isArray(storedBreakdown) && storedBreakdown.length > 0) {
			return storedBreakdown
				.map((entry: any) => ({
					rate: entry.rate || 0,
					base_ht: entry.base_ht || 0,
					vat: entry.vat || 0,
					total_ttc: entry.total_ttc || 0,
				}))
				.sort((a: VatBreakdown, b: VatBreakdown) => a.rate - b.rate)
		}

		const vatBreakdownMap = new Map<
			number,
			{ rate: number; base_ht: number; vat: number; total_ttc: number }
		>()

		for (const item of invoice.items) {
			const rate = item.tva_rate || 0

			// ✅ Récupérer ou créer l'entrée de manière sûre
			let entry = vatBreakdownMap.get(rate)
			if (!entry) {
				entry = { rate, base_ht: 0, vat: 0, total_ttc: 0 }
				vatBreakdownMap.set(rate, entry)
			}

			const lineTotal = item.quantity * item.unit_price_ht
			const lineDiscount = (item as any).line_discount_amount_ht || 0
			const baseHt = lineTotal - lineDiscount

			const vat = (baseHt * rate) / 100
			const ttc = baseHt + vat

			entry.base_ht += baseHt
			entry.vat += vat
			entry.total_ttc += ttc
		}

		return Array.from(vatBreakdownMap.values())
			.map((entry) => ({
				rate: entry.rate,
				base_ht: Math.round(entry.base_ht * 100) / 100,
				vat: Math.round(entry.vat * 100) / 100,
				total_ttc: Math.round(entry.total_ttc * 100) / 100,
			}))
			.sort((a, b) => a.rate - b.rate)
	}

	const vatBreakdown = getVatBreakdown()

	// ✅ Déterminer le titre du document selon son type
	// LOGIQUE: Credit note > Ticket > Facture
	const getDocumentTitle = (): string => {
		if (invoice.invoice_type === 'credit_note') {
			return 'AVOIR'
		}
		if (invoice.invoice_type === 'deposit') {
			return "FACTURE D'ACOMPTE"
		}
		// 🆕 Facture de solde = invoice avec original_invoice_id
		if (invoice.invoice_type === 'invoice' && invoice.original_invoice_id) {
			return 'FACTURE DE SOLDE'
		}
		if (invoice.is_pos_ticket === true || invoice.number?.startsWith('TIK-')) {
			return 'TICKET'
		}
		return 'FACTURE'
	}
	const documentTitle = getDocumentTitle()

	console.log('📄 Titre final du document:', documentTitle)
	const documentLabel =
		documentTitle === 'AVOIR'
			? 'Avoir n°'
			: documentTitle === 'TICKET'
				? 'Ticket n°'
				: documentTitle === "FACTURE D'ACOMPTE"
					? 'Acompte n°'
					: documentTitle === 'FACTURE DE SOLDE'
						? 'Facture de solde n°'
						: 'Facture n°'

	// Une ligne du tableau : insécable, jamais coupée entre deux pages.
	const ligne = (item: InvoiceResponse['items'][number], idx: number) => {
		const key = `${idx}-${item.name}-${item.quantity}-${item.total_ttc}`
		const rowStyle =
			idx % 2 === 1 ? [styles.tableRow, styles.tableRowAlt] : [styles.tableRow]

		const lineDiscount = (item as any).line_discount_value || 0
		const lineDiscountMode = (item as any).line_discount_mode || 'percent'
		const discountText =
			lineDiscount > 0
				? `${lineDiscount.toFixed(2)}${lineDiscountMode === 'percent' ? '%' : '€'}`
				: '-'

		// P.U. TTC net, et prix d'origine barré si la ligne est remisée
		const coef = 1 + Number(item.tva_rate ?? 20) / 100
		const unitTtcNet = round2(Number(item.unit_price_ht ?? 0) * coef)
		const unitTtcBefore = getUnitPriceTtcBeforeDiscount(item)

		return (
			<View style={rowStyle} key={key} wrap={false}>
				<Text style={styles.colDescription}>{item.name}</Text>
				<Text style={styles.colQty}>{item.quantity}</Text>
				{lineDiscount > 0 ? (
					<View style={styles.colUnit}>
						<Text style={styles.colUnitBefore}>{unitTtcBefore.toFixed(2)}</Text>
						<Text>{unitTtcNet.toFixed(2)}</Text>
					</View>
				) : (
					<Text style={styles.colUnit}>{unitTtcNet.toFixed(2)}</Text>
				)}
				<Text style={styles.colDiscount}>{discountText}</Text>
				<Text style={styles.colTva}>{item.tva_rate}%</Text>
				<Text style={styles.colTotal}>{item.total_ttc.toFixed(2)}</Text>
			</View>
		)
	}

	// Mode de règlement, à gauche des totaux.
	const paiement = (() => {
		if (!invoice.is_paid || !invoice.payment_method) return null
		const formatMethod = (method: string, label?: string) =>
			resolvePaymentMethodLabel(method, label, paymentMethods)
		const paidAtLabel = invoice.paid_at
			? new Date(invoice.paid_at).toLocaleDateString('fr-FR', {
					day: '2-digit',
					month: '2-digit',
					year: 'numeric',
				})
			: null
		const splitPayments: {
			method: string
			method_label?: string
			amount: number
		}[] = (invoice as any).split_payments ?? []
		const isSplit =
			(invoice.payment_method as string) === 'multi' && splitPayments.length > 0

		return (
			<View
				style={{
					padding: 6,
					borderWidth: 0.5,
					borderColor: '#ddd',
					borderStyle: 'solid',
					borderRadius: 4,
					gap: 2,
				}}
			>
				<Text style={{ fontSize: 9 }}>
					<Text style={{ fontWeight: 'bold' }}>Mode de règlement : </Text>
					{!isSplit &&
						formatMethod(
							invoice.payment_method,
							(invoice as any).payment_method_label,
						)}
					{paidAtLabel && (
						<Text style={{ color: '#666' }}> — le {paidAtLabel}</Text>
					)}
				</Text>

				{isSplit &&
					splitPayments.map((sp, idx) => (
						<View
							key={`${sp.method}-${sp.method_label ?? ''}-${idx}`}
							style={{
								flexDirection: 'row',
								justifyContent: 'space-between',
								paddingLeft: 8,
							}}
						>
							<Text style={{ fontSize: 9, color: '#444' }}>
								{formatMethod(sp.method, sp.method_label)}
							</Text>
							<Text style={{ fontSize: 9, fontWeight: 'bold' }}>
								{sp.amount.toFixed(2)} €
							</Text>
						</View>
					))}
			</View>
		)
	})()

	// Coordonnées bancaires, à gauche des totaux.
	const banque =
		company?.iban || company?.bic || company?.bank_name ? (
			<View style={styles.bankBlock}>
				<Text style={styles.bankTitle}>Coordonnées bancaires</Text>
				{company?.bank_name && <Text>Banque : {company.bank_name}</Text>}
				{company?.account_holder && (
					<Text>Titulaire : {company.account_holder}</Text>
				)}
				{company?.iban && <Text>IBAN : {company.iban}</Text>}
				{company?.bic && <Text>BIC : {company.bic}</Text>}
			</View>
		) : null

	return (
		<Document>
			<Page size='A4' style={styles.page}>
				<View style={styles.header}>
					{companyLogoUrl && <Image src={companyLogoUrl} style={styles.logo} />}
					<View style={styles.invoiceInfo}>
						<Text style={styles.invoiceTitle}>{documentTitle}</Text>
						<Text style={styles.invoiceInfoLine}>
							{documentLabel} {invoice.number}
						</Text>
						<Text style={styles.invoiceInfoLine}>
							Date : {formatDate(invoice.date)}
						</Text>
						{invoice.due_date && (
							<Text style={styles.invoiceInfoLine}>
								Échéance : {formatDate(invoice.due_date)}
							</Text>
						)}
						{sellerName && (
							<Text style={styles.invoiceInfoLine}>Vendeur : {sellerName}</Text>
						)}
					</View>
				</View>

				{/* ✅ Bloc entreprise + client côte à côte */}
				<View style={styles.headerParties}>
					<View style={styles.headerPartyLeft}>
						{/* logo dans le header uniquement */}
						<Text style={styles.companyName}>{companyName}</Text>
						{addressLine1 && (
							<Text style={styles.companyLine}>{addressLine1}</Text>
						)}
						{addressLine2 && (
							<Text style={styles.companyLine}>{addressLine2}</Text>
						)}
						{addressLine3 && (
							<Text style={styles.companyLine}>{addressLine3}</Text>
						)}
						{contactLine && (
							<Text style={styles.companyLine}>{contactLine}</Text>
						)}
						{websiteLine && (
							<Text style={styles.companyLine}>{websiteLine}</Text>
						)}
					</View>

					<View style={styles.headerPartyRight}>
						<Text style={styles.partyLabel}>Client</Text>
						<View style={styles.customerBlock}>
							{customer?.company && (
								<Text style={styles.customerLine}>
									Société : {customer.company}
								</Text>
							)}
							<Text style={styles.customerLine}>
								Nom : {customer?.name || 'Client inconnu'}
							</Text>
							{(customer as any)?.customer_number && (
								<Text style={styles.customerLine}>
									N° client : {(customer as any).customer_number}
								</Text>
							)}
							{customer?.address && (
								<Text style={styles.customerLine}>{customer.address}</Text>
							)}
							{customer?.email && (
								<Text style={styles.customerLine}>
									Email : {customer.email}
								</Text>
							)}
							{customer?.phone && (
								<Text style={styles.customerLine}>
									Téléphone : {customer.phone}
								</Text>
							)}
						</View>
					</View>
				</View>

				<Text style={styles.sectionTitle}>Détail</Text>
				<View>
					<View style={styles.tableHeader}>
						<Text style={[styles.colDescription, styles.tableHeaderText]}>
							Description
						</Text>
						<Text style={[styles.colQty, styles.tableHeaderText]}>Qté</Text>
						<Text style={[styles.colUnit, styles.tableHeaderText]}>
							P.U. TTC
						</Text>
						<Text style={[styles.colDiscount, styles.tableHeaderText]}>
							Remise
						</Text>
						<Text style={[styles.colTva, styles.tableHeaderText]}>TVA</Text>
						<Text style={[styles.colTotal, styles.tableHeaderText]}>
							Total TTC
						</Text>
					</View>

					{invoice.items.slice(0, -1).map(ligne)}
				</View>

				{/* Tout ce qui suit le tableau est UN bloc insécable, avec la
				    dernière ligne : jamais une page 2 qui ne porterait que les
				    totaux, ou que les mentions légales (vu le 3 décembre 2026). */}
				<View wrap={false}>
					{invoice.items.length > 0 &&
						ligne(
							invoice.items[invoice.items.length - 1],
							invoice.items.length - 1,
						)}
					<View style={styles.recap}>
						<View style={styles.recapGauche}>
							{paiement}
							{banque}
						</View>
						<View style={styles.totalsBlock}>
							{hasDiscounts && (
								<View style={styles.totalsRow}>
									<Text style={styles.totalsLabel}>Sous-total</Text>
									<Text style={styles.totalsValue}>
										{formatCurrency(subTotalBeforeDiscounts)}
									</Text>
								</View>
							)}

							{lineDiscountsTotalTtc > 0 && (
								<View style={styles.totalsRow}>
									<Text style={styles.totalsDiscount}>Remises lignes</Text>
									<Text style={styles.totalsDiscount}>
										-{formatCurrency(lineDiscountsTotalTtc)}
									</Text>
								</View>
							)}

							{cartDiscountTtc > 0 && (
								<View style={styles.totalsRow}>
									<Text style={styles.totalsDiscount}>
										Remise globale
										{cartDiscountMode === 'percent' &&
											cartDiscountValue > 0 &&
											` (${cartDiscountValue}%)`}
									</Text>
									<Text style={styles.totalsDiscount}>
										-{formatCurrency(cartDiscountTtc)}
									</Text>
								</View>
							)}

							<View style={styles.totalsRow}>
								<Text style={styles.totalsLabel}>Total HT</Text>
								<Text style={styles.totalsValue}>
									{formatCurrency(invoice.total_ht)}
								</Text>
							</View>

							{/* ✅ VENTILATION TVA MULTI-TAUX */}
							<View style={styles.totalsTvaSection}>
								{vatBreakdown.length > 1 ? (
									<>
										<View style={styles.totalsRow}>
											<Text style={styles.totalsLabel}>Total TVA</Text>
											<Text style={styles.totalsValue}>
												{formatCurrency(invoice.total_tva)}
											</Text>
										</View>
										{vatBreakdown.map((vb) => (
											<View key={vb.rate} style={styles.totalsRow}>
												<Text style={styles.totalsTvaBreakdown}>
													dont TVA {vb.rate}% sur {vb.base_ht.toFixed(2)} € HT
												</Text>
												<Text style={styles.totalsTvaBreakdown}>
													{vb.vat.toFixed(2)} €
												</Text>
											</View>
										))}
									</>
								) : vatBreakdown.length === 1 ? (
									<View style={styles.totalsRow}>
										<Text style={styles.totalsLabel}>
											TVA {vatBreakdown[0].rate}% sur{' '}
											{vatBreakdown[0].base_ht.toFixed(2)} € HT
										</Text>
										<Text style={styles.totalsValue}>
											{formatCurrency(vatBreakdown[0].vat)}
										</Text>
									</View>
								) : (
									<View style={styles.totalsRow}>
										<Text style={styles.totalsLabel}>TVA</Text>
										<Text style={styles.totalsValue}>
											{formatCurrency(invoice.total_tva)}
										</Text>
									</View>
								)}
							</View>

							<View style={[styles.totalsRow, styles.totalsGrand]}>
								<Text style={styles.totalsGrandText}>Total TTC</Text>
								<Text style={styles.totalsGrandText}>
									{formatCurrency(invoice.total_ttc)}
								</Text>
							</View>
						</View>
					</View>

					{/* 🆕 RÉCAP ACOMPTES */}
					{depositPdfData && (
						<View
							wrap={false}
							style={{
								marginTop: 10,
								padding: 10,
								borderWidth: 0.5,
								borderColor: '#93c5fd',
								borderStyle: 'solid',
								borderRadius: 4,
								backgroundColor: '#eff6ff',
							}}
						>
							{/* ── Facture d'acompte : référence à la facture parente ── */}
							{depositPdfData.type === 'deposit' && (
								<>
									<Text
										style={{
											fontSize: 11,
											fontWeight: 'bold',
											marginBottom: 6,
										}}
									>
										Référence facture principale
									</Text>
									<View
										style={{
											flexDirection: 'row',
											justifyContent: 'space-between',
											marginBottom: 3,
										}}
									>
										<Text style={{ fontSize: 10, color: '#444' }}>
											Facture n° {depositPdfData.parentInvoice.number}
										</Text>
										<Text style={{ fontSize: 10, color: '#444' }}>
											Total :{' '}
											{formatCurrency(depositPdfData.parentInvoice.total_ttc)}
										</Text>
									</View>
									<View
										style={{
											flexDirection: 'row',
											justifyContent: 'space-between',
											marginBottom: 3,
										}}
									>
										<Text style={{ fontSize: 10, color: '#444' }}>
											Acompte{' '}
											{invoice.deposit_percentage
												? `(${invoice.deposit_percentage}%)`
												: ''}
										</Text>
										<Text
											style={{
												fontSize: 10,
												fontWeight: 'bold',
												color: '#1d4ed8',
											}}
										>
											{formatCurrency(invoice.total_ttc)}
										</Text>
									</View>
									<View
										style={{
											flexDirection: 'row',
											justifyContent: 'space-between',
											marginTop: 4,
											paddingTop: 4,
											borderTopWidth: 0.5,
											borderTopColor: '#93c5fd',
											borderTopStyle: 'solid',
										}}
									>
										<Text style={{ fontSize: 10, color: '#444' }}>
											Solde restant après cet acompte
										</Text>
										<Text style={{ fontSize: 10, fontWeight: 'bold' }}>
											{formatCurrency(
												(depositPdfData.parentInvoice.balance_due ?? 0) > 0
													? (depositPdfData.parentInvoice.balance_due ?? 0)
													: depositPdfData.parentInvoice.total_ttc -
															invoice.total_ttc,
											)}
										</Text>
									</View>
								</>
							)}

							{/* ── Facture de solde : récap complet ── */}
							{depositPdfData.type === 'balance' && (
								<>
									<Text
										style={{
											fontSize: 11,
											fontWeight: 'bold',
											marginBottom: 6,
										}}
									>
										Récapitulatif des acomptes
									</Text>
									{/* Facture d'origine */}
									<View
										style={{
											flexDirection: 'row',
											justifyContent: 'space-between',
											marginBottom: 4,
										}}
									>
										<Text style={{ fontSize: 10, color: '#444' }}>
											Facture principale n°{' '}
											{depositPdfData.parentInvoice.number}
										</Text>
										<Text style={{ fontSize: 10 }}>
											{formatCurrency(depositPdfData.parentInvoice.total_ttc)}
										</Text>
									</View>
									{/* Liste des acomptes */}
									{depositPdfData.deposits.map((dep) => (
										<View
											key={dep.id}
											style={{
												flexDirection: 'row',
												justifyContent: 'space-between',
												marginBottom: 2,
											}}
										>
											<Text style={{ fontSize: 10, color: '#1d4ed8' }}>
												Acompte {dep.number} du {formatDate(dep.date)}
												{dep.deposit_percentage
													? ` (${dep.deposit_percentage}%)`
													: ''}
											</Text>
											<Text style={{ fontSize: 10, color: '#1d4ed8' }}>
												-{formatCurrency(dep.total_ttc)}
											</Text>
										</View>
									))}
									{/* Total acomptes */}
									<View
										style={{
											flexDirection: 'row',
											justifyContent: 'space-between',
											marginTop: 4,
											paddingTop: 4,
											borderTopWidth: 0.5,
											borderTopColor: '#93c5fd',
											borderTopStyle: 'solid',
										}}
									>
										<Text style={{ fontSize: 10, color: '#444' }}>
											Total acomptes versés
										</Text>
										<Text style={{ fontSize: 10, color: '#1d4ed8' }}>
											-
											{formatCurrency(
												depositPdfData.parentInvoice.deposits_total_ttc ?? 0,
											)}
										</Text>
									</View>
									{/* Solde = total TTC de la facture de solde */}
									<View
										style={{
											flexDirection: 'row',
											justifyContent: 'space-between',
											marginTop: 3,
										}}
									>
										<Text style={{ fontSize: 11, fontWeight: 'bold' }}>
											Solde à régler
										</Text>
										<Text style={{ fontSize: 11, fontWeight: 'bold' }}>
											{formatCurrency(invoice.total_ttc)}
										</Text>
									</View>
								</>
							)}

							{/* ── Facture parente : récap des acomptes reçus ── */}
							{depositPdfData.type === 'parent' && (
								<>
									<Text
										style={{
											fontSize: 11,
											fontWeight: 'bold',
											marginBottom: 6,
										}}
									>
										Acomptes versés
									</Text>
									{depositPdfData.deposits.map((dep) => (
										<View
											key={dep.id}
											style={{
												flexDirection: 'row',
												justifyContent: 'space-between',
												marginBottom: 2,
											}}
										>
											<Text style={{ fontSize: 10, color: '#1d4ed8' }}>
												{dep.number} du {formatDate(dep.date)}
												{dep.deposit_percentage
													? ` (${dep.deposit_percentage}%)`
													: ''}
												{dep.is_paid ? ' ✓' : ' (en attente)'}
											</Text>
											<Text style={{ fontSize: 10, color: '#1d4ed8' }}>
												{formatCurrency(dep.total_ttc)}
											</Text>
										</View>
									))}
									<View
										style={{
											flexDirection: 'row',
											justifyContent: 'space-between',
											marginTop: 4,
											paddingTop: 4,
											borderTopWidth: 0.5,
											borderTopColor: '#93c5fd',
											borderTopStyle: 'solid',
										}}
									>
										<Text style={{ fontSize: 10 }}>Solde restant</Text>
										<Text style={{ fontSize: 10, fontWeight: 'bold' }}>
											{formatCurrency(invoice.balance_due ?? invoice.total_ttc)}
										</Text>
									</View>
								</>
							)}
						</View>
					)}

					{invoice.notes && (
						<View style={styles.notes}>
							<Text>Notes :</Text>
							<Text>{invoice.notes}</Text>
						</View>
					)}

					{/* ✅ FOOTER LÉGAL + GARANTIES — insécables, ensemble */}
					{(company?.invoice_footer ||
						paymentTermsText ||
						(company as any)?.warranties_text) && (
						<View wrap={false}>
							{(company?.invoice_footer || paymentTermsText) && (
								<View style={styles.footerLegal}>
									{paymentTermsText && <Text>{paymentTermsText}</Text>}
									{company?.invoice_footer && (
										<Text>{company.invoice_footer}</Text>
									)}
								</View>
							)}
							{(company as any)?.warranties_text && (
								<View style={styles.warranties}>
									<Text>{(company as any).warranties_text}</Text>
								</View>
							)}
						</View>
					)}
				</View>

				<PaginationPdf libelle={`${documentLabel} ${invoice.number}`} />
			</Page>
		</Document>
	)
}
