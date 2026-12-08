// frontend/modules/connect/pages/gift-cards/commun.tsx
// Ce que la page des cartes et la fiche d'une carte partagent.

import { Badge } from '@/components/ui/badge'
import type { StatutCarte } from '@/lib/queries/gift-cards'

export const formatEuros = (v: number) =>
	new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' }).format(
		v,
	)

const LIBELLES_STATUT: Record<StatutCarte, string> = {
	active: 'Active',
	epuisee: 'Épuisée',
	expiree: 'Expirée',
	annulee: 'Annulée',
}

export function BadgeStatut({ statut }: { statut: StatutCarte }) {
	const variante =
		statut === 'active'
			? 'default'
			: statut === 'annulee'
				? 'destructive'
				: 'secondary'
	return <Badge variant={variante}>{LIBELLES_STATUT[statut]}</Badge>
}
