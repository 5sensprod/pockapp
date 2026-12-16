// frontend/modules/home/index.ts
import {
	BarChart2,
	BarChart3,
	Building2,
	ClipboardList,
	Coins,
	FileImage,
	FilePen,
	Gift,
	Globe,
	History,
	LayoutDashboard,
	Menu,
	Monitor,
	Package,
	PieChart,
	Receipt,
	Settings,
	ShoppingCart,
	Store,
	Tags,
	Truck,
	Users,
} from 'lucide-react'
import type { ModuleManifest } from '../_registry'

export const manifest: ModuleManifest = {
	id: 'home',
	name: 'Pocket App',
	description: "Vue d'ensemble des modules",
	pole: 'pilotage',
	icon: LayoutDashboard,
	route: '/',
	color: 'text-foreground',
	iconColor: 'text-white',
	enabled: false,

	sidebarMenu: [
		// ── PocketCash ──────────────────────────────────────────────────────
		{
			id: 'cash',
			label: 'PocketCash',
			icon: ShoppingCart,
			items: [
				{ label: 'Terminal de vente', to: '/cash/terminal/', icon: Monitor },
				{ label: 'Tickets', to: '/cash/tickets', icon: Receipt },
				{ label: 'Rapport Z', to: '/cash/rapport-z', icon: BarChart2 },
				{ label: 'Configuration', to: '/cash/config', icon: Settings },
			],
		},

		// ── PocketConnect ────────────────────────────────────────────────────
		{
			id: 'connect',
			label: 'PocketConnect',
			icon: Users,
			items: [
				{ label: 'Clients', to: '/connect/customers/', icon: Users },
				{ label: 'Factures', to: '/connect/invoices/', icon: Receipt },
				{ label: 'Devis', to: '/connect/quotes/', icon: FilePen },
				{
					label: 'Bons de commande',
					to: '/connect/orders/',
					icon: ClipboardList,
				},
				{ label: 'Cartes cadeaux', to: '/connect/gift-cards/', icon: Gift },
			],
		},

		// ── PocketStock ──────────────────────────────────────────────────────
		// Les entrées reprennent celles du module (`modules/stock/index.ts`) : la
		// barre principale doit ouvrir les mêmes écrans que la barre du module,
		// sinon des pages n'existent que pour qui est déjà dedans. `/stock-apppos`
		// figurait ici et n'existe plus depuis le 18 août 2026 — le lien était
		// mort, et avec lui le seul accès à AppStock depuis l'accueil.
		{
			id: 'stock',
			label: 'PocketStock',
			icon: Package,
			items: [
				{ label: 'Catalogue produits', to: '/stock/produits', icon: Package },
				{ label: 'Marques', to: '/stock/marques', icon: Building2 },
				{ label: 'Catégories', to: '/stock/categories', icon: Tags },
				{ label: 'Fournisseurs', to: '/stock/fournisseurs', icon: Truck },
				{
					label: 'Inventaire physique',
					to: '/stock/inventaire',
					icon: ClipboardList,
				},
			],
		},

		// ── PocketStick ──────────────────────────────────────────────────────
		{
			id: 'stick',
			label: 'PocketStick',
			icon: FileImage,
			items: [{ label: 'Mes affiches', to: '/stick', icon: FileImage }],
		},

		// ── PocketSite ───────────────────────────────────────────────────
		{
			id: 'site',
			label: 'PocketSite',
			icon: Globe,
			items: [
				// La pastille dit ce qui n'a AUCUN automatisme : une fiche publiée
				// jamais envoyée, une fiche supprimée ici et encore en ligne. Le
				// reste — les fiches modifiées — se lit sur la page elle-même.
				{
					label: 'Catalogue en ligne',
					to: '/site/catalogue',
					icon: Store,
					badge: 'site-catalogue',
				},
				{ label: 'Menu de navigation', to: '/site/menu', icon: Menu },
				{
					label: 'Restauration sélective',
					to: '/site/restauration',
					icon: History,
				},
			],
		},

		// ── PocketStats ──────────────────────────────────────────────────
		{
			id: 'stats',
			label: 'PocketStats',
			icon: BarChart3,
			items: [
				{ label: 'Journal des ventes', to: '/stats', icon: BarChart3 },
				{ label: 'Journal des espèces', to: '/stats/especes', icon: Coins },
				{ label: 'Rapports de stock', to: '/stats/rapports', icon: PieChart },
				// Visites d'axemusique.shop (lot W3, 16 décembre 2026). Ce menu est
				// une COPIE de ceux des manifestes : une page ajoutée à un module
				// doit l'être ici aussi, sinon elle n'apparaît pas dans la barre.
				{ label: 'Visites du site', to: '/stats/web', icon: Globe },
			],
		},
	],
}

export { manifest as homeDashboardManifest }
