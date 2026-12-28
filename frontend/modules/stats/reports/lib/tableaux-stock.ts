// frontend/modules/stats/reports/lib/tableaux-stock.ts
//
// Le rapport de stock à exporter. Mêmes données que le PDF — les deux
// réponses des routes Go — et même règle : RIEN n'est additionné ici. Les
// sous-totaux et le total de la dernier tableau viennent du serveur.

import {
	type Cellule,
	type FormatCellule,
	type Tableau,
	tableauDepuis,
} from '@/lib/export/tableau'

import type {
	DetailStock,
	GroupeDetailStock,
	LigneDetailStock,
} from './use-detail-stock'
import type { StatistiquesStock } from './use-statistiques-stock'

interface Entreprise {
	name?: string
	address?: string
	siret?: string
}

export function tableauxRapportStock(
	stats: StatistiquesStock,
	detail: DetailStock | null,
	entreprise: Entreprise | undefined,
	jour: string,
): Tableau[] {
	const { summary, financial, categories } = stats
	const euros = (valeur: number): Cellule => ({ valeur, format: 'euros' })
	const nombre = (valeur: number): Cellule => ({ valeur, format: 'nombre' })

	const indicateurs: [string, Cellule][] = [
		...(entreprise?.name
			? ([['Entreprise', entreprise.name]] as [string, Cellule][])
			: []),
		...(entreprise?.address
			? ([['Adresse', entreprise.address]] as [string, Cellule][])
			: []),
		...(entreprise?.siret
			? ([['SIRET', entreprise.siret]] as [string, Cellule][])
			: []),
		['Date du rapport', { valeur: jour, format: 'date' as FormatCellule }],
		['Produits au catalogue', nombre(summary.total_products)],
		['Produits en stock', nombre(summary.products_in_stock)],
		['Produits exclus', nombre(summary.excluded_products)],
		["Valeur du stock (prix d'achat HT)", euros(financial.inventory_value)],
		['Valeur de vente HT', euros(financial.retail_value)],
		['Valeur de vente TTC', euros(financial.retail_value_ttc)],
		['Marge potentielle HT', euros(financial.potential_margin)],
		[
			'Taux de marge',
			{ valeur: financial.margin_percentage, format: 'pourcent' },
		],
		['TVA théorique sur le stock', euros(financial.tax_amount)],
		[
			'À savoir',
			'La TVA est celle que le stock porterait s’il était vendu : ce n’est pas une TVA collectée ni déclarable.',
		],
	]

	const tableaux: Tableau[] = [
		tableauDepuis(
			'Synthèse',
			[
				{ titre: 'Indicateur', valeur: (l) => l[0] },
				{ titre: 'Valeur', valeur: (l) => l[1] },
			],
			indicateurs,
		),
		tableauDepuis(
			'Par catégorie',
			[
				{ titre: 'Catégorie', valeur: (c) => c.name },
				{ titre: 'Produits', valeur: (c) => c.products, format: 'nombre' },
				{
					titre: 'Valeur du stock HT',
					valeur: (c) => c.value,
					format: 'euros',
				},
				{
					titre: 'Marge potentielle HT',
					valeur: (c) => c.margin,
					format: 'euros',
				},
			],
			categories.rootCategories,
			[
				'Total',
				categories.totals.totalProducts,
				categories.totals.totalValue,
				categories.totals.totalMargin,
			],
		),
		tableauDepuis(
			'Par taux de TVA',
			[
				{ titre: 'Taux', valeur: (t) => t.rate, format: 'pourcent' },
				{
					titre: 'Produits',
					valeur: (t) => t.product_count,
					format: 'nombre',
				},
				{
					titre: 'Valeur du stock HT',
					valeur: (t) => t.inventory_value,
					format: 'euros',
				},
				{
					titre: 'Vente HT',
					valeur: (t) => t.retail_value,
					format: 'euros',
				},
				{
					titre: 'Vente TTC',
					valeur: (t) => t.retail_value_ttc,
					format: 'euros',
				},
				{
					titre: 'TVA théorique',
					valeur: (t) => t.tax_amount,
					format: 'euros',
				},
			],
			Object.values(financial.tax_breakdown).sort((a, b) => a.rate - b.rate),
		),
	]

	return detail ? [...tableauxDetail(detail), ...tableaux] : tableaux
}

function tableauxDetail(detail: DetailStock): Tableau[] {
	const lignes: { categorie: string; produit: LigneDetailStock }[] =
		detail.groups.flatMap((g) =>
			(g.lines ?? []).map((produit) => ({
				categorie: g.category_name,
				produit,
			})),
		)
	const total: Cellule[] = [
		'Total',
		detail.totals.product_count,
		detail.totals.inventory_value,
		detail.totals.retail_value,
		detail.totals.margin,
	]

	const tableaux: Tableau[] = []
	// En mode simplifié le serveur n'envoie aucune ligne de produit.
	if (!detail.simplified) {
		tableaux.push(
			tableauDepuis(
				'Produits',
				[
					{ titre: 'Catégorie', valeur: (l) => l.categorie },
					{ titre: 'Référence', valeur: (l) => l.produit.sku },
					{
						titre: 'Désignation',
						valeur: (l) => l.produit.designation,
					},
					{ titre: 'Stock', valeur: (l) => l.produit.stock, format: 'nombre' },
					{
						titre: 'Achat HT',
						valeur: (l) => l.produit.purchase_price,
						format: 'euros',
					},
					{
						titre: 'Vente HT',
						valeur: (l) => l.produit.price_ht,
						format: 'euros',
					},
					{
						titre: 'Vente TTC',
						valeur: (l) => l.produit.price_ttc,
						format: 'euros',
					},
					{
						titre: 'TVA',
						valeur: (l) => l.produit.tax_rate,
						format: 'pourcent',
					},
					{
						titre: 'Valeur du stock HT',
						valeur: (l) => l.produit.inventory_value,
						format: 'euros',
					},
					{
						titre: 'Valeur de vente HT',
						valeur: (l) => l.produit.retail_value,
						format: 'euros',
					},
					{
						titre: 'Marge HT',
						valeur: (l) => l.produit.margin,
						format: 'euros',
					},
				],
				lignes,
			),
		)
	}
	tableaux.push(
		tableauDepuis<GroupeDetailStock>(
			'Sous-totaux',
			[
				{ titre: 'Catégorie', valeur: (g) => g.category_name },
				{
					titre: 'Produits',
					valeur: (g) => g.product_count,
					format: 'nombre',
				},
				{
					titre: 'Valeur du stock HT',
					valeur: (g) => g.inventory_value,
					format: 'euros',
				},
				{
					titre: 'Valeur de vente HT',
					valeur: (g) => g.retail_value,
					format: 'euros',
				},
				{ titre: 'Marge HT', valeur: (g) => g.margin, format: 'euros' },
			],
			detail.groups,
			total,
		),
	)
	return tableaux
}
