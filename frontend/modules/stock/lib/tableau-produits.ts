// frontend/modules/stock/lib/tableau-produits.ts
//
// La liste des produits à exporter. Une ligne par fiche,
// les relations rendues par leur nom. Aucun total : la valorisation du stock
// est calculée en Go et s'exporte depuis « Rapports de stock ».

import { type Tableau, tableauDepuis } from '@/lib/export/tableau'
import type { CatalogProductShape } from '@/lib/queries/catalog-products'

export interface ContexteProduits {
	brandById: Map<string, string>
	supplierById: Map<string, string>
	categoryById: Map<string, string>
}

const ETATS: Record<string, string> = { used: 'Occasion', rental: 'Location' }
const VENTES: Record<string, string> = { sale: 'Soldé', promo: 'Promotion' }

export function tableauxProduits(
	produits: readonly CatalogProductShape[],
	ctx: ContexteProduits,
): Tableau[] {
	// Un service n'a pas de stock : une cellule vide, pas un zéro.
	const stock = (p: CatalogProductShape, valeur?: number) =>
		p.type === 'service' ? null : (valeur ?? 0)

	return [
		tableauDepuis(
			'Produits',
			[
				{ titre: 'Référence', pdf: 13, valeur: (p) => p.sku },
				{ titre: 'Code-barres', valeur: (p) => p.barcode },
				{ titre: 'Nom', pdf: 34, valeur: (p) => p.name },
				{ titre: 'Désignation', valeur: (p) => p.designation },
				{
					titre: 'Marque',
					pdf: 13,
					valeur: (p) => ctx.brandById.get(p.brand ?? ''),
				},
				{
					titre: 'Catégories',
					pdf: 18,
					valeur: (p) =>
						(p.categories ?? [])
							.map((id) => ctx.categoryById.get(id))
							.filter(Boolean)
							.join(', '),
				},
				{
					titre: 'Fournisseur',
					pdf: 13,
					valeur: (p) => ctx.supplierById.get(p.supplier ?? ''),
				},
				{
					titre: 'Stock',
					pdf: 6,
					valeur: (p) => stock(p, p.stock),
					format: 'nombre',
				},
				{
					titre: 'Stock B',
					pdf: 7,
					valeur: (p) => stock(p, p.stock_b),
					format: 'nombre',
				},
				{
					titre: 'Seuil d’alerte',
					valeur: (p) => p.min_stock || null,
					format: 'nombre',
				},
				{
					titre: 'Achat HT',
					pdf: 10,
					valeur: (p) => p.purchase_price_ht || null,
					format: 'euros',
				},
				{
					titre: 'Vente TTC',
					pdf: 10,
					valeur: (p) => p.price_ttc,
					format: 'euros',
				},
				{ titre: 'TVA', valeur: (p) => p.tax_rate, format: 'pourcent' },
				{
					titre: 'Prix promo TTC',
					valeur: (p) => p.promo_price_ttc || null,
					format: 'euros',
				},
				{ titre: 'Promo du', valeur: (p) => p.promo_start, format: 'date' },
				{ titre: 'Promo au', valeur: (p) => p.promo_end, format: 'date' },
				{
					titre: 'Prix Stock B TTC',
					valeur: (p) => p.stock_b_price_ttc || null,
					format: 'euros',
				},
				{
					titre: 'État',
					valeur: (p) => ETATS[p.commercial_state ?? ''] ?? 'Neuf',
				},
				{
					titre: 'Vente',
					valeur: (p) => VENTES[p.sale_state ?? ''] ?? 'Plein tarif',
				},
				{
					titre: 'En ligne',
					pdf: 9,
					valeur: (p) => (p.status === 'published' ? 'Publié' : 'Non publié'),
				},
				{ titre: 'Ajouté le', valeur: (p) => p.created, format: 'date' },
			],
			produits,
		),
	]
}
