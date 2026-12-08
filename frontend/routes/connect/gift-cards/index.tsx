import { GiftCardsPage } from '@/modules/connect/pages/gift-cards/GiftCardsPage'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/connect/gift-cards/')({
	component: GiftCardsPage,
})
