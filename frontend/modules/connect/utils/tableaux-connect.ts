// frontend/modules/connect/utils/tableaux-connect.ts
//
// Clients, factures, devis, bons de commande et tickets à exporter. Les
// montants sont ceux des documents enregistrés, recopiés tels quels, et AUCUN
// total n'est posé : un dossier acompte / solde, ou un avoir, ne se somme pas
// naïvement (CLAUDE.md). Le chiffre d'affaires se lit dans le journal des
// ventes et dans le Z.

import { type Tableau, tableauDepuis } from '@/lib/export/tableau'
import type { OrderResponse } from '@/lib/queries/orders'
import {
	type InvoiceResponse,
	type QuoteResponse,
	getInvoiceTypeLabel,
	isOverdue,
} from '@/lib/types/invoice.types'

import { ORDER_STATUS_LABELS } from '../types/order'
import { formatPaymentTerms } from './formatters'
import {
	getCustomerTypeDisplay,
	getInvoiceStatus,
	getQuoteStatus,
	normalizeTags,
} from './statusConfig'

export interface ClientExporte {
	customer_number?: string
	name: string
	company?: string
	customer_type?: string
	email?: string
	phone?: string
	address?: string
	payment_terms?: string
	tags?: unknown
	notes?: string
	created?: string
}

type Personne = { name?: string; username?: string; email?: string }
const nomDe = (p?: Personne) => p?.name || p?.username || p?.email

export function tableauxClients(clients: readonly ClientExporte[]): Tableau[] {
	return [
		tableauDepuis(
			'Clients',
			[
				{ titre: 'N° client', pdf: 10, valeur: (c) => c.customer_number },
				{ titre: 'Nom', pdf: 22, valeur: (c) => c.name },
				{ titre: 'Société', pdf: 18, valeur: (c) => c.company },
				{
					titre: 'Type',
					pdf: 12,
					valeur: (c) =>
						getCustomerTypeDisplay(c.customer_type || undefined).label,
				},
				{ titre: 'E-mail', pdf: 26, valeur: (c) => c.email },
				{ titre: 'Téléphone', pdf: 13, valeur: (c) => c.phone },
				{ titre: 'Adresse', pdf: 32, valeur: (c) => c.address },
				{
					titre: 'Délai de paiement',
					valeur: (c) =>
						c.payment_terms ? formatPaymentTerms(c.payment_terms) : null,
				},
				{ titre: 'Profils', valeur: (c) => normalizeTags(c.tags).join(', ') },
				{ titre: 'Notes', valeur: (c) => c.notes },
				{ titre: 'Créé le', valeur: (c) => c.created, format: 'date' },
			],
			clients,
		),
	]
}

export function tableauxFactures(
	factures: readonly InvoiceResponse[],
	libelleMoyen: (facture: InvoiceResponse) => string,
): Tableau[] {
	return [
		tableauDepuis(
			'Factures et avoirs',
			[
				{ titre: 'Numéro', pdf: 15, valeur: (f) => f.number },
				{
					titre: 'Type',
					pdf: 8,
					valeur: (f) => getInvoiceTypeLabel(f.invoice_type) ?? f.invoice_type,
				},
				{ titre: 'Date', pdf: 10, valeur: (f) => f.date, format: 'date' },
				{
					titre: 'Échéance',
					pdf: 10,
					valeur: (f) => f.due_date,
					format: 'date',
				},
				{
					titre: 'Client',
					pdf: 24,
					valeur: (f) => f.expand?.customer?.name,
				},
				{
					titre: 'Société',
					valeur: (f) => f.expand?.customer?.company,
				},
				{ titre: 'Vendeur', pdf: 14, valeur: (f) => nomDe(f.expand?.sold_by) },
				{
					titre: 'Statut',
					pdf: 10,
					valeur: (f) => getInvoiceStatus(f.status).label,
				},
				{
					titre: 'Règlement',
					pdf: 10,
					// Un avoir ou un brouillon n'attend aucun règlement du client.
					valeur: (f) =>
						f.invoice_type === 'credit_note' || f.status === 'draft'
							? null
							: f.is_paid
								? 'Payée'
								: isOverdue(f)
									? 'En retard'
									: 'En attente',
				},
				{ titre: 'Payée le', valeur: (f) => f.paid_at, format: 'date' },
				{ titre: 'Moyen', pdf: 13, valeur: (f) => libelleMoyen(f) },
				{
					titre: 'Total HT',
					pdf: 11,
					valeur: (f) => f.total_ht,
					format: 'euros',
				},
				{ titre: 'TVA', pdf: 10, valeur: (f) => f.total_tva, format: 'euros' },
				{
					titre: 'Total TTC',
					pdf: 11,
					valeur: (f) => f.total_ttc,
					format: 'euros',
				},
				{
					titre: "Document d'origine",
					valeur: (f) => f.expand?.original_invoice_id?.number,
				},
			],
			factures,
		),
	]
}

export function tableauxDevis(devis: readonly QuoteResponse[]): Tableau[] {
	return [
		tableauDepuis(
			'Devis',
			[
				{ titre: 'Numéro', pdf: 15, valeur: (d) => d.number },
				{ titre: 'Date', pdf: 10, valeur: (d) => d.date, format: 'date' },
				{
					titre: 'Validité',
					pdf: 10,
					valeur: (d) => d.valid_until,
					format: 'date',
				},
				{
					titre: 'Client',
					pdf: 26,
					valeur: (d) => d.expand?.customer?.name,
				},
				{
					titre: 'Société',
					valeur: (d) => d.expand?.customer?.company,
				},
				{
					titre: 'Vendeur',
					pdf: 15,
					valeur: (d) => nomDe(d.expand?.issued_by),
				},
				{
					titre: 'Statut',
					pdf: 10,
					valeur: (d) => getQuoteStatus(d.status).label,
				},
				{
					titre: 'Total HT',
					pdf: 11,
					valeur: (d) => d.total_ht,
					format: 'euros',
				},
				{ titre: 'TVA', pdf: 10, valeur: (d) => d.total_tva, format: 'euros' },
				{
					titre: 'Total TTC',
					pdf: 11,
					valeur: (d) => d.total_ttc,
					format: 'euros',
				},
				{
					titre: 'Facture liée',
					pdf: 15,
					valeur: (d) => d.expand?.generated_invoice_id?.number,
				},
			],
			devis,
		),
	]
}

export function tableauxCommandes(
	commandes: readonly OrderResponse[],
): Tableau[] {
	return [
		tableauDepuis(
			'Bons de commande',
			[
				{ titre: 'Référence', pdf: 15, valeur: (c) => c.number },
				{ titre: 'Date', pdf: 10, valeur: (c) => c.created, format: 'date' },
				{ titre: 'Client', pdf: 32, valeur: (c) => c.customer_name },
				{
					titre: 'Statut',
					pdf: 11,
					valeur: (c) => ORDER_STATUS_LABELS[c.status] ?? c.status,
				},
				{
					titre: 'Total HT',
					pdf: 11,
					valeur: (c) => c.total_ht,
					format: 'euros',
				},
				{ titre: 'TVA', pdf: 10, valeur: (c) => c.total_tva, format: 'euros' },
				{
					titre: 'Total TTC',
					pdf: 11,
					valeur: (c) => c.total_ttc,
					format: 'euros',
				},
				{
					titre: 'Origine',
					pdf: 12,
					valeur: (c) => (c.source_quote_id ? 'Depuis devis' : 'Manuel'),
				},
			],
			commandes,
		),
	]
}

export function tableauxTickets(
	tickets: readonly InvoiceResponse[],
	libelleMoyen: (ticket: InvoiceResponse) => string,
): Tableau[] {
	return [
		tableauDepuis(
			'Tickets de caisse',
			[
				{ titre: 'Numéro', pdf: 16, valeur: (t) => t.number },
				{
					titre: 'Type',
					pdf: 7,
					valeur: (t) =>
						t.invoice_type === 'credit_note' ? 'Avoir' : 'Ticket',
				},
				{
					titre: 'Date et heure',
					pdf: 15,
					valeur: (t) => t.created,
					format: 'dateheure',
				},
				{ titre: 'Vendeur', pdf: 14, valeur: (t) => nomDe(t.expand?.sold_by) },
				{
					titre: 'Articles',
					pdf: 42,
					valeur: (t) =>
						(t.items ?? [])
							.map((l) => `${l.quantity} × ${l.name || 'Article'}`)
							.join(' ; '),
				},
				{ titre: 'Paiement', pdf: 14, valeur: (t) => libelleMoyen(t) },
				{
					titre: 'Total HT',
					pdf: 11,
					valeur: (t) => t.total_ht,
					format: 'euros',
				},
				{ titre: 'TVA', pdf: 9, valeur: (t) => t.total_tva, format: 'euros' },
				{
					titre: 'Total TTC',
					pdf: 11,
					valeur: (t) => t.total_ttc,
					format: 'euros',
				},
				{
					titre: 'Remboursé',
					pdf: 11,
					valeur: (t) => t.credit_notes_total || null,
					format: 'euros',
				},
				{
					titre: 'Facturé',
					valeur: (t) => (t.converted_to_invoice ? 'Oui' : null),
				},
			],
			tickets,
		),
	]
}
