import { getLastRouteForModule } from '@/lib/stores/moduleNavigationStore'
// frontend/routes/connect/index.tsx
//
// `/connect` n'a pas d'écran à lui : il rouvre la dernière page du module, ou
// la page Clients. Il affichait avant une seconde copie de la table des
// clients (ConnectView), sans les filtres de `/connect/customers`.
import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/connect/')({
	beforeLoad: () => {
		const last = getLastRouteForModule('connect')
		if (last && last !== '/connect' && last !== '/connect/') {
			throw redirect({ to: last as any })
		}
		throw redirect({ to: '/connect/customers' })
	},
})
