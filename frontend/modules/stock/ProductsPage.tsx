// frontend/modules/stock/ProductsPage.tsx
//
// LES PRODUITS POCKETBASE — LECTURE ET ÉCRITURE, 13 août 2026.
//
// Quatrième et dernière entité affichée depuis PocketBase. Elle est d'une autre
// nature que les trois précédentes, et l'écran le dit plutôt que de le cacher :
//
//   • le STOCK est modifié par la caisse, qui écrit dans NeDB ;
//   • le PRIX part sur le ticket ;
//   • ils sont 2999, donc la pagination est une contrainte de requête et non un
//     confort d'affichage — d'où `useCatalogProducts`, paginé côté serveur.
//
// L'ÉCRITURE EST OUVERTE depuis le 13 août 2026 : la prochaine version retire
// AppPos de la logique, donc la question « où vit la vérité du prix et du
// stock » est tranchée par le calendrier (docs/DECISIONS.md). La caisse et
// l'inventaire se raccordent en dernier ; jusque-là les deux bases peuvent
// diverger, et c'est accepté.

import { BoutonExport } from '@/components/BoutonExport'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from '@/components/ui/popover'
import { ResizableExplorerHandle } from '@/components/ui/resizable-explorer-handle'
import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import type { CriteresAssistant } from '@/lib/catalog/assistant-catalogue'
import { dire } from '@/lib/catalog/publication-requirements'
import { useResizableExplorer } from '@/lib/hooks/useResizableExplorer'
import { useBrands } from '@/lib/queries/brands'
import {
	type CatalogCommercialStateFilter,
	type CatalogProductQuery,
	type CatalogProductStatus,
	type CatalogSaleStateFilter,
	fetchAllCatalogProducts,
	useCatalogProducts,
	useUpdateCatalogProductStatusBatch,
} from '@/lib/queries/catalog-products'
import { type StockProductRow, toStockRow } from '@/lib/queries/catalog-rows'
import { useCategories } from '@/lib/queries/categories'
import { hasUsableCategoryCounts } from '@/lib/queries/category-counts'
import {
	collectBranchIds,
	toCategoryOptions,
} from '@/lib/queries/category-tree'
import { useCatalogCounts } from '@/lib/queries/products'
import { useSuppliers } from '@/lib/queries/suppliers'
import { usePocketBase } from '@/lib/use-pocketbase'
import { cn } from '@/lib/utils'
import { useNavigate } from '@tanstack/react-router'
import type { SortingState } from '@tanstack/react-table'
import {
	AlertTriangle,
	Check,
	CheckCheck,
	ChevronDown,
	ChevronsUpDown,
	CircleDollarSign,
	Eye,
	FileText,
	Globe,
	Heart,
	ImageOff,
	Layers,
	ListChecks,
	Loader2,
	PackageX,
	PenLine,
	Plus,
	Search,
	SlidersHorizontal,
	X,
} from 'lucide-react'
import {
	type CSSProperties,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react'
import { toast } from 'sonner'
import { EVENEMENT_CATALOGUE_EN_ALERTE } from './lib/alertes-stock'
import { tableauxProduits } from './lib/tableau-produits'

import { useEtatPersistant } from '@/lib/hooks/useEtatPersistant'

import { AssistantCatalogue } from './components/AssistantCatalogue'
import { CatalogProductDialog } from './components/CatalogProductDialog'
import {
	DeleteProductDialog,
	type ProduitASupprimer,
} from './components/DeleteProductDialog'
import { PaginationBar } from './components/PaginationBar'
import { ProductBatchCategoryDialog } from './components/ProductBatchCategoryDialog'
import { ProductCategoryFilterTree } from './components/ProductCategoryFilterTree'
import { ProductTable } from './components/ProductTable'

const PER_PAGE = 25
const NO_RELATION_FILTER = '__none__'
const EXPLORER_WIDTH_DEFAULT = 272
const EXPLORER_WIDTH_MIN = 220
const EXPLORER_WIDTH_MAX = 480
const TABLE_WIDTH_MIN = 480
const RESIZE_HANDLE_WIDTH = 16
const COMMERCIAL_STATE_LABELS: Record<CatalogCommercialStateFilter, string> = {
	new: 'Neuf',
	used: 'Occasion',
	rental: 'Location',
}
const SALE_STATE_LABELS: Record<CatalogSaleStateFilter, string> = {
	regular: 'Plein tarif',
	sale: 'Soldé',
	promo: 'Promotion',
}
// Les boutons DÉRIVENT des libellés ci-dessus, ils ne les recopient pas : le
// tag de filtre actif et le bouton qui l'a posé disaient « Neuf » chacun de
// leur côté, et rien n'empêchait qu'un jour l'un dise « Occasion » et l'autre
// « Seconde main ».
const COMMERCIAL_STATE_OPTIONS = Object.entries(COMMERCIAL_STATE_LABELS).map(
	([value, label]) => ({ value, label }),
)
const SALE_STATE_OPTIONS = Object.entries(SALE_STATE_LABELS).map(
	([value, label]) => ({ value, label }),
)

// Les gardes de la mémoire d'écran. Elles ne défendent pas contre l'utilisateur
// mais contre NOUS : une valeur écrite par une version antérieure — un filtre
// retiré, une colonne de tri renommée — partirait au serveur et rendrait une
// liste vide sans expliquer pourquoi. Rejetée, elle repart de la valeur
// initiale.
const estChaine = (valeur: unknown) => typeof valeur === 'string'
const estBooleen = (valeur: unknown) => typeof valeur === 'boolean'
const estPageValide = (valeur: unknown) =>
	typeof valeur === 'number' && Number.isInteger(valeur) && valeur >= 1
const estStatutValide = (valeur: unknown) =>
	valeur === undefined || valeur === 'draft' || valeur === 'published'
const estEtatCommercialValide = (valeur: unknown) =>
	valeur === '' ||
	(typeof valeur === 'string' && valeur in COMMERCIAL_STATE_LABELS)
const estEtatVenteValide = (valeur: unknown) =>
	valeur === '' || (typeof valeur === 'string' && valeur in SALE_STATE_LABELS)
const estPrixValide = (valeur: unknown) =>
	valeur === null ||
	(typeof valeur === 'number' && Number.isFinite(valeur) && valeur >= 0)
const prixEnEuros = (valeur: number) =>
	`${valeur.toLocaleString('fr-FR', { maximumFractionDigits: 2 })} €`
const estTriValide = (valeur: unknown) =>
	Array.isArray(valeur) &&
	valeur.every(
		(entree) =>
			typeof entree === 'object' &&
			entree !== null &&
			typeof (entree as { id?: unknown }).id === 'string' &&
			typeof (entree as { desc?: unknown }).desc === 'boolean' &&
			(entree as { id: string }).id in CATALOG_SORT_FIELDS,
	)

export function ProductsPage() {
	const { activeCompanyId } = useActiveCompany()
	const pb = usePocketBase()
	const navigate = useNavigate()

	// TOUT CE QUI CIRCONSCRIT LA LISTE SURVIT À LA SORTIE DE L'ÉCRAN
	// (4 septembre 2026). Ouvrir une fiche produit démonte cette page : sans
	// mémoire, on revenait page 1, sans recherche et sans filtre, à chaque
	// retour. Une clé par état, toutes relues sous validation — voir
	// `useEtatPersistant`. Le dialogue de création, lui, n'est PAS persisté :
	// rouvrir une modale toute seule au montage serait une surprise, pas un
	// confort.
	const [search, setSearch] = useEtatPersistant(
		'stock-produits-recherche',
		'',
		estChaine,
	)
	// Le débounce ne repart pas de vide : la valeur restaurée est déjà « posée »,
	// sinon le premier rendu demanderait les 2999 produits avant de se corriger.
	const [debounced, setDebounced] = useState(search)
	const [page, setPage] = useEtatPersistant(
		'stock-produits-page',
		1,
		estPageValide,
	)
	const [status, setStatus] = useEtatPersistant<
		CatalogProductStatus | undefined
	>('stock-produits-statut', undefined, estStatutValide)
	const [brandId, setBrandId] = useEtatPersistant(
		'stock-produits-marque',
		'',
		estChaine,
	)
	const [categoryId, setCategoryId] = useEtatPersistant(
		'stock-produits-categorie',
		'',
		estChaine,
	)
	const [supplierId, setSupplierId] = useEtatPersistant(
		'stock-produits-fournisseur',
		'',
		estChaine,
	)
	const [missingImage, setMissingImage] = useEtatPersistant(
		'stock-produits-sans-image',
		false,
		estBooleen,
	)
	const [missingDescription, setMissingDescription] = useEtatPersistant(
		'stock-produits-sans-description',
		false,
		estBooleen,
	)
	const [missingPurchasePrice, setMissingPurchasePrice] = useEtatPersistant(
		'stock-produits-sans-prix-achat',
		false,
		estBooleen,
	)
	const [emptyStock, setEmptyStock] = useEtatPersistant(
		'stock-produits-stock-vide',
		false,
		estBooleen,
	)
	const [stockAlert, setStockAlert] = useEtatPersistant(
		'stock-produits-alerte-stock',
		false,
		estBooleen,
	)
	const [withStockB, setWithStockB] = useEtatPersistant(
		'stock-produits-avec-stock-b',
		false,
		estBooleen,
	)
	const [featured, setFeatured] = useEtatPersistant(
		'stock-produits-mis-en-avant',
		false,
		estBooleen,
	)
	const [commercialState, setCommercialState] = useEtatPersistant<
		CatalogCommercialStateFilter | ''
	>('stock-produits-etat-commercial', '', estEtatCommercialValide)
	const [saleState, setSaleState] = useEtatPersistant<
		CatalogSaleStateFilter | ''
	>('stock-produits-etat-vente', '', estEtatVenteValide)
	// Les bornes du prix de vente TTC. Posées par l'assistant du catalogue
	// (6 octobre 2026) ; le panneau « Filtres » n'a pas encore de champ pour
	// elles, mais leur tag se retire comme les autres.
	const [priceMin, setPriceMin] = useEtatPersistant<number | null>(
		'stock-produits-prix-min',
		null,
		estPrixValide,
	)
	const [priceMax, setPriceMax] = useEtatPersistant<number | null>(
		'stock-produits-prix-max',
		null,
		estPrixValide,
	)
	const [sorting, setSorting] = useEtatPersistant<SortingState>(
		'stock-produits-tri',
		[{ id: 'created', desc: true }],
		estTriValide,
	)
	const {
		width: explorerWidth,
		gridRef: catalogGridRef,
		handleProps: explorerResizeHandleProps,
	} = useResizableExplorer({
		storageKey: 'stock-produits-largeur-explorateur',
		defaultWidth: EXPLORER_WIDTH_DEFAULT,
		minWidth: EXPLORER_WIDTH_MIN,
		maxWidth: EXPLORER_WIDTH_MAX,
		contentMinWidth: TABLE_WIDTH_MIN,
		handleWidth: RESIZE_HANDLE_WIDTH,
	})
	const [panneauOuvert, setPanneauOuvert] = useState(false)
	const [dialogOpen, setDialogOpen] = useState(false)
	const [selectedProducts, setSelectedProducts] = useState<
		Map<string, StockProductRow>
	>(() => new Map())
	const [selectionGlobalePending, setSelectionGlobalePending] = useState(false)
	const selectionGlobaleRunRef = useRef(0)
	const [selectionSeule, setSelectionSeule] = useState(false)
	const [batchCategoryTarget, setBatchCategoryTarget] = useState<{
		id: string
		name: string
	} | null>(null)
	/** La fiche dont on demande la suppression. `null` = aucune confirmation
	 *  ouverte. On garde l'ENREGISTREMENT et non la ligne de table : la
	 *  suppression a besoin du `legacy_id`, que `StockProductRow` ne porte pas —
	 *  les documents anciens désignent le produit par son identifiant NeDB. */
	const [produitASupprimer, setProduitASupprimer] =
		useState<ProduitASupprimer | null>(null)
	const previousCompanyId = useRef(activeCompanyId)

	const openCreate = () => {
		setDialogOpen(true)
	}

	// La recherche part au serveur : la lancer à chaque frappe ferait 2999
	// produits interrogés une fois par lettre. 300 ms suffisent à ne plus le
	// sentir tout en n'envoyant qu'une requête par mot tapé.
	useEffect(() => {
		const timer = window.setTimeout(() => setDebounced(search), 300)
		return () => window.clearTimeout(timer)
	}, [search])

	// Les identifiants de marque, catégorie et fournisseur appartiennent à une
	// entreprise. Les conserver lors d'un changement d'entreprise fabriquerait
	// un filtre invisible et impossible à satisfaire dans le nouveau catalogue.
	useEffect(() => {
		if (previousCompanyId.current === activeCompanyId) return
		previousCompanyId.current = activeCompanyId
		setBrandId('')
		setCategoryId('')
		setSupplierId('')
		setMissingImage(false)
		setMissingDescription(false)
		setMissingPurchasePrice(false)
		setEmptyStock(false)
		setWithStockB(false)
		setFeatured(false)
		setCommercialState('')
		setSaleState('')
		setPriceMin(null)
		setPriceMax(null)
		setPage(1)
		// Les setters de `useEtatPersistant` sont ceux de `useState` : stables
		// pour la vie du composant. Ils sont listés parce que le linter ne les
		// reconnaît plus comme tels, pas parce qu'ils changent.
	}, [
		activeCompanyId,
		setBrandId,
		setCategoryId,
		setSupplierId,
		setMissingImage,
		setMissingDescription,
		setMissingPurchasePrice,
		setEmptyStock,
		setWithStockB,
		setFeatured,
		setCommercialState,
		setSaleState,
		setPriceMin,
		setPriceMax,
		setPage,
	])

	const categories = useCategories({ companyId: activeCompanyId ?? undefined })
	const catalogCounts = useCatalogCounts(activeCompanyId ?? undefined)
	const categoryCountsAreUsable = hasUsableCategoryCounts(catalogCounts.data)

	// Filtrer sur une catégorie, c'est filtrer sur SA BRANCHE : les produits sont
	// rattachés aux feuilles, jamais aux ancêtres. Sans cela, « Guitares » ne
	// rendrait que les rares produits posés sur le nœud lui-même.
	//
	// Le repli sur `[categoryId]` n'est pas une précaution de style : une liste
	// VIDE serait comprise comme « pas de filtre » et afficherait les 2999
	// produits sous une catégorie qui n'en a aucun. Il sert deux fois — pendant
	// le chargement des catégories, et si la catégorie choisie a disparu.
	const categoryBranch = useMemo(() => {
		if (!categoryId || categoryId === NO_RELATION_FILTER) return undefined
		const branche = collectBranchIds(categories.data ?? [], categoryId)
		return branche.length ? branche : [categoryId]
	}, [categories.data, categoryId])

	// Les branches vides disparaissent de l'arbre latéral. `total` compte déjà
	// toute la sous-arborescence : le serveur a remonté l'information, il n'y a
	// plus rien à recalculer depuis les produits dans le navigateur.
	const populatedCategoryIds = useMemo(() => {
		const peuplees = new Set<string>()
		for (const [id, compte] of Object.entries(
			catalogCounts.data?.parCategorie ?? {},
		)) {
			if (compte.total > 0) peuplees.add(id)
		}
		return peuplees
	}, [catalogCounts.data])
	const categoryOptions = useMemo(() => {
		if (!catalogCounts.data && catalogCounts.isLoading) return []
		const treeOptions = toCategoryOptions(categories.data ?? [])
		return categoryCountsAreUsable
			? treeOptions.filter((category) => populatedCategoryIds.has(category.id))
			: treeOptions
	}, [
		categories.data,
		catalogCounts.data,
		catalogCounts.isLoading,
		categoryCountsAreUsable,
		populatedCategoryIds,
	])

	// Une catégorie peut devenir vide après une réaffectation ou un nouvel
	// import. Elle disparaît alors des choix et ne doit pas rester sélectionnée
	// comme un filtre invisible.
	useEffect(() => {
		if (
			!categoryId ||
			categoryId === NO_RELATION_FILTER ||
			!categoryCountsAreUsable
		)
			return
		if (populatedCategoryIds.has(categoryId)) return
		setCategoryId('')
		setPage(1)
	}, [
		categoryId,
		categoryCountsAreUsable,
		populatedCategoryIds,
		setCategoryId,
		setPage,
	])

	const catalogQuery = useMemo<CatalogProductQuery>(
		() => ({
			companyId: activeCompanyId ?? undefined,
			page,
			perPage: PER_PAGE,
			search: debounced || undefined,
			status,
			brandId: brandId && brandId !== NO_RELATION_FILTER ? brandId : undefined,
			withoutBrand: brandId === NO_RELATION_FILTER,
			categoryIds: categoryBranch,
			withoutCategory: categoryId === NO_RELATION_FILTER,
			supplierId:
				supplierId && supplierId !== NO_RELATION_FILTER
					? supplierId
					: undefined,
			withoutSupplier: supplierId === NO_RELATION_FILTER,
			missingImage,
			missingDescription,
			missingPurchasePrice,
			emptyStock,
			stockAlert,
			withStockB,
			featured,
			commercialState: commercialState || undefined,
			saleState: saleState || undefined,
			priceMin: priceMin ?? undefined,
			priceMax: priceMax ?? undefined,
			sort: toCatalogSort(sorting),
		}),
		[
			activeCompanyId,
			page,
			debounced,
			status,
			brandId,
			categoryBranch,
			categoryId,
			supplierId,
			missingImage,
			missingDescription,
			missingPurchasePrice,
			emptyStock,
			stockAlert,
			withStockB,
			featured,
			commercialState,
			saleState,
			priceMin,
			priceMax,
			sorting,
		],
	)
	const products = useCatalogProducts(catalogQuery)

	// Les manques viennent du serveur avec les autres décomptes : les compter
	// ici demanderait les 2999 produits au navigateur, ce que la route
	// `/api/catalog/counts` existe précisément pour éviter.
	const manques = catalogCounts.data?.parManque

	const brands = useBrands({ companyId: activeCompanyId ?? undefined })
	const suppliers = useSuppliers({ companyId: activeCompanyId ?? undefined })

	const brandById = useMemo(
		() => new Map((brands.data ?? []).map((b) => [b.id, b.name])),
		[brands.data],
	)
	const categoryById = useMemo(
		() => new Map((categories.data ?? []).map((c) => [c.id, c.name])),
		[categories.data],
	)
	const supplierById = useMemo(
		() => new Map((suppliers.data ?? []).map((s) => [s.id, s.name])),
		[suppliers.data],
	)

	// Les lignes affichées : produits PocketBase, relations résolues en mémoire,
	// image résolue par `pb.files.getUrl`. Une seule provenance, du haut en bas.
	const stockRowContext = useMemo(
		() => ({
			brandById,
			supplierById,
			categoryById,
			fileUrl: (record: Parameters<typeof toStockRow>[0], filename: string) =>
				pb.files.getUrl(record, filename),
		}),
		[brandById, supplierById, categoryById, pb],
	)
	const rows = useMemo(
		() =>
			(products.data?.items ?? []).map((product) =>
				toStockRow(product, stockRowContext),
			),
		[products.data, stockRowContext],
	)

	// « Sélection seule » n'interroge PAS le serveur, et ce n'est pas une
	// économie : la sélection PORTE ses lignes (`Map<id, StockProductRow>`), y
	// compris celles retenues sur les pages précédentes. Filtrer `rows` ne
	// montrerait que les sélectionnés de la page courante et mentirait sur le
	// compte affiché juste à côté. La pagination n'a alors plus de sens et
	// disparaît — c'est une vue, pas une page.
	const lignesSelection = useMemo(
		() => Array.from(selectedProducts.values()),
		[selectedProducts],
	)
	const lignesAffichees = selectionSeule ? lignesSelection : rows

	const statutBatch = useUpdateCatalogProductStatusBatch()
	// Une sélection mixte n'allume aucun des deux côtés : la bascule dit l'état
	// commun quand il existe, et sinon ne prétend rien.
	const statutCommun = useMemo<CatalogProductStatus | null>(() => {
		if (lignesSelection.length === 0) return null
		const premier = lignesSelection[0].status ?? 'draft'
		return lignesSelection.every(
			(ligne) => (ligne.status ?? 'draft') === premier,
		)
			? premier
			: null
	}, [lignesSelection])
	// La sélection est une COPIE des lignes, prise au moment du clic : invalider
	// le catalogue rafraîchit `rows`, pas cette copie. Sans la remettre à jour
	// ici, la pastille continuait d'annoncer l'ancien statut ET le lot suivant
	// n'écrivait plus rien — il saute les fiches « déjà dans l'état visé », et
	// il les lisait dans la copie périmée. Il fallait sortir par Échap et
	// re-sélectionner. C'est aussi ce que fait l'effet ci-dessous pour les
	// modifications venues d'ailleurs (fiche, autre poste).
	const changerStatutSelection = useCallback(
		(status: CatalogProductStatus) => {
			if (lignesSelection.length === 0 || statutBatch.isPending) return
			statutBatch.mutate(
				{ products: lignesSelection, status },
				{
					onSuccess: (resultat) => {
						// Une fiche refusée reste EN BROUILLON : la copie ne doit pas
						// dire « publié », sans quoi la pastille mentirait et le lot
						// suivant la sauterait comme « déjà dans l'état visé ».
						const refusees = new Set(resultat.refused.map((r) => r.id))
						setSelectedProducts((courante) => {
							const suivante = new Map(courante)
							for (const [id, ligne] of suivante)
								if (!refusees.has(id)) suivante.set(id, { ...ligne, status })
							return suivante
						})
						if (status === 'published') annoncerPublication(resultat)
					},
				},
			)
		},
		[lignesSelection, statutBatch],
	)

	// Et le même recalage depuis le serveur, pour les lignes visibles : modifier
	// une fiche sélectionnée depuis son écran — ou depuis un autre poste, le
	// temps réel invalidant `rows` — ne doit pas laisser la sélection sur une
	// version périmée. On ne touche QUE ce qui a changé, sinon l'état repartirait
	// à chaque rendu.
	useEffect(() => {
		setSelectedProducts((courante) => {
			if (courante.size === 0) return courante
			let change = false
			const suivante = new Map(courante)
			for (const ligne of rows) {
				const retenue = suivante.get(ligne.id)
				if (!retenue || retenue === ligne) continue
				if (retenue.status === ligne.status && retenue.name === ligne.name)
					continue
				suivante.set(ligne.id, ligne)
				change = true
			}
			return change ? suivante : courante
		})
	}, [rows])

	// Sortir du mode sélection éteint la vue « sélection seule » : sans cela
	// l'écran resterait sur une liste vide, sans rien dire.
	useEffect(() => {
		if (selectedProducts.size === 0) setSelectionSeule(false)
	}, [selectedProducts])

	// La ligne mène à la fiche complète. La modale reste disponible pour la
	// création rapide et sera allégée dans l'étape suivante du chantier.
	//
	// Les deux rappels sont STABLES, et pas par habitude : `ProductTable`
	// mémorise ses colonnes sur `onDelete`. Une lambda écrite dans le JSX en
	// ferait une identité neuve à chaque rendu — donc des colonnes reconstruites
	// et les caches de TanStack invalidés pour les 25 lignes, à chaque frappe
	// dans la recherche.
	const ouvrirFiche = useCallback(
		(row: StockProductRow) => {
			void navigate({
				to: '/stock/produits/$productId',
				params: { productId: row.id },
			})
		},
		[navigate],
	)

	const demanderSuppression = useCallback(
		(row: StockProductRow) => {
			// La ligne de table ne porte pas `legacy_id` : on retrouve
			// l'enregistrement de la page courante, qui l'a.
			const record = products.data?.items.find((item) => item.id === row.id)
			setProduitASupprimer({
				id: row.id,
				name: row.name,
				legacy_id: record?.legacy_id,
				status: row.status,
			})
		},
		[products.data],
	)

	// Toute recherche et tout changement de filtre ramènent à la page 1 : rester
	// en page 7 d'un résultat qui n'en compte que 2 donnerait un écran vide sans
	// dire pourquoi.
	const changeSearch = (value: string) => {
		setSearch(value)
		setPage(1)
	}
	const clearSearch = () => {
		setSearch('')
		setDebounced('')
		setPage(1)
	}

	const changeStatus = (value: CatalogProductStatus | undefined) => {
		setStatus(value)
		setPage(1)
	}

	// APPLIQUER UN FILTRE REFERME LE PANNEAU (5 septembre 2026).
	//
	// Il restait ouvert par-dessus le tableau, c'est-à-dire par-dessus le seul
	// endroit où lire l'effet de ce qu'on venait de choisir. Reposer un second
	// filtre coûte un clic de plus ; ne pas voir le résultat du premier coûtait
	// la fermeture manuelle, à chaque fois. Les filtres se retirent d'ailleurs
	// depuis leur tag, sans rouvrir le panneau.
	//
	// Tout ce que le panneau change passe par ici : le retour page 1 et la
	// fermeture ne peuvent pas être oubliés dans un handler.
	const appliquerFiltre = (changement: () => void) => {
		changement()
		setPage(1)
		setPanneauOuvert(false)
	}

	const changeFilter = (setter: (v: string) => void) => (value: string) =>
		appliquerFiltre(() => setter(value))

	// Changer de page sans remonter laisserait l'œil au milieu d'un tableau dont
	// les 25 lignes ont toutes changé. Ce n'est plus la PAGE qu'on remonte — elle
	// ne défile plus — mais la zone défilante de la table, et c'est elle qui le
	// fait, sur changement de lignes (`ProductTable`).

	const changeSorting = (nextSorting: SortingState) => {
		setSorting(nextSorting)
		setPage(1)
	}

	const activeFilterTags: {
		key: string
		label: string
		clear: () => void
	}[] = []
	if (brandId) {
		activeFilterTags.push({
			key: 'brand',
			// Sans préfixe, comme partout ailleurs dans cette barre : le tag est
			// déjà dans la ligne des filtres actifs, « Marque · » ne faisait que
			// manger la place du nom — que la troncature reprenait ensuite.
			label:
				brandId === NO_RELATION_FILTER
					? 'Aucune marque'
					: (brandById.get(brandId) ?? 'Marque sélectionnée'),
			clear: () => {
				setBrandId('')
				setPage(1)
			},
		})
	}
	if (categoryId) {
		activeFilterTags.push({
			key: 'category',
			label:
				categoryId === NO_RELATION_FILTER
					? 'Aucune catégorie'
					: (categoryById.get(categoryId) ?? 'Catégorie sélectionnée'),
			clear: () => {
				setCategoryId('')
				setPage(1)
			},
		})
	}
	if (supplierId) {
		activeFilterTags.push({
			key: 'supplier',
			label:
				supplierId === NO_RELATION_FILTER
					? 'Aucun fournisseur'
					: (supplierById.get(supplierId) ?? 'Fournisseur sélectionné'),
			clear: () => {
				setSupplierId('')
				setPage(1)
			},
		})
	}
	if (missingImage) {
		activeFilterTags.push({
			key: 'missing-image',
			label: 'Sans image',
			clear: () => {
				setMissingImage(false)
				setPage(1)
			},
		})
	}
	if (missingDescription) {
		activeFilterTags.push({
			key: 'missing-description',
			label: 'Sans description',
			clear: () => {
				setMissingDescription(false)
				setPage(1)
			},
		})
	}
	if (missingPurchasePrice) {
		activeFilterTags.push({
			key: 'missing-purchase-price',
			label: 'Sans prix d’achat',
			clear: () => {
				setMissingPurchasePrice(false)
				setPage(1)
			},
		})
	}
	if (emptyStock) {
		activeFilterTags.push({
			key: 'empty-stock',
			label: 'Stock vide ou à 0',
			clear: () => {
				setEmptyStock(false)
				setPage(1)
			},
		})
	}
	if (stockAlert) {
		activeFilterTags.push({
			key: 'stock-alert',
			label: 'Alerte stock',
			clear: () => {
				setStockAlert(false)
				setPage(1)
			},
		})
	}
	if (withStockB) {
		activeFilterTags.push({
			key: 'with-stock-b',
			label: 'Avec Stock B',
			clear: () => {
				setWithStockB(false)
				setPage(1)
			},
		})
	}
	if (featured) {
		activeFilterTags.push({
			key: 'featured',
			label: 'Mis en avant',
			clear: () => {
				setFeatured(false)
				setPage(1)
			},
		})
	}
	if (commercialState) {
		activeFilterTags.push({
			key: 'commercial-state',
			label: COMMERCIAL_STATE_LABELS[commercialState],
			clear: () => {
				setCommercialState('')
				setPage(1)
			},
		})
	}
	if (saleState) {
		activeFilterTags.push({
			key: 'sale-state',
			label: SALE_STATE_LABELS[saleState],
			clear: () => {
				setSaleState('')
				setPage(1)
			},
		})
	}
	if (priceMin !== null || priceMax !== null) {
		activeFilterTags.push({
			key: 'price',
			label:
				priceMin !== null && priceMax !== null
					? `${prixEnEuros(priceMin)} – ${prixEnEuros(priceMax)}`
					: priceMin !== null
						? `Dès ${prixEnEuros(priceMin)}`
						: `Jusqu’à ${prixEnEuros(priceMax as number)}`,
			clear: () => {
				setPriceMin(null)
				setPriceMax(null)
				setPage(1)
			},
		})
	}
	const filterCount = activeFilterTags.length
	const filtresActifs = filterCount > 0
	const clearFilters = () => {
		setPanneauOuvert(false)
		setBrandId('')
		setCategoryId('')
		setSupplierId('')
		setMissingImage(false)
		setMissingDescription(false)
		setMissingPurchasePrice(false)
		setEmptyStock(false)
		setWithStockB(false)
		setFeatured(false)
		setCommercialState('')
		setSaleState('')
		setPriceMin(null)
		setPriceMax(null)
		setPage(1)
	}

	// ── L'ASSISTANT DU CATALOGUE (6 octobre 2026) ────────────────────────────
	// Il ne filtre rien lui-même : il rend des critères, et c'est CET écran qui
	// les pose, par les setters que le vendeur actionne à la main. La liste
	// passe ensuite par `catalogQuery` et `buildCatalogProductsFilter`, comme
	// toujours. Ses critères REMPLACENT tout ce qui était posé — recherche,
	// filtres et statut — pour que le nombre qu'il annonce soit celui de la
	// liste ; l'instantané pris juste avant permet d'annuler.
	const instantaneDesFiltres = () => ({
		search,
		status,
		brandId,
		categoryId,
		supplierId,
		missingImage,
		missingDescription,
		missingPurchasePrice,
		emptyStock,
		stockAlert,
		withStockB,
		featured,
		commercialState,
		saleState,
		priceMin,
		priceMax,
		sorting,
	})
	const [avantAssistant, setAvantAssistant] = useState<ReturnType<
		typeof instantaneDesFiltres
	> | null>(null)
	const poserLesFiltres = (f: ReturnType<typeof instantaneDesFiltres>) => {
		setSearch(f.search)
		// La recherche est déjà « posée » : pas de détour par l'anti-rebond, qui
		// afficherait un instant la liste sans elle.
		setDebounced(f.search)
		setStatus(f.status)
		setBrandId(f.brandId)
		setCategoryId(f.categoryId)
		setSupplierId(f.supplierId)
		setMissingImage(f.missingImage)
		setMissingDescription(f.missingDescription)
		setMissingPurchasePrice(f.missingPurchasePrice)
		setEmptyStock(f.emptyStock)
		setStockAlert(f.stockAlert)
		setWithStockB(f.withStockB)
		setFeatured(f.featured)
		setCommercialState(f.commercialState)
		setSaleState(f.saleState)
		setPriceMin(f.priceMin)
		setPriceMax(f.priceMax)
		setSorting(f.sorting)
		setPage(1)
		setPanneauOuvert(false)
	}
	// « Voir les produits en alerte » du bouton Stock alert, quand la page est
	// DÉJÀ ouverte : l'état est en mémoire, on le pose ici sans recharger.
	// Depuis une autre page, `preparerCatalogueEnAlerte` l'écrit avant l'arrivée.
	const etatCourantRef = useRef({ instantaneDesFiltres, poserLesFiltres })
	etatCourantRef.current = { instantaneDesFiltres, poserLesFiltres }
	useEffect(() => {
		const surAlerte = () => {
			const { instantaneDesFiltres: lire, poserLesFiltres: poser } =
				etatCourantRef.current
			poser({
				...lire(),
				search: '',
				status: undefined,
				brandId: '',
				categoryId: '',
				supplierId: '',
				missingImage: false,
				missingDescription: false,
				missingPurchasePrice: false,
				emptyStock: false,
				stockAlert: true,
				withStockB: false,
				featured: false,
				commercialState: '',
				saleState: '',
				priceMin: null,
				priceMax: null,
			})
		}
		window.addEventListener(EVENEMENT_CATALOGUE_EN_ALERTE, surAlerte)
		return () =>
			window.removeEventListener(EVENEMENT_CATALOGUE_EN_ALERTE, surAlerte)
	}, [])

	const appliquerCriteresAssistant = (c: CriteresAssistant) => {
		setAvantAssistant(instantaneDesFiltres())
		poserLesFiltres({
			search: c.search,
			status: c.status || undefined,
			brandId: c.withoutBrand ? NO_RELATION_FILTER : c.brandId,
			categoryId: c.withoutCategory ? NO_RELATION_FILTER : c.categoryId,
			supplierId: '',
			missingImage: c.missingImage,
			missingDescription: c.missingDescription,
			missingPurchasePrice: c.missingPurchasePrice,
			emptyStock: c.emptyStock,
			stockAlert: false,
			withStockB: c.withStockB,
			featured: c.featured,
			commercialState: c.commercialState,
			saleState: c.saleState,
			priceMin: c.priceMin,
			priceMax: c.priceMax,
			// Un tri que la table ne connaît pas ne part pas : l'écran garde le sien
			sorting:
				c.sortId && c.sortId in CATALOG_SORT_FIELDS
					? [{ id: c.sortId, desc: c.sortDesc }]
					: sorting,
		})
	}
	const annulerAssistant = () => {
		if (!avantAssistant) return
		poserLesFiltres(avantAssistant)
		setAvantAssistant(null)
	}
	const searchActive = search.trim().length > 0
	const listFiltersActive = filtresActifs || status !== undefined
	const clearListFilters = () => {
		clearFilters()
		setStatus(undefined)
	}
	const clearSearchAndFilters = () => {
		clearSearch()
		clearListFilters()
	}

	const total = products.data?.totalItems ?? 0
	const totalPages = products.data?.totalPages ?? 1
	const pageEntiereSelectionnee =
		rows.length > 0 && rows.every((row) => selectedProducts.has(row.id))

	const selectionnerPageCourante = () => {
		selectionGlobaleRunRef.current += 1
		setSelectionGlobalePending(false)
		setSelectedProducts((courante) => {
			const suivante = new Map(courante)
			for (const row of rows) suivante.set(row.id, row)
			return suivante
		})
	}

	const selectionnerTousLesResultats = async () => {
		if (!activeCompanyId || total === 0 || selectionGlobalePending) return
		const run = ++selectionGlobaleRunRef.current
		setSelectionGlobalePending(true)
		try {
			const records = await fetchAllCatalogProducts(pb, catalogQuery)
			if (selectionGlobaleRunRef.current !== run) return
			const selection = records.map((record) =>
				toStockRow(record, stockRowContext),
			)
			setSelectedProducts(
				new Map(selection.map((row) => [row.id, row] as const)),
			)
			toast.success(
				`${selection.length} produit${selection.length > 1 ? 's' : ''} sélectionné${selection.length > 1 ? 's' : ''}`,
			)
		} catch (error) {
			if (selectionGlobaleRunRef.current !== run) return
			console.error('[PocketApp] Sélection globale impossible :', error)
			toast.error('Impossible de sélectionner toutes les pages')
		} finally {
			if (selectionGlobaleRunRef.current === run) {
				setSelectionGlobalePending(false)
			}
		}
	}

	const viderSelection = () => {
		selectionGlobaleRunRef.current += 1
		setSelectionGlobalePending(false)
		setSelectedProducts(new Map())
	}

	// Échap est géré dans `ProductTable` et vide directement la Map. Si une
	// lecture globale était encore en vol, son résultat ne doit pas rallumer le
	// mode sélection une seconde plus tard.
	useEffect(() => {
		if (!selectionGlobalePending || selectedProducts.size > 0) return
		selectionGlobaleRunRef.current += 1
		setSelectionGlobalePending(false)
	}, [selectionGlobalePending, selectedProducts])

	useEffect(
		() => () => {
			selectionGlobaleRunRef.current += 1
		},
		[],
	)

	return (
		// LE CADRE NE DÉFILE PAS, SES DEUX PANNEAUX SI (5 septembre 2026).
		//
		// L'écran tenait dans la page : barre collante, arbre collant, et une
		// table à hauteur bornée qui portait SON PROPRE ascenseur. Trois
		// scrollports imbriqués dans un quatrième — le document. La molette
		// s'accrochait alors au conteneur intérieur et n'en repartait qu'après un
		// mouvement de souris (le « latch » de Chrome), et l'en-tête de la table
		// glissait hors de vue dès qu'on descendait la page elle-même, puisqu'il
		// ne collait qu'à son propre conteneur.
		//
		// À partir de `lg` la page prend exactement la hauteur restante et ne
		// déborde plus : le document n'a plus d'ascenseur, il n'en reste qu'UN par
		// panneau — l'arbre et la table —, et les deux en-têtes sont hors de leur
		// zone défilante, donc toujours visibles sans `sticky`. Sous `lg` l'arbre
		// n'est pas rendu : la page reprend sa hauteur naturelle et sa barre
		// redevient collante.
		<div className='flex flex-col lg:h-[calc(100dvh-var(--header-h))] lg:overflow-hidden'>
			{products.error && (
				<Card className='m-3 shrink-0 border-destructive'>
					<CardContent className='flex items-start gap-3 pt-6'>
						<AlertTriangle className='mt-0.5 h-5 w-5 shrink-0 text-destructive' />
						<div>
							<p className='font-medium'>Lecture du catalogue impossible</p>
							<p className='text-muted-foreground text-sm'>
								{String(products.error)}
							</p>
						</div>
					</CardContent>
				</Card>
			)}

			<div className='sticky top-header z-30 shrink-0 border-b bg-background px-3 py-2 shadow-sm lg:static'>
				<div className='flex min-w-0 items-center gap-2.5'>
					<div className='group relative min-w-36 flex-1 sm:max-w-48 lg:max-w-56 xl:max-w-64'>
						<Search className='-translate-y-1/2 pointer-events-none absolute top-1/2 left-3 h-4 w-4 text-primary' />
						<Input
							autoFocus
							value={search}
							onChange={(event) => changeSearch(event.target.value)}
							placeholder='Rechercher…'
							aria-label='Rechercher un produit'
							className='h-10 rounded-md border-input bg-muted pl-9 text-primary shadow-sm transition-[background-color,border-color,box-shadow] placeholder:text-muted-foreground hover:bg-muted/70 focus:border-primary focus:bg-card focus:outline-none focus:ring-4 focus:ring-primary/15 focus-visible:ring-4 focus-visible:ring-primary/15 focus-visible:ring-offset-0 dark:bg-sky-950/35 dark:text-foreground dark:focus:bg-background'
						/>
					</div>

					<Popover open={panneauOuvert} onOpenChange={setPanneauOuvert}>
						<PopoverTrigger asChild>
							<Button
								variant='outline'
								size='sm'
								className='h-10 shrink-0 rounded-md border-input bg-violet-50/80 px-3.5 text-primary shadow-sm hover:bg-violet-100 hover:text-primary dark:bg-violet-950/35 dark:text-foreground dark:hover:bg-violet-900/55'
							>
								<SlidersHorizontal className='mr-1.5 h-4 w-4' />
								Filtres
								{filtresActifs && (
									<span className='ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-primary-foreground text-xs tabular-nums'>
										{filterCount}
									</span>
								)}
								<ChevronDown className='ml-1.5 h-3.5 w-3.5' />
							</Button>
						</PopoverTrigger>
						<PopoverContent
							align='start'
							className='max-h-[min(38rem,var(--radix-popover-content-available-height))] w-80 overflow-y-auto p-2'
						>
							<div className='px-2 py-1 font-semibold text-sm'>
								Filtrer les produits
							</div>
							<div className='space-y-3 p-2'>
								{/* Le repli des petites largeurs, où l'arbre latéral n'est
								    pas rendu. Sans titres : « Toutes les catégories » est
								    déjà le nom du champ ET sa valeur, un « Catégorie »
								    au-dessus ne disait rien de plus et ajoutait trois
								    lignes à un panneau qui en compte déjà dix. */}
								<div className='space-y-2 lg:hidden'>
									<FilterSelect
										value={categoryId}
										onChange={changeFilter(setCategoryId)}
										vide='Toutes les catégories'
										noneLabel='Aucune catégorie'
										recherche='Rechercher une catégorie…'
										options={categoryOptions}
										loading={categories.isLoading || catalogCounts.isLoading}
									/>
									<FilterSelect
										value={brandId}
										onChange={changeFilter(setBrandId)}
										vide='Toutes les marques'
										noneLabel='Aucune marque'
										recherche='Rechercher une marque…'
										options={brands.data ?? []}
									/>
									<FilterSelect
										value={supplierId}
										onChange={changeFilter(setSupplierId)}
										vide='Tous les fournisseurs'
										noneLabel='Aucun fournisseur'
										recherche='Rechercher un fournisseur…'
										options={suppliers.data ?? []}
									/>
								</div>
								{/* Ni titre ni « Tous les états » : trois mots posés côte à
								    côte disent déjà de quoi il s'agit, et le libellé vide
								    était une quatrième ligne pour dire « pas de filtre » —
								    ce que l'absence de sélection dit toute seule. */}
								<SegmentedFilter
									value={commercialState}
									onChange={(value) =>
										appliquerFiltre(() =>
											setCommercialState(
												value as CatalogCommercialStateFilter | '',
											),
										)
									}
									ariaLabel='État commercial'
									options={COMMERCIAL_STATE_OPTIONS}
								/>
								<SegmentedFilter
									value={saleState}
									onChange={(value) =>
										appliquerFiltre(() =>
											setSaleState(value as CatalogSaleStateFilter | ''),
										)
									}
									ariaLabel='Opération commerciale'
									options={SALE_STATE_OPTIONS}
								/>
							</div>
							<div className='my-1 h-px bg-border' />
							{/* CE QUI MANQUE, ET COMBIEN (5 septembre 2026).
							    Ces quatre cases posaient leurs questions à l'aveugle :
							    « Sans image » ne disait pas s'il en restait quatre ou
							    douze cents, donc rien ne disait s'il valait la peine de
							    cliquer. Les nombres viennent de `/api/catalog/counts`,
							    comptés avec les MÊMES clauses que celles envoyées en
							    filtrant — c'est ce qui les rend fiables plutôt
							    qu'indicatifs. Ils portent sur tout le catalogue, pas sur
							    les filtres en cours : même contrat que les décomptes de
							    marque et de catégorie. */}
							<div className='space-y-1 p-1'>
								<CompactBooleanFilter
									checked={missingImage}
									onChange={(checked) =>
										appliquerFiltre(() => setMissingImage(checked))
									}
									icon={<ImageOff />}
									label='Sans image'
									count={manques?.sansImage}
								/>
								<CompactBooleanFilter
									checked={missingDescription}
									onChange={(checked) =>
										appliquerFiltre(() => setMissingDescription(checked))
									}
									icon={<FileText />}
									label='Sans description'
									count={manques?.sansDescription}
								/>
								<CompactBooleanFilter
									checked={missingPurchasePrice}
									onChange={(checked) =>
										appliquerFiltre(() => setMissingPurchasePrice(checked))
									}
									icon={<CircleDollarSign />}
									label='Sans prix d’achat'
									count={manques?.sansPrixAchat}
								/>
								<CompactBooleanFilter
									checked={emptyStock}
									onChange={(checked) =>
										appliquerFiltre(() => setEmptyStock(checked))
									}
									icon={<PackageX />}
									label='Stock vide ou à 0'
									count={manques?.stockVide}
								/>
								<CompactBooleanFilter
									checked={stockAlert}
									onChange={(checked) =>
										appliquerFiltre(() => setStockAlert(checked))
									}
									icon={<AlertTriangle />}
									label='Alerte stock'
								/>
							</div>
							<div className='my-1 h-px bg-border' />
							{/* LE STOCK B (11 septembre 2026). Pas un manque : zéro n'y
							    veut pas dire « rien à corriger », d'où le ton neutre.
							    Compté par le serveur avec `CLAUSES_STOCK_B`, la clause
							    envoyée en filtrant. */}
							<div className='p-1'>
								<CompactBooleanFilter
									checked={withStockB}
									onChange={(checked) =>
										appliquerFiltre(() => setWithStockB(checked))
									}
									icon={<Layers />}
									label='Avec Stock B'
									count={catalogCounts.data?.avecStockB}
									neutre
								/>
								{/* LA MISE EN AVANT (15 septembre 2026). Pas un manque non
								    plus, et TROISIÈME AXE : elle se cumule avec les deux
								    sélecteurs ci-dessus — une occasion soldée peut être un
								    coup de cœur. D'où une case, et non une option de plus
								    dans un segment qui n'en admettrait qu'une à la fois.
								    Comptée par le serveur avec `CLAUSES_MISE_EN_AVANT`. */}
								<CompactBooleanFilter
									checked={featured}
									onChange={(checked) =>
										appliquerFiltre(() => setFeatured(checked))
									}
									icon={<Heart />}
									label='Mis en avant'
									count={catalogCounts.data?.misEnAvant}
									neutre
								/>
							</div>
							{filtresActifs && (
								<Button
									variant='ghost'
									size='sm'
									className='mt-1 w-full'
									onClick={clearFilters}
								>
									<X className='mr-1 h-4 w-4' />
									Réinitialiser les filtres
								</Button>
							)}
						</PopoverContent>
					</Popover>

					<div className='hidden h-10 shrink-0 items-center gap-1 rounded-md border border-input bg-background p-1 shadow-sm lg:flex'>
						<StatusChip
							tone='all'
							active={status === undefined}
							onClick={() => changeStatus(undefined)}
						>
							Tous
						</StatusChip>
						<StatusChip
							tone='published'
							active={status === 'published'}
							onClick={() => changeStatus('published')}
						>
							Publiés
						</StatusChip>
						<StatusChip
							tone='draft'
							active={status === 'draft'}
							onClick={() => changeStatus('draft')}
						>
							Non publiés
						</StatusChip>
					</div>

					<div className='min-w-2 flex-1' />

					{/* La pagination est descendue SOUS la table le 5 septembre 2026 :
					    le cadre à hauteur fixe lui donne un pied de tableau visible,
					    et elle y gagne les numéros de page. Voir `PaginationBar`. */}

					<BoutonExport
						className='shrink-0'
						disabled={products.isLoading || !products.data?.totalItems}
						construire={async () => ({
							fichier: 'produits',
							titre: 'Produits',
							filtres: [
								debounced && `Recherche : ${debounced}`,
								status === 'published' && 'Publiés',
								status === 'draft' && 'Non publiés',
								...activeFilterTags.map((tag) => tag.label),
							],
							tableaux: tableauxProduits(
								await fetchAllCatalogProducts(pb, catalogQuery),
								{ brandById, supplierById, categoryById },
							),
						})}
					/>
					<Button className='shrink-0' onClick={openCreate}>
						<Plus className='mr-2 h-4 w-4' />
						Nouveau produit
					</Button>
				</div>

				<div className='mt-2 flex min-h-7 min-w-0 items-start gap-2'>
					<div className='flex w-36 shrink-0 items-center gap-2 font-medium text-sm sm:w-48 lg:w-56 xl:w-64'>
						<span className='h-2 w-2 shrink-0 rounded-full bg-emerald-600' />
						<span className='truncate tabular-nums'>
							{products.isLoading
								? '…'
								: `${total} produit${total > 1 ? 's' : ''}`}
						</span>
					</div>

					{filtresActifs && (
						<div className='flex min-w-0 flex-1 flex-wrap items-center gap-1.5'>
							{activeFilterTags.map((filter) => (
								<button
									type='button'
									key={filter.key}
									onClick={filter.clear}
									aria-label={`Retirer le filtre ${filter.label}`}
									// LE MAUVE DU BOUTON « FILTRES », À L'IDENTIQUE. Un tag n'est
									// pas une action : il rappelle ce qui a été posé depuis ce
									// bouton, et porter sa couleur dit d'où il vient sans un mot —
									// ce que faisait le préfixe « Catégorie · », en plus long. Le
									// bleu nuit plein d'avant annonçait au contraire une action, et
									// tirait l'œil hors du tableau, qui est ce qu'on regarde.
									className='inline-flex h-7 max-w-64 items-center gap-1.5 rounded-md border border-input bg-violet-50/80 px-2.5 font-medium text-primary text-xs shadow-sm transition-colors hover:bg-violet-100 dark:bg-violet-950/35 dark:text-foreground dark:hover:bg-violet-900/55'
								>
									<span className='truncate'>{filter.label}</span>
									<X className='h-3.5 w-3.5 shrink-0 opacity-70' />
								</button>
							))}
						</div>
					)}
				</div>

				<AssistantCatalogue
					companyId={activeCompanyId ?? undefined}
					categories={categories.data ?? []}
					onFiltrer={appliquerCriteresAssistant}
					onAnnuler={avantAssistant ? annulerAssistant : undefined}
				/>
			</div>

			{/* `lg:grid-rows-[minmax(0,1fr)]` n'est pas décoratif : sans lui la
			    ligne se dimensionnerait sur son contenu, les deux panneaux
			    déborderaient du cadre — qui est en `overflow-hidden` — et le bas de
			    la table serait coupé au lieu de défiler. */}
			<div
				ref={catalogGridRef}
				className='grid min-h-0 items-start gap-3 p-3 lg:flex-1 lg:grid-cols-[var(--catalog-explorer-width)_1rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:items-stretch lg:gap-0'
				style={
					{
						'--catalog-explorer-width': `${explorerWidth}px`,
					} as CSSProperties
				}
			>
				<div className='hidden lg:contents'>
					<ProductCategoryFilterTree
						categories={categories.data ?? []}
						brands={brands.data ?? []}
						suppliers={suppliers.data ?? []}
						counts={catalogCounts.data}
						categoryValue={categoryId}
						brandValue={brandId}
						supplierValue={supplierId}
						noneValue={NO_RELATION_FILTER}
						onCategoryChange={(value) => {
							setCategoryId(value)
							setPage(1)
						}}
						onBrandChange={(value) => {
							setBrandId(value)
							setPage(1)
						}}
						onSupplierChange={(value) => {
							setSupplierId(value)
							setPage(1)
						}}
						selectedProductCount={selectedProducts.size}
						onProductsDropOnCategory={setBatchCategoryTarget}
						loading={{
							category: categories.isLoading || catalogCounts.isLoading,
							brand: brands.isLoading,
							supplier: suppliers.isLoading,
						}}
					/>
				</div>

				<ResizableExplorerHandle
					label='Redimensionner l’explorateur du catalogue'
					{...explorerResizeHandleProps}
				/>

				<Card className='flex min-h-0 min-w-0 flex-col overflow-hidden lg:h-full'>
					<CardContent
						// Aucun padding : la table prend toute la largeur de la carte, qui
						// lui sert de cadre. Et la page précédente reste lisible pendant le
						// chargement de la suivante, grisée — la table ne se vide pas.
						className={cn(
							'flex min-h-0 flex-1 flex-col p-0',
							products.isFetching && 'opacity-60',
						)}
					>
						{/* Un écran vide doit dire POURQUOI il est vide. Sans ces trois cas,
					    « aucune entreprise active », « lecture en cours » et « 0 résultat
					    pour ces filtres » se ressemblent tous : une table sans ligne. */}
						{!activeCompanyId ? (
							<p className='flex flex-1 items-center justify-center p-12 text-center text-muted-foreground'>
								Aucune entreprise active — sélectionnez-en une pour voir le
								catalogue.
							</p>
						) : products.isLoading ? (
							<div className='flex flex-1 items-center justify-center gap-3 p-12 text-muted-foreground'>
								<Loader2 className='h-5 w-5 animate-spin' />
								<span className='text-sm'>Lecture du catalogue…</span>
							</div>
						) : rows.length === 0 ? (
							<div
								className='flex flex-1 items-center justify-center p-6 sm:p-12'
								aria-live='polite'
							>
								<div className='w-full max-w-lg rounded-xl border bg-muted/30 px-6 py-7 text-center shadow-sm sm:px-8'>
									<div className='mx-auto flex h-11 w-11 items-center justify-center rounded-full border bg-background text-primary shadow-sm'>
										<Search className='h-5 w-5' />
									</div>
									<h2 className='mt-4 font-semibold text-lg tracking-tight'>
										{searchActive
											? 'Aucun produit trouvé'
											: listFiltersActive
												? 'Aucun produit avec ces filtres'
												: 'Le catalogue est vide'}
									</h2>
									<p className='mx-auto mt-2 max-w-sm text-muted-foreground text-sm leading-relaxed'>
										{searchActive && listFiltersActive
											? `La recherche « ${search.trim()} » ne correspond à aucun produit avec les filtres actuels.`
											: searchActive
												? `Aucun produit ne correspond à « ${search.trim()} ».`
												: listFiltersActive
													? 'Essayez de retirer les filtres sélectionnés pour retrouver le catalogue complet.'
													: 'Ajoutez un premier produit pour commencer à construire votre catalogue.'}
									</p>
									{(searchActive || listFiltersActive) && (
										<Button
											type='button'
											variant='outline'
											onClick={clearSearchAndFilters}
											className='mt-5 bg-background shadow-sm hover:bg-violet-50 hover:text-primary dark:hover:bg-violet-950/35'
										>
											<X className='mr-1.5 h-4 w-4' />
											Effacer les filtres et la recherche
										</Button>
									)}
								</div>
							</div>
						) : (
							/* `paginated={false}` : la page vient du serveur. Paginer une
					   seconde fois en mémoire afficherait « 1–10 sur 25 » sous une
					   table qui en montre 25. */
							<ProductTable
								data={lignesAffichees}
								selectedProducts={selectedProducts}
								onSelectedProductsChange={setSelectedProducts}
								paginated={false}
								sorting={sorting}
								onSortingChange={changeSorting}
								onRowClick={ouvrirFiche}
								onDelete={demanderSuppression}
							/>
						)}

						{/* LA BARRE DU MODE SÉLECTION (7 septembre 2026), dans le pied
						    du tableau, au-dessus de la pagination et centrée sur la table.
						    Le mode s'entre par un rectangle tracé sur les lignes et ne se voyait
						    qu'au surlignage : rien ne disait qu'on y était, ni comment en
						    sortir. Elle n'existe que dans ce mode, donc le pied ne grandit
						    que lorsqu'il y a quelque chose à dire.
						    Elle est SOMBRE dans les deux thèmes, et volontairement : c'est
						    une barre d'outils temporaire posée par-dessus un écran clair,
						    pas un élément de la page. */}
						{selectedProducts.size > 0 && (
							<div className='flex justify-center border-t px-3 py-2'>
								<div className='flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 p-1.5 text-slate-100 text-sm shadow-lg'>
									<span className='flex shrink-0 items-center gap-2 pl-2 font-medium'>
										<CheckCheck
											className='h-4 w-4 text-emerald-400'
											aria-hidden='true'
										/>
										<span className='tabular-nums'>
											{selectedProducts.size} sélectionné
											{selectedProducts.size > 1 ? 's' : ''}
										</span>
									</span>

									<DropdownMenu>
										<DropdownMenuTrigger asChild>
											<button
												type='button'
												disabled={selectionGlobalePending}
												className='inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-slate-300 text-xs transition-colors hover:bg-slate-700 hover:text-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-wait disabled:opacity-70'
											>
												{selectionGlobalePending ? (
													<Loader2 className='h-3.5 w-3.5 animate-spin' />
												) : (
													<ListChecks className='h-3.5 w-3.5' />
												)}
												<span>
													{selectionGlobalePending ? 'Sélection…' : 'Étendre'}
												</span>
												<ChevronDown className='h-3 w-3' />
											</button>
										</DropdownMenuTrigger>
										<DropdownMenuContent
											align='start'
											side='top'
											className='w-72'
										>
											<DropdownMenuLabel>
												Étendre la sélection
											</DropdownMenuLabel>
											<DropdownMenuSeparator />
											<DropdownMenuItem
												disabled={pageEntiereSelectionnee || rows.length === 0}
												onSelect={selectionnerPageCourante}
											>
												<Check className='text-primary' />
												<span className='min-w-0 flex-1'>
													<span className='block font-medium'>
														Page actuelle
													</span>
													<span className='block text-muted-foreground text-xs'>
														Ajoute les lignes affichées
													</span>
												</span>
												<span className='tabular-nums text-muted-foreground text-xs'>
													{rows.length}
												</span>
											</DropdownMenuItem>
											<DropdownMenuItem
												disabled={total === 0}
												onSelect={() => void selectionnerTousLesResultats()}
											>
												<CheckCheck className='text-primary' />
												<span className='min-w-0 flex-1'>
													<span className='block font-medium'>
														Toutes les pages
													</span>
													<span className='block text-muted-foreground text-xs'>
														Remplace par tous les résultats filtrés
													</span>
												</span>
												<span className='tabular-nums text-muted-foreground text-xs'>
													{total}
												</span>
											</DropdownMenuItem>
										</DropdownMenuContent>
									</DropdownMenu>

									<span
										aria-hidden='true'
										className='hidden h-5 w-px bg-slate-700 sm:block'
									/>

									<SelectionToggle
										active={selectionSeule}
										onClick={() => setSelectionSeule((vu) => !vu)}
										icon={<Eye className='h-3.5 w-3.5' />}
										label='Sélection seule'
										title='N’afficher que les produits sélectionnés'
									/>

									<span
										aria-hidden='true'
										className='hidden h-5 w-px bg-slate-700 sm:block'
									/>

									{/* Deux boutons, pas un interrupteur : une sélection mixte
									    n'a pas d'état à retourner, et l'intention se dit dans les
									    deux sens. Publier ou dépublier n'écrit QUE `status`. */}
									<span className='flex items-center gap-1 rounded-full bg-slate-800 p-0.5'>
										<SelectionToggle
											active={statutCommun === 'published'}
											disabled={statutBatch.isPending}
											onClick={() => changerStatutSelection('published')}
											icon={<Globe className='h-3.5 w-3.5' />}
											label='Publier'
											title='Publier la sélection sur le site'
											tone='emerald'
										/>
										<SelectionToggle
											active={statutCommun === 'draft'}
											disabled={statutBatch.isPending}
											onClick={() => changerStatutSelection('draft')}
											icon={<PenLine className='h-3.5 w-3.5' />}
											label='Dépublier'
											title='Passer la sélection en non publié'
											tone='amber'
										/>
									</span>

									{statutBatch.isPending && (
										<Loader2 className='h-4 w-4 shrink-0 animate-spin text-slate-400' />
									)}

									<Button
										type='button'
										variant='ghost'
										size='icon'
										aria-label='Quitter le mode sélection'
										title='Quitter le mode sélection (Échap)'
										className='h-7 w-7 shrink-0 rounded-full text-slate-300 hover:bg-slate-800 hover:text-slate-50'
										onClick={viderSelection}
									>
										<X className='h-4 w-4' />
									</Button>
								</div>
							</div>
						)}

						{/* Sous la zone défilante, donc toujours visible : c'est ce que
						    le cadre à hauteur fixe a rendu possible. Elle ne s'affiche
						    qu'avec des lignes — trois messages de vide n'ont pas de
						    « page 1 sur 1 » à annoncer. */}
						{activeCompanyId &&
							!products.isLoading &&
							!selectionSeule &&
							rows.length > 0 && (
								<PaginationBar
									page={page}
									totalPages={totalPages}
									total={total}
									perPage={PER_PAGE}
									disabled={products.isFetching}
									onChange={setPage}
								/>
							)}
					</CardContent>
				</Card>
			</div>

			<CatalogProductDialog
				open={dialogOpen}
				onOpenChange={setDialogOpen}
				onContinue={(designation) =>
					navigate({ to: '/stock/produits/nouveau', search: { designation } })
				}
			/>

			<DeleteProductDialog
				produit={produitASupprimer}
				onOpenChange={(ouvert) => !ouvert && setProduitASupprimer(null)}
			/>

			<ProductBatchCategoryDialog
				target={batchCategoryTarget}
				products={Array.from(selectedProducts.values())}
				onCancel={() => setBatchCategoryTarget(null)}
				onComplete={() => {
					setBatchCategoryTarget(null)
					setSelectedProducts(new Map())
				}}
			/>
		</div>
	)
}

const CATALOG_SORT_FIELDS: Record<string, string> = {
	created: 'created',
	// `name_sort`, pas `name` : SQLite trie en BINARY, donc majuscules d'abord
	// et accents après « Z ». La clé dérivée est calculée à l'écriture par
	// `backend/hooks/product_name_sort_hook.go`. La colonne AFFICHE toujours
	// `name` — la clé ne sert qu'à l'ORDER BY.
	name: 'name_sort',
	price_ttc: 'price_ttc',
	healthScore: 'health',
}

/** Traduit le tri de la table vers la syntaxe PocketBase. Le repli garde le
 * catalogue sur le plus récent même si la table retire momentanément son tri. */
/**
 * Ce que le vendeur apprend d'un lot « Publier » (24 septembre 2026) : combien
 * de fiches sont parties, et LESQUELLES sont restées en brouillon faute de
 * ressources — une image principale, une catégorie. Un lot qui refuserait des
 * fiches sans le dire laisserait croire à une panne du site : « je l'ai publié,
 * il n'y est pas ».
 *
 * Le refus lui-même est décidé dans la mutation
 * (`useUpdateCatalogProductStatusBatch`), pas ici : ce qui suit ne fait que
 * l'annoncer.
 */
function annoncerPublication(resultat: {
	updated: number
	refused: { id: string; name: string; manques: string[] }[]
}) {
	const { updated, refused } = resultat
	const pluriel = (n: number) => (n > 1 ? 's' : '')

	if (refused.length === 0) {
		if (updated > 0)
			toast.success(
				`${updated} produit${pluriel(updated)} publié${pluriel(updated)}`,
			)
		return
	}

	const visibles = refused.slice(0, 5)
	toast.warning(
		updated > 0
			? `${updated} publié${pluriel(updated)}, ${refused.length} non publié${pluriel(refused.length)}`
			: `Aucun produit publié : ${refused.length} fiche${pluriel(refused.length)} incomplète${pluriel(refused.length)}`,
		{
			duration: 12000,
			description: (
				<div className='space-y-1'>
					<p>
						Publication impossible sans image principale ni catégorie. Restés en
						brouillon :
					</p>
					<ul className='list-disc pl-4'>
						{visibles.map((fiche) => (
							<li key={fiche.id}>
								{fiche.name || 'Sans nom'} — manque {dire(fiche.manques)}
							</li>
						))}
					</ul>
					{refused.length > visibles.length && (
						<p>et {refused.length - visibles.length} autre(s).</p>
					)}
				</div>
			),
		},
	)
}

function toCatalogSort(sorting: SortingState) {
	const current = sorting[0]
	const field = current && CATALOG_SORT_FIELDS[current.id]
	if (!current || !field) return '-created'
	return `${current.desc ? '-' : ''}${field}`
}

/**
 * Une bascule de la pastille de sélection. Elle vit sur fond SOMBRE dans les
 * deux thèmes — d'où des couleurs écrites en dur plutôt que des jetons du
 * thème, qui s'inverseraient sous elle.
 */
function SelectionToggle({
	active,
	disabled,
	onClick,
	icon,
	label,
	title,
	tone = 'slate',
}: {
	active: boolean
	disabled?: boolean
	onClick: () => void
	icon: React.ReactNode
	label: string
	title: string
	tone?: 'slate' | 'emerald' | 'amber'
}) {
	const actif = {
		slate: 'bg-slate-100 text-slate-900',
		emerald: 'bg-emerald-500 text-emerald-950',
		amber: 'bg-amber-400 text-amber-950',
	} as const

	return (
		<button
			type='button'
			onClick={onClick}
			disabled={disabled}
			aria-pressed={active}
			title={title}
			className={cn(
				'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50',
				active
					? `${actif[tone]} shadow-sm`
					: 'text-slate-300 hover:bg-slate-700 hover:text-slate-50',
			)}
		>
			{icon}
			<span className='hidden sm:inline'>{label}</span>
		</button>
	)
}

/** La version serrée du groupe de statut pour la barre de commande unique. */
function StatusChip({
	tone,
	active,
	onClick,
	children,
}: {
	tone: 'all' | 'published' | 'draft'
	active: boolean
	onClick: () => void
	children: React.ReactNode
}) {
	const tones = {
		all: {
			idle: 'bg-muted hover:bg-accent',
		},
		published: {
			idle: 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60',
		},
		draft: {
			idle: 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/60',
		},
	} as const

	return (
		<button
			type='button'
			onClick={onClick}
			aria-pressed={active}
			className={cn(
				'h-8 rounded-md px-2.5 font-medium text-primary text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-foreground',
				active
					? 'bg-primary text-primary-foreground shadow-sm dark:text-primary-foreground'
					: tones[tone].idle,
			)}
		>
			{children}
		</button>
	)
}

function CompactBooleanFilter({
	checked,
	onChange,
	icon,
	label,
	count,
	neutre = false,
}: {
	checked: boolean
	onChange: (checked: boolean) => void
	icon: React.ReactNode
	label: string
	/** Combien de fiches ce manque concerne. `undefined` tant que les décomptes
	 *  ne sont pas là — la ligne s'affiche alors sans nombre plutôt qu'avec un
	 *  zéro, qui se lirait « rien à corriger ». */
	count?: number
	/** Le nombre n'est pas un manque : zéro n'est pas affiché en vert. */
	neutre?: boolean
}) {
	return (
		<button
			type='button'
			onClick={() => onChange(!checked)}
			aria-pressed={checked}
			className={cn(
				'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm transition-colors [&_svg]:h-4 [&_svg]:w-4 [&_svg]:shrink-0',
				checked ? 'bg-primary/10 text-primary' : 'hover:bg-muted',
			)}
		>
			{icon}
			<span className='min-w-0 flex-1 truncate'>{label}</span>
			{count !== undefined && (
				<span
					className={cn(
						'shrink-0 text-xs tabular-nums',
						count === 0 && !neutre
							? 'text-emerald-600'
							: 'text-muted-foreground',
					)}
				>
					{count}
				</span>
			)}
			{checked && <Check />}
		</button>
	)
}

/** Un choix parmi trois — ou aucun.
 *
 * Remplace un `<select>` de quatre entrées dont la première ne filtrait rien.
 * Trois boutons montrent l'éventail SANS être ouverts, ce qu'une liste
 * déroulante ne fait jamais : il fallait cliquer pour savoir que « Location »
 * existait.
 *
 * Recliquer le choix actif le retire. C'est le seul retour vers « tous »
 * depuis ce panneau — le libellé vide est parti avec le titre —, mais pas le
 * seul de l'écran : le tag du filtre porte sa croix dans la barre, et
 * « Réinitialiser les filtres » est juste dessous. */
function SegmentedFilter({
	value,
	onChange,
	ariaLabel,
	options,
}: {
	value: string
	onChange: (value: string) => void
	ariaLabel: string
	options: readonly { value: string; label: string }[]
}) {
	return (
		// `fieldset` et non `div role='group'` : c'est le même rôle, en natif.
		// `min-w-0` annule son `min-inline-size: min-content`, qui l'empêcherait
		// de rétrécir sous la largeur de « Opération commerciale ».
		<fieldset
			aria-label={ariaLabel}
			className='flex min-w-0 items-center gap-0.5 rounded-md border border-input bg-background p-1 shadow-sm'
		>
			{options.map((option) => {
				const actif = value === option.value
				return (
					<button
						key={option.value}
						type='button'
						aria-pressed={actif}
						onClick={() => onChange(actif ? '' : option.value)}
						className={cn(
							'h-8 min-w-0 flex-1 truncate rounded-sm px-2 font-medium text-primary text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-foreground',
							actif
								? 'bg-primary text-primary-foreground shadow-sm dark:text-primary-foreground'
								: 'hover:bg-muted',
						)}
					>
						{option.label}
					</button>
				)
			})}
		</fieldset>
	)
}

// Un filtre par entité, sur les listes déjà en cache — 287 marques, 463
// catégories, 43 fournisseurs, toutes lues entières ailleurs. Le filtrage, lui,
// part au SERVEUR : filtrer en mémoire ne verrait que la page affichée.
function FilterSelect({
	value,
	onChange,
	vide,
	noneLabel,
	recherche,
	options,
	loading = false,
}: {
	value: string
	onChange: (value: string) => void
	vide: string
	noneLabel?: string
	recherche: string
	options: { id: string; name: string; depth?: number }[]
	loading?: boolean
}) {
	const [open, setOpen] = useState(false)
	const [search, setSearch] = useState('')
	const selected = options.find((option) => option.id === value)
	const selectedLabel =
		value === NO_RELATION_FILTER ? noneLabel : (selected?.name ?? vide)

	const filteredOptions = useMemo(() => {
		const terme = normalizeFilterText(search.trim())
		if (!terme) return options

		// Quand une sous-catégorie correspond, ses parents restent visibles : la
		// recherche réduit l'arbre sans l'aplatir.
		const inclus = new Set<number>()
		const ancetres: number[] = []
		for (const [index, option] of options.entries()) {
			const depth = option.depth ?? 0
			ancetres.length = depth
			if (normalizeFilterText(option.name).includes(terme)) {
				inclus.add(index)
				for (const ancetre of ancetres) inclus.add(ancetre)
			}
			ancetres[depth] = index
		}
		return options.filter((_, index) => inclus.has(index))
	}, [options, search])

	const select = (nextValue: string) => {
		onChange(nextValue)
		setOpen(false)
		setSearch('')
	}

	return (
		<Popover
			open={open}
			onOpenChange={(nextOpen) => {
				setOpen(nextOpen)
				if (!nextOpen) setSearch('')
			}}
		>
			<PopoverTrigger asChild>
				<Button
					variant='outline'
					aria-expanded={open}
					aria-haspopup='listbox'
					className='w-full justify-between px-2 font-normal'
				>
					<span className='truncate'>{selectedLabel}</span>
					<ChevronsUpDown className='ml-2 h-4 w-4 shrink-0 opacity-50' />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				align='start'
				className='w-[var(--radix-popover-trigger-width)] min-w-[260px] p-0'
			>
				<div className='border-b p-2'>
					<div className='relative'>
						<Search className='-translate-y-1/2 absolute top-1/2 left-2.5 h-4 w-4 text-muted-foreground' />
						<Input
							autoFocus
							value={search}
							onChange={(event) => setSearch(event.target.value)}
							placeholder={recherche}
							className='h-8 pl-8'
						/>
					</div>
				</div>

				<div className='max-h-72 overflow-y-auto p-1'>
					<button
						type='button'
						onClick={() => select('')}
						className='flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent'
					>
						<Check
							className={cn(
								'mr-2 h-4 w-4 shrink-0',
								value ? 'opacity-0' : 'opacity-100',
							)}
						/>
						{vide}
					</button>
					{noneLabel && (
						<button
							type='button'
							onClick={() => select(NO_RELATION_FILTER)}
							className='flex w-full items-center rounded-sm border-b px-2 py-1.5 text-left text-sm hover:bg-accent'
						>
							<Check
								className={cn(
									'mr-2 h-4 w-4 shrink-0',
									value === NO_RELATION_FILTER ? 'opacity-100' : 'opacity-0',
								)}
							/>
							{noneLabel}
						</button>
					)}

					{loading ? (
						<p className='px-2 py-3 text-center text-muted-foreground text-sm'>
							Chargement…
						</p>
					) : filteredOptions.length === 0 ? (
						<p className='px-2 py-3 text-center text-muted-foreground text-sm'>
							Aucun résultat
						</p>
					) : (
						filteredOptions.map((option) => (
							<button
								type='button'
								key={option.id}
								onClick={() => select(option.id)}
								className='flex w-full items-center rounded-sm py-1.5 pr-2 text-left text-sm hover:bg-accent'
								style={{ paddingLeft: `${8 + (option.depth ?? 0) * 16}px` }}
							>
								<Check
									className={cn(
										'mr-2 h-4 w-4 shrink-0',
										value === option.id ? 'opacity-100' : 'opacity-0',
									)}
								/>
								<span className='truncate'>{option.name}</span>
							</button>
						))
					)}
				</div>
			</PopoverContent>
		</Popover>
	)
}

function normalizeFilterText(value: string) {
	return value
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLocaleLowerCase('fr')
}
