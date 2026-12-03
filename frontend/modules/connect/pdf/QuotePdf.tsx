// frontend/modules/connect/components/QuotePdf.tsx
// ✅ VERSION HARMONISÉE - Même template qu'InvoicePdf
// ✅ Logo en haut à gauche dans le header
// ✅ Entreprise + Client côte à côte
// ✅ Support TVA multi-taux avec vat_breakdown stocké
// ✅ Affichage des remises

import type { QuoteResponse } from '@/lib/types/invoice.types'
import {
	Document,
	Image,
	Page,
	StyleSheet,
	Text,
	View,
} from '@react-pdf/renderer'
import { getUnitPriceTtcBeforeDiscount } from '../utils/formatters'
import { MARGES_PAGE_PAGINEE, PaginationPdf } from './pagination-pdf'

// Type flexible pour le client
interface CustomerInfo {
	id?: string
	name?: string
	email?: string
	phone?: string
	address?: string
	company?: string
}

// Type flexible pour l'entreprise
interface CompanyInfo {
	id?: string
	name?: string
	trade_name?: string
	logo?: string
	address_line1?: string
	address_line2?: string
	zip_code?: string
	city?: string
	country?: string
	legal_form?: string
	share_capital?: number
	siren?: string
	siret?: string
	rcs?: string
	ape_naf?: string
	vat_number?: string
	phone?: string
	email?: string
	website?: string
	iban?: string
	bic?: string
	bank_name?: string
	account_holder?: string
	invoice_footer?: string
	default_payment_terms_days?: number
}

// ✅ Type pour la ventilation TVA
interface VatBreakdown {
	rate: number
	base_ht: number
	vat: number
	total_ttc: number
}

const styles = StyleSheet.create({
	// Mise en page resserrée le 3 décembre 2026 (pagination.test.tsx).
	page: {
		paddingHorizontal: 36,
		...MARGES_PAGE_PAGINEE,
		fontSize: 11,
		fontFamily: 'Helvetica',
		lineHeight: 1.3,
	},

	// HEADER : logo à gauche + infos devis à droite
	header: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'flex-start',
		marginBottom: 6,
		paddingBottom: 6,
		borderBottomWidth: 1,
		borderBottomColor: '#ddd',
		borderBottomStyle: 'solid',
	},
	logo: {
		width: 64,
		height: 64,
		objectFit: 'contain',
	},
	quoteInfo: {
		alignItems: 'flex-end',
	},
	quoteTitle: {
		fontSize: 20,
		fontWeight: 'bold',
		marginBottom: 4,
		color: '#2563eb',
	},
	quoteInfoLine: {
		fontSize: 11,
	},
	validityBadge: {
		marginTop: 4,
		padding: 4,
		backgroundColor: '#dbeafe',
		borderRadius: 4,
	},
	validityText: {
		fontSize: 9,
		color: '#1e40af',
		textAlign: 'center',
	},

	// BLOC ENTREPRISE + CLIENT CÔTE À CÔTE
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
	companyName: {
		fontSize: 16,
		fontWeight: 'bold',
		marginBottom: 2,
	},
	companyLine: {
		fontSize: 10,
		color: '#444',
	},
	customerBlock: {
		marginBottom: 4,
		fontSize: 11,
	},
	customerLine: {
		fontSize: 11,
	},

	// SECTION TITRE
	sectionTitle: {
		fontSize: 12,
		fontWeight: 'bold',
		marginBottom: 4,
		marginTop: 6,
	},

	// TABLE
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

	// TOTAUX
	// La mention « ce document est un devis » à GAUCHE des totaux : la zone
	// restait vide.
	recap: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		marginTop: 10,
		gap: 12,
	},
	recapGauche: {
		flex: 1,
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

	// NOTES
	notes: {
		marginTop: 10,
		fontSize: 10,
		color: '#555',
	},

	// DISCLAIMER
	disclaimerText: {
		fontSize: 8,
		color: '#666',
		fontStyle: 'italic',
	},

	// SIGNATURE
	signatureBlock: {
		marginTop: 10,
		flexDirection: 'row',
		justifyContent: 'space-between',
	},
	signatureBox: {
		width: '45%',
		padding: 6,
		borderWidth: 0.5,
		borderColor: '#ddd',
		borderStyle: 'solid',
		borderRadius: 4,
		minHeight: 46,
	},
	signatureTitle: {
		fontSize: 10,
		fontWeight: 'bold',
		marginBottom: 2,
	},
	signatureSubtitle: {
		fontSize: 9,
		color: '#666',
	},

	// FOOTER
	footerLegal: {
		marginTop: 10,
		fontSize: 8,
		color: '#444',
		borderTopWidth: 0.5,
		borderTopColor: '#ddd',
		borderTopStyle: 'solid',
		paddingTop: 5,
	},
})

export interface QuotePdfProps {
	quote: QuoteResponse
	customer?: CustomerInfo
	company?: CompanyInfo
	companyLogoUrl?: string | null
}

export function QuotePdfDocument({
	quote,
	customer,
	company,
	companyLogoUrl,
}: QuotePdfProps) {
	const formatCurrency = (amount: number | string) => {
		const num = typeof amount === 'string' ? Number.parseFloat(amount) : amount
		if (!Number.isFinite(num)) return '0,00 €'

		const fixed = Math.abs(num).toFixed(2)
		const [intPart, decPart] = fixed.split('.')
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
	const sellerName = quote.seller_name || ''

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

	// Remises
	const cartDiscountMode = (quote as any).cart_discount_mode || ''
	const cartDiscountValue = (quote as any).cart_discount_value || 0
	const cartDiscountTtc = (quote as any).cart_discount_ttc || 0
	const lineDiscountsTotalTtc = (quote as any).line_discounts_total_ttc || 0
	const hasDiscounts = lineDiscountsTotalTtc > 0 || cartDiscountTtc > 0
	const subTotalBeforeDiscounts =
		quote.total_ttc + lineDiscountsTotalTtc + cartDiscountTtc

	// Ventilation TVA
	const getVatBreakdown = (): VatBreakdown[] => {
		const storedBreakdown = (quote as any).vat_breakdown as
			| VatBreakdown[]
			| undefined
		if (
			storedBreakdown &&
			Array.isArray(storedBreakdown) &&
			storedBreakdown.length > 0
		) {
			return storedBreakdown.sort((a, b) => a.rate - b.rate)
		}

		const vatBreakdownMap = new Map<number, VatBreakdown>()
		for (const item of quote.items) {
			const rate = item.tva_rate
			const lineTotal = item.quantity * item.unit_price_ht
			const lineDiscount = (item as any).line_discount_amount_ht || 0
			const baseHt = lineTotal - lineDiscount
			const vat = (baseHt * rate) / 100
			const ttc = baseHt + vat
			let entry = vatBreakdownMap.get(rate)
			if (!entry) {
				entry = { rate, base_ht: 0, vat: 0, total_ttc: 0 }
				vatBreakdownMap.set(rate, entry)
			}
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

	// Une ligne du tableau : insécable, jamais coupée entre deux pages.
	const ligne = (item: QuoteResponse['items'][number], idx: number) => {
		const key = `${idx}-${item.name}-${item.quantity}-${item.total_ttc}`
		const rowStyle =
			idx % 2 === 1 ? [styles.tableRow, styles.tableRowAlt] : [styles.tableRow]
		const lineDiscount = (item as any).line_discount_value || 0
		const lineDiscountMode = (item as any).line_discount_mode || 'percent'
		const discountText =
			lineDiscount > 0
				? `${lineDiscount.toFixed(2)}${lineDiscountMode === 'percent' ? '%' : '€'}`
				: '-'

		return (
			<View style={rowStyle} key={key} wrap={false}>
				<View style={styles.colDescription}>
					<Text>{item.name}</Text>
					{(item as any).brand_name && (
						<Text style={{ fontSize: 8, color: '#888' }}>
							{(item as any).brand_name}
						</Text>
					)}
				</View>
				<Text style={styles.colQty}>{item.quantity}</Text>
				<Text style={styles.colUnit}>
					{getUnitPriceTtcBeforeDiscount(item).toFixed(2)}
				</Text>
				<Text style={styles.colDiscount}>{discountText}</Text>
				<Text style={styles.colTva}>{item.tva_rate}%</Text>
				<Text style={styles.colTotal}>{item.total_ttc.toFixed(2)}</Text>
			</View>
		)
	}

	return (
		<Document>
			<Page size='A4' style={styles.page}>
				{/* HEADER : logo à gauche + infos devis à droite */}
				<View style={styles.header}>
					{companyLogoUrl && <Image src={companyLogoUrl} style={styles.logo} />}
					<View style={styles.quoteInfo}>
						<Text style={styles.quoteTitle}>DEVIS</Text>
						<Text style={styles.quoteInfoLine}>Devis n° {quote.number}</Text>
						<Text style={styles.quoteInfoLine}>
							Date : {formatDate(quote.date)}
						</Text>
						{sellerName && (
							<Text style={styles.quoteInfoLine}>Vendeur : {sellerName}</Text>
						)}
						{quote.valid_until && (
							<View style={styles.validityBadge}>
								<Text style={styles.validityText}>
									Valide jusqu'au {formatDate(quote.valid_until)}
								</Text>
							</View>
						)}
					</View>
				</View>

				{/* ENTREPRISE + CLIENT CÔTE À CÔTE */}
				<View style={styles.headerParties}>
					<View style={styles.headerPartyLeft}>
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
						{legalLines.map((line) => (
							<Text key={line} style={styles.companyLine}>
								{line}
							</Text>
						))}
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

				{/* TABLEAU DES LIGNES */}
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

					{quote.items.slice(0, -1).map(ligne)}
				</View>

				{/* Tout ce qui suit le tableau (totaux, notes, signatures, mentions)
				    est UN bloc insécable, avec la dernière ligne : jamais une
				    page 2 qui ne porterait que des signatures ou des mentions. */}
				<View wrap={false}>
					{quote.items.length > 0 &&
						ligne(quote.items[quote.items.length - 1], quote.items.length - 1)}
					<View style={styles.recap}>
						<View style={styles.recapGauche}>
							<Text style={styles.disclaimerText}>
								Ce document est un devis et ne constitue pas une facture. Les
								prix indiqués sont valables jusqu'à la date de validité
								mentionnée ci-dessus. Passé ce délai, nous nous réservons le
								droit de modifier les tarifs.
							</Text>
						</View>
						{/* TOTAUX */}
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
									{formatCurrency(quote.total_ht)}
								</Text>
							</View>

							<View style={styles.totalsTvaSection}>
								{vatBreakdown.length > 1 ? (
									<>
										<View style={styles.totalsRow}>
											<Text style={styles.totalsLabel}>Total TVA</Text>
											<Text style={styles.totalsValue}>
												{formatCurrency(quote.total_tva)}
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
											{formatCurrency(quote.total_tva)}
										</Text>
									</View>
								)}
							</View>

							<View style={[styles.totalsRow, styles.totalsGrand]}>
								<Text style={styles.totalsGrandText}>Total TTC</Text>
								<Text style={styles.totalsGrandText}>
									{formatCurrency(quote.total_ttc)}
								</Text>
							</View>
						</View>
					</View>

					{/* NOTES */}
					{quote.notes && (
						<View style={styles.notes}>
							<Text>Notes :</Text>
							<Text>{quote.notes}</Text>
						</View>
					)}

					{/* BLOC SIGNATURE */}
					<View style={styles.signatureBlock} wrap={false}>
						<View style={styles.signatureBox}>
							<Text style={styles.signatureTitle}>Bon pour accord</Text>
							<Text style={styles.signatureSubtitle}>
								Date et signature du client
							</Text>
						</View>
						<View style={styles.signatureBox}>
							<Text style={styles.signatureTitle}>Pour {companyName}</Text>
							<Text style={styles.signatureSubtitle}>Signature</Text>
						</View>
					</View>

					{/* PIED DE PAGE */}
					{(company?.invoice_footer || company?.default_payment_terms_days) && (
						<View style={styles.footerLegal} wrap={false}>
							{company?.default_payment_terms_days && (
								<Text>
									Conditions de paiement : {company.default_payment_terms_days}{' '}
									jours après acceptation.
								</Text>
							)}
							{company?.invoice_footer && <Text>{company.invoice_footer}</Text>}
						</View>
					)}
				</View>

				<PaginationPdf libelle={`Devis n° ${quote.number}`} />
			</Page>
		</Document>
	)
}
