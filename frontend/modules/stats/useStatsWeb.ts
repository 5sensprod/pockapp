// frontend/modules/stats/useStatsWeb.ts
//
// L'accès aux statistiques de visites d'axemusique.shop (lot W3, 16 décembre
// 2026). Il ne calcule RIEN : tout vient de `GET /api/site/web-stats`, qui
// relaie `server/api/web-stats.php` dans une forme fermée
// (backend/routes/site_web_stats_routes.go). Totaux, jours vides, noms des
// pages et parts des appareils sont faits côté serveur.

import { usePocketBase } from '@/lib/use-pocketbase'
import { useQuery } from '@tanstack/react-query'

export interface StatsCompte {
	views: number
	entries: number
}

export interface StatsJour extends StatsCompte {
	day: string
}

export interface StatsPage extends StatsCompte {
	/** accueil, boutique, mentions, rayon, produit, autre */
	kind: string
	slug: string
	name: string
	/** Chemin public sur le site ; null pour « autre ». */
	path: string | null
}

export interface StatsSource extends StatsCompte {
	source: string
	label: string
}

export interface StatsAppareil {
	device: 'mobile' | 'tablette' | 'ordinateur' | string
	views: number
	/** Pourcentage à une décimale, calculé par le serveur. */
	share: number
}

export interface StatsWebReponse {
	from: string
	to: string
	/** « https://axemusique.shop » : les `path` y sont relatifs. */
	site_url: string
	totals: StatsCompte
	days: StatsJour[]
	pages: StatsPage[]
	sources: StatsSource[]
	devices: StatsAppareil[]
}

/** Erreur avec le code nommé rendu par la route Go. */
export class ErreurStatsWeb extends Error {
	code: string
	constructor(message: string, code: string) {
		super(message)
		this.code = code
	}
}

export function useStatsWeb(params: { from: string; to: string }) {
	const pb = usePocketBase()
	const { from, to } = params

	return useQuery({
		queryKey: ['web-stats', from, to],
		queryFn: async (): Promise<StatsWebReponse> => {
			const token = pb.authStore.token
			const url = `/api/site/web-stats?from=${encodeURIComponent(
				from,
			)}&to=${encodeURIComponent(to)}`
			const res = await fetch(url, {
				headers: { Authorization: token ? `Bearer ${token}` : '' },
			})
			if (!res.ok) {
				const err = await res.json().catch(() => ({}))
				throw new ErreurStatsWeb(
					err.error || `Statistiques indisponibles (${res.status})`,
					err.code || 'inconnu',
				)
			}
			return await res.json()
		},
		enabled: !!from && !!to,
		staleTime: 5 * 60_000,
		retry: false,
	})
}
