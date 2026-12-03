// frontend/modules/connect/pdf/pagination.test.tsx
//
// GARDIEN — pagination des factures, devis et bons de commande.
//
// Rend VRAIMENT les trois documents (`renderToBuffer`) avec 1 à 45 lignes et
// compte les pages. Il ne voit pas la mise en page à l'œil ; il garde trois
// promesses : le nombre de pages ne recule jamais quand on ajoute une ligne,
// une fiche complète tient son nombre de lignes sur une page, et 45 lignes
// tiennent en deux pages.

import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'
import { InvoicePdfDocument } from './InvoicePdf'
import { OrderPdfDocument } from './OrderPdf'
import { QuotePdfDocument } from './QuotePdf'

const pages = (pdf: Buffer) =>
	(pdf.toString('latin1').match(/\/Type\s*\/Page\b(?!s)/g) ?? []).length

const company: any = {
	name: 'Axe Musique',
	address_line1: '12 rue des Lilas',
	zip_code: '75000',
	city: 'Paris',
	siret: '123 456 789 00012',
	vat_number: 'FR12345678901',
	email: 'contact@exemple.fr',
	phone: '01 02 03 04 05',
	iban: 'FR76 0000 0000 0000 0000 0000 000',
	bic: 'BANKFRPP',
	bank_name: 'Banque',
	account_holder: 'Axe Musique',
	invoice_footer:
		'Pénalités de retard : trois fois le taux d’intérêt légal. Indemnité forfaitaire pour frais de recouvrement : 40 €.',
	warranties_text:
		'Garantie légale de conformité de deux ans et garantie des vices cachés.',
	default_payment_terms_days: 30,
}

const customer: any = {
	name: 'Jeanne Martin',
	company: 'Conservatoire',
	customer_number: 'C-0042',
	address: '3 avenue de la Gare, 69000 Lyon',
	email: 'jeanne@exemple.fr',
	phone: '06 00 00 00 00',
	payment_terms: '30_days',
}

const lignes = (n: number) =>
	Array.from({ length: n }, (_, i) => ({
		name: `Guitare électro-acoustique modèle ${i + 1}`,
		description: `Guitare électro-acoustique modèle ${i + 1}`,
		quantity: 1,
		unit_price_ht: 100 + i,
		tva_rate: 20,
		vat_rate: 0.2,
		total_ht: 100 + i,
		total_ttc: (100 + i) * 1.2,
	}))

const totaux = { total_ht: 1000, total_tva: 200, total_ttc: 1200 }

const documents = {
	facture: (n: number) => (
		<InvoicePdfDocument
			invoice={
				{
					...totaux,
					number: 'FAC-2026-000123',
					invoice_type: 'invoice',
					date: '2026-12-03',
					due_date: '2027-01-02',
					items: lignes(n),
					notes: 'Livraison au magasin.',
					is_paid: true,
					payment_method: 'cb',
					paid_at: '2026-12-03',
				} as any
			}
			customer={customer}
			company={company}
		/>
	),
	devis: (n: number) => (
		<QuotePdfDocument
			quote={
				{
					...totaux,
					number: 'DEV-2026-000045',
					date: '2026-12-03',
					valid_until: '2027-01-03',
					items: lignes(n),
					notes: 'Délai : deux semaines.',
				} as any
			}
			customer={customer}
			company={company}
		/>
	),
	commande: (n: number) => (
		<OrderPdfDocument
			order={{
				...totaux,
				number: 'BC-2026-000012',
				created: '2026-12-03 10:00:00',
				items: lignes(n),
				notes: 'Commande fournisseur.',
			}}
			customer={customer}
			company={company}
			companyLogoUrl={null}
		/>
	),
}

async function comptes(
	fabrique: (n: number) => JSX.Element,
	max = 45,
): Promise<number[]> {
	const out: number[] = []
	for (let n = 1; n <= max; n++) {
		out.push(pages(await renderToBuffer(fabrique(n))))
	}
	return out
}

// Mesuré le 3 décembre 2026 avec la fiche complète ci-dessus. Avant le
// resserrement : la facture passait sur 2 pages dès 4 lignes (3 pages dès 37),
// le devis dès 9, le bon de commande dès 15.
const LIGNES_SUR_UNE_PAGE = { facture: 14, devis: 14, commande: 18 }

describe.each(Object.entries(documents))('%s', (nom, fabrique) => {
	it('tient sa première page, ne recule jamais, et 45 lignes en 2 pages', async () => {
		const c = await comptes(fabrique)
		for (let i = 1; i < c.length; i++)
			expect(c[i]).toBeGreaterThanOrEqual(c[i - 1])
		const seuil = LIGNES_SUR_UNE_PAGE[nom as keyof typeof LIGNES_SUR_UNE_PAGE]
		expect(c[seuil - 1]).toBe(1)
		expect(c[44]).toBe(2)
	}, 120_000)
})
