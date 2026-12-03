// frontend/modules/home/components/ModuleRecents.tsx
//
// Derniers éléments saisis, affichés dans les cartes de l'accueil :
// - PocketCash    : derniers tickets de caisse ;
// - PocketConnect : dernier client, dernière facture, dernier devis, dernier
//                   bon de commande ;
// - PocketStock   : derniers produits créés.
//
// Lecture seule, triée par `created`, restreinte à l'entreprise active. Ces
// requêtes ne sont PAS persistées (`CLES_PERSISTEES`, main.tsx) : ce sont des
// données commerciales et nominatives.

import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import { usePocketBase } from '@/lib/use-pocketbase'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

const RAFRAICHIR_MS = 30_000

const euros = new Intl.NumberFormat('fr-FR', {
	style: 'currency',
	currency: 'EUR',
})

function quand(iso: string): string {
	const d = new Date(iso.replace(' ', 'T'))
	if (Number.isNaN(d.getTime())) return ''
	const aujourdhui = new Date()
	const memeJour = d.toDateString() === aujourdhui.toDateString()
	return memeJour
		? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
		: d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })
}

interface Ligne {
	id: string
	titre: string
	detail?: string
	quand: string
	to: string
	params?: Record<string, string>
	prefixe?: string
}

function useRecents(cle: string, charger: () => Promise<Ligne[]>) {
	const { activeCompanyId } = useActiveCompany()
	return useQuery({
		queryKey: ['home-recents', cle, activeCompanyId],
		queryFn: charger,
		enabled: Boolean(activeCompanyId),
		staleTime: RAFRAICHIR_MS,
		refetchInterval: RAFRAICHIR_MS,
	})
}

function nomClient(record: any): string {
	return record?.expand?.customer?.name || record?.customer_name || ''
}

/** Derniers tickets de caisse. */
function RecentsCaisse() {
	const pb = usePocketBase()
	const { activeCompanyId } = useActiveCompany()
	const { data, isLoading } = useRecents('cash', async () => {
		const res = await pb.collection('invoices').getList(1, 4, {
			filter: pb.filter('owner_company = {:c} && is_pos_ticket = true', {
				c: activeCompanyId,
			}),
			sort: '-created',
			expand: 'customer',
			fields: 'id,number,total_ttc,created,invoice_type,expand.customer.name',
		})
		return res.items.map((t: any) => ({
			id: t.id,
			titre: t.number || 'Ticket',
			detail: [
				t.invoice_type === 'credit_note' ? 'Avoir' : '',
				nomClient(t) === 'Client de passage' ? '' : nomClient(t),
				euros.format(t.total_ttc ?? 0),
			]
				.filter(Boolean)
				.join(' · '),
			quand: quand(t.created),
			to: '/cash/tickets/$ticketId',
			params: { ticketId: t.id },
		}))
	})
	return (
		<ListeRecents
			titre='Derniers tickets'
			lignes={data}
			chargement={isLoading}
			vide='Aucun ticket'
		/>
	)
}

/** Dernier client, dernière facture, dernier devis, dernier bon de commande. */
function RecentsConnect() {
	const pb = usePocketBase()
	const { activeCompanyId } = useActiveCompany()
	const { data, isLoading } = useRecents('connect', async () => {
		const parEntreprise = pb.filter('owner_company = {:c}', {
			c: activeCompanyId,
		})
		const premier = (collection: string, filter: string, fields: string) =>
			pb
				.collection(collection)
				.getList(1, 1, {
					filter,
					sort: '-created',
					fields,
					expand: collection === 'customers' ? undefined : 'customer',
				})
				.then((r: any) => r.items[0] as any)
				.catch(() => undefined)

		const champsDoc = 'id,number,total_ttc,created,expand.customer.name'
		const [client, facture, devis, commande] = await Promise.all([
			premier('customers', parEntreprise, 'id,name,created'),
			premier(
				'invoices',
				`${parEntreprise} && is_pos_ticket = false && invoice_type = "invoice"`,
				champsDoc,
			),
			premier('quotes', parEntreprise, champsDoc),
			premier('orders', parEntreprise, `${champsDoc},customer_name`),
		])

		const doc = (r: any) =>
			[r.number || 'Brouillon', nomClient(r), euros.format(r.total_ttc ?? 0)]
				.filter(Boolean)
				.join(' · ')

		const lignes: Ligne[] = []
		if (client)
			lignes.push({
				id: `c-${client.id}`,
				prefixe: 'Client',
				titre: client.name,
				quand: quand(client.created),
				to: '/connect/customers/$customerId',
				params: { customerId: client.id },
			})
		if (facture)
			lignes.push({
				id: `f-${facture.id}`,
				prefixe: 'Facture',
				titre: doc(facture),
				quand: quand(facture.created),
				to: '/connect/invoices/$invoiceId',
				params: { invoiceId: facture.id },
			})
		if (devis)
			lignes.push({
				id: `d-${devis.id}`,
				prefixe: 'Devis',
				titre: doc(devis),
				quand: quand(devis.created),
				to: '/connect/quotes/$quoteId',
				params: { quoteId: devis.id },
			})
		if (commande)
			lignes.push({
				id: `o-${commande.id}`,
				prefixe: 'Commande',
				titre: doc(commande),
				quand: quand(commande.created),
				to: '/connect/orders/$orderId',
				params: { orderId: commande.id },
			})
		return lignes
	})
	return (
		<ListeRecents
			titre='Dernières saisies'
			lignes={data}
			chargement={isLoading}
			vide='Rien de saisi pour le moment'
		/>
	)
}

/** Derniers produits créés au catalogue. */
function RecentsStock() {
	const pb = usePocketBase()
	const { activeCompanyId } = useActiveCompany()
	const { data, isLoading } = useRecents('stock', async () => {
		const res = await pb.collection('products').getList(1, 4, {
			filter: pb.filter('company = {:c}', { c: activeCompanyId }),
			sort: '-created',
			fields: 'id,name,price_ttc,status,created',
		})
		return res.items.map((p: any) => ({
			id: p.id,
			titre: p.name,
			detail: [
				euros.format(p.price_ttc ?? 0),
				p.status === 'draft' ? 'Brouillon' : '',
			]
				.filter(Boolean)
				.join(' · '),
			quand: quand(p.created),
			to: '/stock/produits/$productId',
			params: { productId: p.id },
		}))
	})
	return (
		<ListeRecents
			titre='Nouveaux produits'
			lignes={data}
			chargement={isLoading}
			vide='Aucun produit'
		/>
	)
}

function ListeRecents({
	titre,
	lignes,
	chargement,
	vide,
}: {
	titre: string
	lignes?: Ligne[]
	chargement: boolean
	vide: string
}) {
	let contenu: ReactNode
	if (chargement) {
		contenu = (
			<div className='space-y-1.5'>
				{[0, 1, 2].map((i) => (
					<div key={i} className='h-4 rounded bg-muted animate-pulse' />
				))}
			</div>
		)
	} else if (!lignes || lignes.length === 0) {
		contenu = <p className='text-xs text-muted-foreground'>{vide}</p>
	} else {
		contenu = (
			<ul className='space-y-0.5'>
				{lignes.map((l) => (
					<li key={l.id}>
						<Link
							to={l.to as any}
							params={l.params as any}
							className='flex items-baseline gap-2 rounded px-1.5 py-1 text-xs hover:bg-muted transition-colors'
						>
							{l.prefixe && (
								<span className='w-16 shrink-0 text-muted-foreground'>
									{l.prefixe}
								</span>
							)}
							<span className='min-w-0 flex-1 truncate'>
								<span className='font-medium text-foreground'>{l.titre}</span>
								{l.detail && (
									<span className='text-muted-foreground'> · {l.detail}</span>
								)}
							</span>
							<span className='shrink-0 tabular-nums text-muted-foreground'>
								{l.quand}
							</span>
						</Link>
					</li>
				))}
			</ul>
		)
	}

	return (
		<div className='mt-3 border-t border-border pt-3'>
			<div className='mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'>
				{titre}
			</div>
			{contenu}
		</div>
	)
}

/** Rien pour les modules sans liste de récents. */
export function ModuleRecents({ moduleId }: { moduleId: string }) {
	switch (moduleId) {
		case 'cash':
			return <RecentsCaisse />
		case 'connect':
			return <RecentsConnect />
		case 'stock':
			return <RecentsStock />
		default:
			return null
	}
}
