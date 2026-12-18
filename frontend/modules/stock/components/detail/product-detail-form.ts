import { MAX_MESSAGE, messageNormalise } from '@/lib/catalog/availability'
import { MAX_LIBELLE, libelleNormalise } from '@/lib/catalog/featured'
import { z } from 'zod'

import {
	MAX_LIENS,
	liensNormalises,
	motifRefusLien,
} from '@/lib/catalog/web-links'
import type {
	CatalogProductShape,
	CatalogProductWrite,
} from '@/lib/queries/catalog-products'

// Un champ numérique HTML rend une chaîne. La coercition garde exactement la
// règle de la modale : PocketBase reçoit toujours un nombre positif.
const money = z.coerce.number().min(0, 'Valeur négative impossible')

/** Le plafond du champ `description` dans le schéma PocketBase. */
export const DESCRIPTION_MAX = 20000

/** Le nom d'un champ tel que le vendeur le connaît, pour le message de refus. */
const LIBELLES_CHAMPS: Record<string, string> = {
	name: 'Nom',
	designation: 'Désignation',
	sku: 'Référence',
	barcode: 'Code-barres',
	description: 'Description',
	price_ttc: 'Prix TTC',
	promo_price_ttc: 'Prix promo',
	promo_start: 'Début de promo',
	promo_end: 'Fin de promo',
	sale_state: 'Solde / promo',
	purchase_price_ht: "Prix d'achat",
	tax_rate: 'TVA',
	stock: 'Stock',
	stock_comment: 'Commentaire de stock',
	stock_b: 'Stock B',
	stock_b_price_ttc: 'Prix Stock B',
	min_stock: 'Stock minimum',
	featured_label: 'Libellé de mise en avant',
	availability_label: 'Message de disponibilité',
	web_links: 'Liens',
}

function premierMessage(erreur: unknown): string | undefined {
	if (!erreur || typeof erreur !== 'object') return undefined
	const { message } = erreur as { message?: unknown }
	if (typeof message === 'string' && message !== '') return message
	// `ref` est l'élément DOM du champ chez react-hook-form : on n'y descend pas.
	for (const [cle, enfant] of Object.entries(
		erreur as Record<string, unknown>,
	)) {
		if (cle === 'ref' || cle === 'types') continue
		const trouve = premierMessage(enfant)
		if (trouve) return trouve
	}
	return undefined
}

/**
 * Ce qu'on dit quand la validation refuse l'enregistrement. Sans lui, un champ
 * qui n'est pas affiché (la description, éditée dans une modale) bloquait la
 * fiche en silence : constaté le 18 décembre 2026 sur 13 fiches du magasin.
 */
export function messageRefusFormulaire(
	erreurs: Record<string, unknown>,
): string {
	const lignes = Object.entries(erreurs)
		.map(([champ, erreur]) => {
			const libelle = LIBELLES_CHAMPS[champ] ?? champ
			const message = premierMessage(erreur)
			return message ? `${libelle} : ${message}` : libelle
		})
		.filter(Boolean)
	if (lignes.length === 0) return 'Enregistrement refusé'
	return `Enregistrement refusé — ${lignes.join(' · ')}`
}

// Une date calendaire « AAAA-MM-JJ », ou vide = sans borne. C'est la forme
// que rend `<input type="date">`, et celle du schéma
// (`add_promo_period_to_products.go`).
const jour = z.union([
	z.literal(''),
	z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date invalide'),
])

const productDetailObject = z.object({
	name: z.string().trim().min(1, 'Le nom est requis').max(255),
	designation: z.string().max(255).optional(),
	sku: z.string().max(50).optional(),
	barcode: z.string().max(50).optional(),
	// Borne du schéma PocketBase. Une fiche importée peut la dépasser (styles
	// recopiés d'un site, `lib/catalog/html-colle.ts`) : le message doit le DIRE,
	// sinon la fiche entière refuse de s'enregistrer sans explication.
	description: z
		.string()
		.max(DESCRIPTION_MAX, {
			message: `Description trop longue (${DESCRIPTION_MAX.toLocaleString('fr-FR')} caractères au plus)`,
		})
		.optional(),
	type: z.enum(['simple', 'service']),
	status: z.enum(['draft', 'published']),
	commercial_state: z.enum(['', 'used', 'rental']),
	// Axe SÉPARÉ de `commercial_state` : vide = « normal ». Un produit peut
	// être `used` ET `sale` — voir `CatalogSaleState`.
	sale_state: z.enum(['', 'sale', 'promo']),
	price_ttc: money,
	// Le prix remisé : 0 = aucun. Appliqué en remise de ligne, et seulement si
	// `sale_state` le permet (`lib/pricing/promo-price.ts`). Sa cohérence avec
	// `price_ttc` est vérifiée par `useProductDetailEditor.submit`.
	promo_price_ttc: money,
	// La période de la promo, bornes incluses. Jugée au jour du SERVEUR
	// (`prixPromoActif`) ; expirée, la fiche repasse seule en plein tarif
	// (`backend/promo/expiration.go`).
	promo_start: jour,
	promo_end: jour,
	purchase_price_ht: money,
	tax_rate: z.coerce.number().min(0).max(100),
	stock: z.coerce.number().int('Le stock est un entier'),
	// Le motif d'un stock modifié à la main. Exigé à l'enregistrement si le
	// stock a bougé — le schéma ne connaît pas la valeur d'origine, c'est donc
	// `useProductDetailEditor.submit` qui tranche. Jamais envoyé dans le patch.
	stock_reason: z.enum(['', 'restock', 'correction', 'loss', 'other']),
	stock_comment: z.string().max(500),
	// Seconde quantité, à côté du neuf. Même chemin d'écriture et même motif
	// exigé que `stock` ; jamais dans le patch de la fiche.
	stock_b: z.coerce
		.number()
		.int('Le Stock B est un entier')
		.min(0, 'Stock B négatif impossible'),
	// Le prix d'une unité B : 0 = aucune remise automatique en caisse. Sa
	// cohérence avec `price_ttc` est vérifiée par `submit`.
	stock_b_price_ttc: money,
	min_stock: z.coerce.number().int().min(0),
	// La mise en avant : deux champs, et seul `featured` décide de la pastille.
	// Le libellé vide est le cas NORMAL — le site retombe sur son défaut, qui
	// ne s'écrit pas en base (`lib/catalog/featured.ts`).
	featured: z.boolean(),
	featured_label: z
		.string()
		.max(MAX_LIBELLE, `${MAX_LIBELLE} caractères au maximum`),
	// Ce que le site dit quand le stock neuf est à zéro. Texte libre, vide = le
	// défaut du site (`lib/catalog/availability.ts`). Il n'y a pas de
	// `manage_stock` ici : il se dérive de `type` à l'écriture.
	availability_label: z
		.string()
		.max(MAX_MESSAGE, `${MAX_MESSAGE} caractères au maximum`),
	brand: z.string().optional(),
	supplier: z.string().optional(),
	categories: z.array(z.string()),
	// Les liens de la fiche, DANS LEUR ORDRE. La validité d'une adresse n'est
	// PAS réécrite ici : `motifRefusLien` est la règle, partagée avec l'export
	// (`lib/catalog/web-links.ts`). Le message qu'elle rend est celui qui
	// s'affiche sous le champ.
	web_links: z
		.array(
			z.object({
				kind: z.enum(['link', 'video']),
				url: z.string(),
				label: z.string().max(120),
			}),
		)
		.max(MAX_LIENS, `${MAX_LIENS} liens au maximum`)
		.superRefine((liens, ctx) => {
			liens.forEach((lien, index) => {
				const motif = motifRefusLien(lien.kind, lien.url)
				if (motif !== null)
					ctx.addIssue({
						code: z.ZodIssueCode.custom,
						path: [index, 'url'],
						message: motif,
					})
			})
		}),
})

/**
 * La modale de création et la fiche partagent CETTE validation, règles croisées
 * comprises : une règle posée ici vaut aux deux endroits.
 *
 * ── UN PRODUIT SOLDÉ OU EN PROMOTION A UN PRIX PROMO (10 septembre 2026) ──
 * Sans lui l'opération n'est qu'une étiquette : la caisse n'applique rien, et
 * le site afficherait « Promo » sur un prix inchangé. On refuse donc
 * d'enregistrer. Les fiches antérieures dans ce cas restent lisibles ; c'est à
 * leur prochain enregistrement qu'il faudra choisir un prix ou le plein tarif.
 */
export const productDetailSchema = productDetailObject.superRefine(
	(valeurs, ctx) => {
		if (valeurs.sale_state !== '' && !(valeurs.promo_price_ttc > 0)) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ['promo_price_ttc'],
				message: 'Prix promo requis pour un produit soldé ou en promotion',
			})
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ['sale_state'],
				message: 'Renseignez un prix promo, ou repassez en plein tarif',
			})
		}
		if (
			valeurs.promo_start !== '' &&
			valeurs.promo_end !== '' &&
			valeurs.promo_end < valeurs.promo_start
		) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ['promo_end'],
				message: 'La fin précède le début',
			})
		}
	},
)

export type ProductDetailValues = z.infer<typeof productDetailSchema>

/** La création exige un prix de vente ; les anciennes fiches restent éditables. */
export const productCreationSchema = productDetailSchema.superRefine(
	(values, ctx) => {
		if (!(values.price_ttc > 0))
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				path: ['price_ttc'],
				message: 'Saisissez un prix de vente TTC supérieur à zéro',
			})
	},
)

export const EMPTY_PRODUCT_DETAIL_VALUES: ProductDetailValues = {
	name: '',
	designation: '',
	sku: '',
	barcode: '',
	description: '',
	type: 'simple',
	status: 'draft',
	commercial_state: '',
	sale_state: '',
	price_ttc: 0,
	promo_price_ttc: 0,
	promo_start: '',
	promo_end: '',
	purchase_price_ht: 0,
	tax_rate: 20,
	stock: 0,
	stock_reason: '',
	stock_comment: '',
	stock_b: 0,
	stock_b_price_ttc: 0,
	min_stock: 0,
	featured: false,
	featured_label: '',
	availability_label: '',
	brand: '',
	supplier: '',
	categories: [],
	web_links: [],
}

/**
 * ── LE NOM DE LA FICHE EN LIGNE, QUAND IL N'EN EST PAS UN ──────────────────
 *
 * `name` titre la page publique et donne le slug ; `designation` est le nom du
 * TICKET. Deux cas produisent une page sans titre lisible, et le second ne se
 * voit pas :
 *
 *  1. `name` vide.
 *  2. `name` qui n'est QUE le `sku` — mesuré au comptoir le 27 août 2026 :
 *     `name` = « ABGS14SH » pour un `sku` « ABG S14SH », désignation
 *     « Cordons - Cordon confort crochet à pompe ». La chaîne n'est pas égale
 *     au `sku` caractère pour caractère : elle en est la forme sans espace.
 *
 * D'où la comparaison sur une forme RÉDUITE — sans espace, sans tiret, sans
 * point, casse ignorée. Une référence ne fait pas un titre de page.
 *
 * ⚠️ Ce repli est un repli d'AFFICHAGE, à l'ouverture du formulaire. Il ne
 * réécrit rien tout seul : c'est l'enregistrement qui fixe la valeur. Et comme
 * le slug se dérive de `name` à la première publication, réparer le nom d'une fiche
 * déjà publiée ne déplace pas sa page (un slug non vide ne se retouche jamais).
 */
function reduire(valeur: string): string {
	return valeur.toLowerCase().replace(/[\s\-._/]/g, '')
}

export function nomFicheParDefaut(product: {
	name?: string
	designation?: string
	sku?: string
}): string {
	const name = (product.name ?? '').trim()
	const designation = (product.designation ?? '').trim()
	const sku = (product.sku ?? '').trim()

	if (!designation) return name
	if (!name) return designation
	// `reduire('')` vaut `''` : sans le garde sur `sku`, un produit sans
	// référence verrait TOUT nom jugé « identique au sku ».
	if (sku && reduire(name) === reduire(sku)) return designation
	return name
}

export function productDetailValues(
	product: CatalogProductShape,
): ProductDetailValues {
	return {
		...EMPTY_PRODUCT_DETAIL_VALUES,
		// Vide, ou réduit au `sku` : voir `nomFicheParDefaut`.
		name: nomFicheParDefaut(product),
		designation: product.designation ?? '',
		sku: product.sku ?? '',
		barcode: product.barcode ?? '',
		description: product.description ?? '',
		type: product.type ?? 'simple',
		status: product.status ?? 'draft',
		commercial_state: product.commercial_state ?? '',
		sale_state: product.sale_state ?? '',
		price_ttc: product.price_ttc ?? 0,
		promo_price_ttc: product.promo_price_ttc ?? 0,
		promo_start: product.promo_start ?? '',
		promo_end: product.promo_end ?? '',
		purchase_price_ht: product.purchase_price_ht ?? 0,
		tax_rate: product.tax_rate ?? 20,
		stock: product.stock ?? 0,
		stock_b: product.stock_b ?? 0,
		stock_b_price_ttc: product.stock_b_price_ttc ?? 0,
		min_stock: product.min_stock ?? 0,
		featured: product.featured ?? false,
		featured_label: product.featured_label ?? '',
		availability_label: product.availability_label ?? '',
		brand: product.brand ?? '',
		supplier: product.supplier ?? '',
		categories: product.categories ?? [],
		// Le champ est un JSON libre : ce qu'on relit peut être n'importe quoi,
		// et une entrée tordue est écartée plutôt que d'empêcher la fiche de
		// s'ouvrir.
		web_links: liensNormalises(product.web_links),
	}
}

/** Le stock est volontairement absent : il part par `/api/stock/adjust`, dans
 * une transaction serveur, et jamais dans le patch de la fiche. */
export function productDetailPayload(
	data: ProductDetailValues,
): Partial<CatalogProductWrite> {
	return {
		name: data.name.trim(),
		designation: data.designation ?? '',
		sku: data.sku ?? '',
		barcode: data.barcode ?? '',
		description: data.description ?? '',
		type: data.type,
		status: data.status,
		commercial_state: data.commercial_state,
		sale_state: data.sale_state,
		price_ttc: data.price_ttc,
		promo_price_ttc: data.promo_price_ttc,
		promo_start: data.promo_start,
		promo_end: data.promo_end,
		stock_b_price_ttc: data.stock_b_price_ttc,
		purchase_price_ht: data.purchase_price_ht,
		tax_rate: data.tax_rate,
		min_stock: data.min_stock,
		// Plus un réglage : `type` le dit déjà, et personne ne lisait l'ancien
		// interrupteur. La colonne reste écrite, dérivée, pour qu'aucune fiche ne
		// porte un `manage_stock` contredisant son type.
		manage_stock: data.type !== 'service',
		featured: data.featured,
		// Le libellé est remis au propre avant d'être écrit, comme les liens.
		// Il est CONSERVÉ même si la case est décochée : le vendeur qui retire
		// une mise en avant pour la semaine ne doit pas retaper son texte pour
		// la remettre. C'est l'export qui ne l'envoie pas (`champsFacultatifs`).
		featured_label: libelleNormalise(data.featured_label),
		// Remis au propre avant d'être écrit. Vide, il EFFACE le message : le site
		// retombe sur son défaut.
		availability_label: messageNormalise(data.availability_label),
		brand: data.brand ?? '',
		supplier: data.supplier ?? '',
		categories: data.categories,
		// La liste part ENTIÈRE : le champ se remplace, il ne se complète pas.
		// Elle repasse par la normalisation avant d'être écrite — le formulaire
		// laisse une ligne vide tant que le vendeur n'a rien tapé, et une ligne
		// vide n'a rien à faire en base.
		web_links: liensNormalises(data.web_links),
	}
}
