// L'export REPREND les nombres du serveur : des totaux volontairement faux
// doivent en ressortir tels quels.

import { describe, expect, it } from 'vitest'

import { tableauxRapportStock } from './tableaux-stock'
import type { DetailStock } from './use-detail-stock'
import type { StatistiquesStock } from './use-statistiques-stock'

const stats = {
	summary: {
		total_products: 10,
		simple_products: 9,
		products_in_stock: 5,
		excluded_products: 4,
	},
	financial: {
		inventory_value: 111,
		retail_value: 222,
		retail_value_ttc: 333,
		potential_margin: 44,
		margin_percentage: 20,
		tax_amount: 55,
		tax_breakdown: {},
	},
	performance: { avg_inventory_per_product: 0, avg_retail_per_product: 0 },
	categories: {
		rootCategories: [
			{ id: 'a', name: 'Guitares', value: 1, products: 1, margin: 1 },
		],
		totals: { totalValue: 999, totalProducts: 77, totalMargin: 888 },
	},
	par_categorie: {},
} satisfies StatistiquesStock

const detail: DetailStock = {
	groups: [
		{
			category_id: 'a',
			category_name: 'Guitares',
			lines: [
				{
					id: 'p',
					sku: 'REF',
					designation: 'Folk',
					stock: 2,
					purchase_price: 50,
					price_ht: 100,
					price_ttc: 120,
					tax_rate: 20,
					inventory_value: 100,
					retail_value: 200,
					margin: 100,
				},
			],
			product_count: 1,
			inventory_value: 100,
			retail_value: 200,
			margin: 100,
		},
	],
	totals: {
		product_count: 7,
		inventory_value: 700,
		retail_value: 1400,
		margin: 701,
	},
	simplified: false,
}

describe('le rapport de stock en tableaux', () => {
	it('reprend les totaux du serveur sans les recalculer', () => {
		const tableaux = tableauxRapportStock(
			stats,
			detail,
			undefined,
			'2026-12-28',
		)
		const parNom = (nom: string) => tableaux.find((f) => f.nom === nom)
		expect(parNom('Par catégorie')?.pied).toEqual(['Total', 77, 999, 888])
		expect(parNom('Sous-totaux')?.pied).toEqual(['Total', 7, 700, 1400, 701])
	})

	it('met les produits en tête du rapport détaillé, et seulement là', () => {
		const noms = (d: DetailStock | null) =>
			tableauxRapportStock(stats, d, undefined, '2026-12-28').map((f) => f.nom)
		expect(noms(detail)[0]).toBe('Produits')
		expect(noms({ ...detail, simplified: true })[0]).toBe('Sous-totaux')
		expect(noms(null)).toEqual(['Synthèse', 'Par catégorie', 'Par taux de TVA'])
	})
})
