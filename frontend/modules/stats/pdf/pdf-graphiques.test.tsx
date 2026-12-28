// Les deux PDF à graphiques se fabriquent VRAIMENT, y compris aux limites : une
// seule catégorie (tour complet), aucune visite, un seul jour.
//
// `PDF_SORTIE=<dossier>` y dépose les fichiers, pour les regarder.

import { writeFileSync } from 'node:fs'
import { construireListePdf } from '@/lib/export/liste-pdf'
import { tableauDepuis } from '@/lib/export/tableau'
import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'

import type { StatistiquesStock } from '../reports/lib/use-statistiques-stock'
import { StockReportPDF } from '../reports/pdf/StockReportPDF'
import type { StatsWebReponse } from '../useStatsWeb'
import { VisitesSitePDF } from './VisitesSitePDF'

const deposer = (nom: string, pdf: Buffer) => {
	expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')
	const dossier = process.env.PDF_SORTIE
	if (dossier) writeFileSync(`${dossier}/${nom}.pdf`, pdf)
}

const NOMS = [
	'Guitares et basses',
	'Pianos et claviers',
	'Batteries et percussions',
	'Sonorisation',
	'Vents',
	'Cordes frottées',
	'Accessoires',
	'Librairie',
	'Studio',
	'Éclairage',
	'DJ',
	'Câbles',
	'Housses',
	'Divers',
]

function stock(noms: string[]): StatistiquesStock {
	const racines = noms.map((name, i) => ({
		id: `c${i}`,
		name,
		value: 60000 / (i + 1),
		products: 40 + ((i * 37) % 90),
		margin: 25000 / (i + 1.5),
	}))
	const somme = (cle: 'value' | 'products' | 'margin') =>
		racines.reduce((s, r) => s + r[cle], 0)
	return {
		summary: {
			total_products: 3051,
			simple_products: 2990,
			products_in_stock: 1480,
			excluded_products: 1510,
		},
		financial: {
			inventory_value: 195000,
			retail_value: 310000,
			retail_value_ttc: 368000,
			potential_margin: 115000,
			margin_percentage: 59,
			tax_amount: 58000,
			tax_breakdown: {
				'20': {
					rate: 20,
					product_count: 1400,
					inventory_value: 190000,
					retail_value: 300000,
					retail_value_ttc: 360000,
					tax_amount: 60000,
				},
			},
		},
		performance: {
			avg_inventory_per_product: 131,
			avg_retail_per_product: 209,
		},
		categories: {
			rootCategories: racines,
			totals: {
				totalValue: somme('value'),
				totalProducts: somme('products'),
				totalMargin: somme('margin'),
			},
		},
		par_categorie: {},
	}
}

function visites(jours: number, pages: number): StatsWebReponse {
	return {
		from: '2026-11-29',
		to: '2026-12-28',
		site_url: 'https://axemusique.shop',
		totals: { views: 4210, entries: 1388 },
		days: Array.from({ length: jours }, (_, i) => ({
			day: new Date(Date.UTC(2026, 10, 29 + i)).toISOString().slice(0, 10),
			views: 90 + ((i * 53) % 130),
			entries: 30 + ((i * 17) % 40),
		})),
		pages: Array.from({ length: pages }, (_, i) => ({
			kind: i % 3 ? 'product' : 'category',
			slug: `p-${i}`,
			name: `Guitare folk électro-acoustique numéro ${i}`,
			path: `/p/${i}`,
			views: 300 - i * 5,
			entries: 90 - i,
		})) as unknown as StatsWebReponse['pages'],
		sources: pages
			? ([
					{ label: 'Google', entries: 812 },
					{ label: 'Accès direct', entries: 401 },
					{ label: 'facebook.com', entries: 175 },
				] as unknown as StatsWebReponse['sources'])
			: [],
		devices: [
			{ device: 'mobile', views: 2800, share: 66.5 },
			{ device: 'ordinateur', views: 1410, share: 33.5 },
		] as unknown as StatsWebReponse['devices'],
	}
}

describe('les PDF à graphiques', () => {
	it.each([
		['stock', NOMS],
		['stock-une-categorie', ['Guitares']],
	])(
		'rapport de stock : %s',
		async (nom, noms) => {
			deposer(nom, await renderToBuffer(<StockReportPDF stats={stock(noms)} />))
		},
		30_000,
	)

	it.each([
		['visites', 30, 30],
		['visites-vides', 1, 0],
	])(
		'visites du site : %s',
		async (nom, jours, pages) => {
			deposer(
				nom,
				await renderToBuffer(
					<VisitesSitePDF
						data={visites(jours, pages)}
						libelleSorte={{ product: 'Produit', category: 'Rayon' }}
						libelleAppareil={(d) => d}
						entreprise='Axe Musique'
					/>,
				),
			)
		},
		30_000,
	)

	it('une liste, avec son total', () => {
		const doc = construireListePdf({
			titre: 'Factures et avoirs',
			sousTitres: ['Axe Musique', 'Du 01/12/2026 au 28/12/2026'],
			tableaux: [
				tableauDepuis(
					'Factures et avoirs',
					[
						{
							titre: 'Numéro',
							pdf: 15,
							valeur: (i: number) => `FAC-2026-${i}`,
						},
						{
							titre: 'Client',
							pdf: 24,
							valeur: (i) =>
								`Conservatoire municipal de musique et de danse numéro ${i}`,
						},
						{
							titre: 'Total TTC',
							pdf: 11,
							format: 'euros',
							valeur: (i) => i * 137.5,
						},
					],
					Array.from({ length: 60 }, (_, i) => i),
					['Total', null, 1234.5],
				),
			],
		})
		deposer('liste', Buffer.from(doc.output('arraybuffer')))
	})
})
