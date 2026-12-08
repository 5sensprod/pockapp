// frontend/lib/queries/gift-cards.ts
// Cartes cadeaux — client des routes locales (09-cartes-cadeaux.md, §4).
//
// Le solde ne s'écrit JAMAIS d'ici : ni `gift_cards`, ni `gift_card_movements`
// n'acceptent d'écriture par l'API. Le débit n'a pas de route à lui, il part
// dans `POST /api/pos/ticket` avec la ligne de paiement qu'il règle.

import { usePocketBase } from '@/lib/use-pocketbase'
import { useMutation, useQueryClient } from '@tanstack/react-query'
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
}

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
	cash_register: string
	session_id?: string
	customer_id: string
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
