// frontend/lib/queries/gift-cards.ts
// Cartes cadeaux — client des routes locales (09-cartes-cadeaux.md, §4).
//
// Le solde ne s'écrit JAMAIS d'ici : ni `gift_cards`, ni `gift_card_movements`
// n'acceptent d'écriture par l'API. Le débit n'a pas de route à lui, il part
// dans `POST /api/pos/ticket` avec la ligne de paiement qu'il règle.

import { usePocketBase } from '@/lib/use-pocketbase'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type PocketBase from 'pocketbase'

export interface CarteCadeau {
	id: string
	/** Forme stockée, 13 caractères — celle qu'on renvoie au serveur. */
	code: string
	/** Forme imprimée : AXE-XXXX-XXXX-XXXX-C. */
	code_affiche: string
	/** Contenu du QR code et du code-barres. */
	contenu: string
	initial_amount: number
	balance: number
	issued_on: string
	expires_on: string
	status: 'active' | 'epuisee' | 'expiree' | 'annulee'
	/** `genere` (tiré par PocketApp) ou `saisi` (carte déjà imprimée). */
	code_source?: SourceCode
	/** Non sécable : la carte ne sert qu'une fois, le reste est abandonné. */
	single_use?: boolean
}

export type SourceCode = 'genere' | 'saisi'

export interface RefusCarte {
	code: string
	message: string
	solde?: number
}

/**
 * Lit le refus nommé d'une route de carte (ou d'un ticket refusé par une
 * carte). L'écran choisit son comportement sur `code`, jamais sur le texte.
 */
export function refusCarte(err: unknown): RefusCarte | null {
	const data = (err as { response?: Record<string, unknown> })?.response
	if (
		data &&
		typeof data.code === 'string' &&
		typeof data.message === 'string'
	) {
		return {
			code: data.code,
			message: data.message,
			solde: typeof data.solde === 'number' ? data.solde : undefined,
		}
	}
	return null
}

export async function lireCarteCadeau(
	pb: PocketBase,
	ownerCompany: string,
	saisie: string,
): Promise<CarteCadeau> {
	const params = new URLSearchParams({
		owner_company: ownerCompany,
		code: saisie,
	})
	return (await pb.send(`/api/gift-cards/lookup?${params}`, {
		method: 'GET',
	})) as CarteCadeau
}

/** Date « AAAA-MM-JJ » lue en français, sans passer par l'horloge locale. */
export function dateCarte(jour: string): string {
	const [a, m, j] = jour.split('-')
	return a && m && j ? `${j}/${m}/${a}` : jour
}

export interface VenteCarteInput {
	owner_company: string
	cash_register?: string
	session_id?: string
	customer_id: string
	/** Client à qui la carte est associée (facultatif). */
	card_customer_id?: string
	/** Numéro d'une carte déjà imprimée ; absent : PocketApp tire un code. */
	card_code?: string
	/** La carte s'utilise en une seule fois. */
	single_use?: boolean
	amount: number
	buyer_email?: string
	note?: string
	payment: {
		method_code: string
		method_label: string
		accounting_category: string
		amount_received?: number
	}
}

export interface VenteCarteResultat {
	card: CarteCadeau
	document_id: string
	document_number: string
	change: number
}

export function useVendreCarteCadeau() {
	const pb = usePocketBase()
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (input: VenteCarteInput) =>
			(await pb.send('/api/gift-cards/sell', {
				method: 'POST',
				body: JSON.stringify(input),
				headers: { 'Content-Type': 'application/json' },
			})) as VenteCarteResultat,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ['invoices'] })
			queryClient.invalidateQueries({ queryKey: ['cash_movements'] })
			queryClient.invalidateQueries({ queryKey: ['gift-cards'] })
		},
	})
}

// ============================================================================
// PAGE /connect/gift-cards (lot 2)
// ============================================================================

export type StatutCarte = CarteCadeau['status']

/** Une carte telle que la collection la rend — lecture seule. */
export interface CarteCadeauRecord {
	id: string
	code: string
	initial_amount: number
	balance: number
	issued_on: string
	expires_on: string
	status: StatutCarte
	origin: 'vente'
	code_source?: SourceCode
	single_use?: boolean
	buyer_email?: string
	note?: string
	/** Nom du vendeur, gardé à la vente. */
	seller_name?: string
	/** Issue du dernier e-mail : quand, et l'erreur s'il a échoué. */
	last_email_at?: string
	last_email_error?: string
	reminder_sent_at?: string
	customer?: string
	sale_document?: string
	created: string
	expand?: {
		customer?: { id: string; name: string }
		sale_document?: { id: string; number: string }
		created_by?: { id: string; name?: string; email?: string }
	}
}

export interface MouvementCarte {
	id: string
	kind:
		| 'emission'
		| 'utilisation'
		| 'recredit'
		| 'expiration'
		| 'annulation'
		| 'ajustement'
		| 'prolongation'
		| 'abandon'
	amount: number
	balance_after: number
	reason?: string
	created: string
	expand?: {
		invoice?: { id: string; number: string }
		created_by?: { id: string; name?: string; email?: string }
	}
}

export interface EncoursCartes {
	jour: string
	encours: number
	actives: number
	expirent_30j: number
	expirent_30j_montant: number
}

/** Forme imprimée d'un code stocké (miroir de giftcards.Afficher). */
export function afficherCode(code: string, source?: SourceCode): string {
	if (source === 'saisi' || code.length !== 13) return code
	return `AXE-${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8, 12)}-${code.slice(12)}`
}

/** Ce que porte le code-barres (miroir de giftcards.ContenuCarte). */
export function contenuCode(code: string, source?: SourceCode): string {
	return source === 'saisi' ? code : `AXE${code}`
}

/**
 * Le statut d'une carte au jour du SERVEUR : une carte active dont la date
 * de fin est passée est expirée, même avant que la tâche d'expiration ne
 * l'écrive (miroir de giftcards.StatutEffectif).
 */
export function statutEffectif(
	carte: Pick<CarteCadeauRecord, 'status' | 'expires_on'>,
	jour: string | null,
): StatutCarte {
	if (carte.status === 'annulee' || carte.status === 'expiree') {
		return carte.status
	}
	if (jour && carte.expires_on && jour > carte.expires_on) return 'expiree'
	return carte.status
}

/** Ce que la saisie d'une recherche donne à chercher dans `code`. */
export function morceauDeCode(saisie: string): string {
	let s = saisie.toUpperCase().replace(/[\s-]/g, '')
	if (s.startsWith('AXE')) s = s.slice(3)
	return s.replace(/O/g, '0').replace(/[IL]/g, '1')
}

export type FiltreCartes =
	| 'toutes'
	| 'actives'
	| 'expirent'
	| 'epuisees'
	| 'expirees'
	| 'annulees'

export function useCartesCadeaux(params: {
	companyId?: string
	filtre: FiltreCartes
	recherche: string
	jour: string | null
}) {
	const pb = usePocketBase()
	const { companyId, filtre, recherche, jour } = params
	return useQuery({
		queryKey: ['gift-cards', 'list', companyId, filtre, recherche, jour],
		enabled: !!companyId && !!jour,
		queryFn: async () => {
			const j = jour as string
			const dans30 = new Date(`${j}T12:00:00Z`)
			dans30.setUTCDate(dans30.getUTCDate() + 30)
			const limite = dans30.toISOString().slice(0, 10)
			const clauses = ['owner_company = {:societe}']
			switch (filtre) {
				case 'actives':
					clauses.push("status = 'active' && expires_on >= {:jour}")
					break
				case 'expirent':
					clauses.push(
						"status = 'active' && expires_on >= {:jour} && expires_on <= {:limite}",
					)
					break
				case 'epuisees':
					clauses.push("status = 'epuisee'")
					break
				case 'expirees':
					clauses.push(
						"(status = 'expiree' || (status != 'annulee' && expires_on < {:jour}))",
					)
					break
				case 'annulees':
					clauses.push("status = 'annulee'")
					break
			}
			const morceau = morceauDeCode(recherche.trim())
			if (recherche.trim()) {
				clauses.push(
					'(code ~ {:code} || customer.name ~ {:texte} || buyer_email ~ {:texte} || note ~ {:texte})',
				)
			}
			return await pb
				.collection('gift_cards')
				.getList<CarteCadeauRecord>(1, 200, {
					filter: pb.filter(clauses.join(' && '), {
						societe: companyId,
						jour: j,
						limite,
						code: morceau,
						texte: recherche.trim(),
					}),
					sort: '-created',
					expand: 'customer,sale_document,created_by',
				})
		},
	})
}

export function useEncoursCartes(companyId?: string) {
	const pb = usePocketBase()
	return useQuery({
		queryKey: ['gift-cards', 'summary', companyId],
		enabled: !!companyId,
		queryFn: async () =>
			(await pb.send(
				`/api/gift-cards/summary?owner_company=${encodeURIComponent(companyId as string)}`,
				{ method: 'GET' },
			)) as EncoursCartes,
	})
}

export function useMouvementsCarte(carteId?: string) {
	const pb = usePocketBase()
	return useQuery({
		queryKey: ['gift-cards', 'movements', carteId],
		enabled: !!carteId,
		queryFn: async () =>
			await pb.collection('gift_card_movements').getFullList<MouvementCarte>({
				filter: pb.filter('gift_card = {:c}', { c: carteId }),
				sort: 'created',
				expand: 'invoice,created_by',
			}),
	})
}

/** Gestes d'administrateur : le serveur refuse s'il n'en est pas un. */
/** L'adresse à qui partent le décompte et le rappel. Vide : plus d'e-mail. */
export function useEmailCarte() {
	const pb = usePocketBase()
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (input: { carteId: string; email: string }) =>
			(await pb.send(`/api/gift-cards/${input.carteId}/email`, {
				method: 'POST',
				body: JSON.stringify({ email: input.email }),
				headers: { 'Content-Type': 'application/json' },
			})) as CarteCadeau,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ['gift-cards'] })
		},
	})
}

/** Envoie le relevé maintenant, et attend la réponse du serveur d'envoi. */
export function useEnvoyerReleve() {
	const pb = usePocketBase()
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (carteId: string) =>
			await pb.send(`/api/gift-cards/${carteId}/send-statement`, {
				method: 'POST',
			}),
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: ['gift-cards'] })
		},
	})
}

export function useGesteCarte() {
	const pb = usePocketBase()
	const queryClient = useQueryClient()
	return useMutation({
		mutationFn: async (input: {
			carteId: string
			geste: 'cancel' | 'adjust' | 'extend'
			motif: string
			montant?: number
			expires_on?: string
		}) =>
			(await pb.send(`/api/gift-cards/${input.carteId}/${input.geste}`, {
				method: 'POST',
				body: JSON.stringify({
					motif: input.motif,
					montant: input.montant,
					expires_on: input.expires_on,
				}),
				headers: { 'Content-Type': 'application/json' },
			})) as CarteCadeau,
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ['gift-cards'] })
		},
	})
}

/** Les cartes associées à un client — onglet de sa fiche. */
export function useCartesDuClient(customerId?: string) {
	const pb = usePocketBase()
	return useQuery({
		queryKey: ['gift-cards', 'customer', customerId],
		enabled: !!customerId,
		queryFn: async () =>
			await pb.collection('gift_cards').getFullList<CarteCadeauRecord>({
				filter: pb.filter('customer = {:c}', { c: customerId }),
				sort: '-created',
				expand: 'customer,sale_document',
			}),
	})
}
