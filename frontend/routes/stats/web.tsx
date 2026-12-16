// frontend/routes/stats/web.tsx
import { StatsWebPage } from '@/modules/stats'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/stats/web')({
	component: StatsWebPage,
})
