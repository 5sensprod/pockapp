// frontend/components/settings/SiteStatsSection.tsx
// ═══════════════════════════════════════════════════════════════════════════
// RÉGLAGES — LECTURE DES STATISTIQUES DE VISITES DU SITE (lot W3)
// ═══════════════════════════════════════════════════════════════════════════
// Clé `stats_api_key` (LECTURE seule des compteurs, distincte de la clé du
// catalogue) et adresse de `web-stats.php`. La clé est enregistrée chiffrée
// et jamais réaffichée : l'état ne dit que « renseignée / absente ».
// Consommée par `GET /api/site/web-stats` (backend/routes/site_web_stats_routes.go).
// ═══════════════════════════════════════════════════════════════════════════

import { Button } from '@/components/ui/button'
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
	useDeleteSiteStatsKey,
	useSetSiteStats,
	useSiteStatsStatus,
} from '@/lib/queries/secrets'
import {
	AlertCircle,
	BarChart3,
	CheckCircle2,
	Eye,
	EyeOff,
	Loader2,
	Trash2,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

export default function SiteStatsSection() {
	const [apiKey, setApiKey] = useState('')
	const [showKey, setShowKey] = useState(false)
	const [endpointUrl, setEndpointUrl] = useState('')
	const [urlTouched, setUrlTouched] = useState(false)

	const { data: status, isLoading } = useSiteStatsStatus()
	const save = useSetSiteStats()
	const deleteKey = useDeleteSiteStatsKey()

	useEffect(() => {
		if (urlTouched || !status) return
		setEndpointUrl(status.endpoint_url || status.default_url)
	}, [status, urlTouched])

	const urlChanged = endpointUrl.trim() !== (status?.endpoint_url ?? '')
	const hasSomethingToSave = !!apiKey.trim() || urlChanged

	const handleSave = async () => {
		const url = endpointUrl.trim()
		if (url && !url.startsWith('https://')) {
			toast.error("L'URL doit commencer par https://")
			return
		}
		try {
			await save.mutateAsync({
				apiKey: apiKey.trim() || undefined,
				endpointUrl: urlChanged && url ? url : undefined,
			})
			toast.success('Paramètres des statistiques enregistrés')
			setApiKey('')
			setShowKey(false)
		} catch (error: any) {
			toast.error(error.message || 'Erreur lors de la sauvegarde')
		}
	}

	const handleDelete = async () => {
		if (!confirm('Supprimer la clé de lecture des statistiques ?')) return
		try {
			await deleteKey.mutateAsync()
			toast.success('Clé supprimée')
		} catch (error: any) {
			toast.error(error.message || 'Erreur lors de la suppression')
		}
	}

	return (
		<Card>
			<CardHeader>
				<CardTitle className='flex items-center gap-2'>
					<BarChart3 className='h-5 w-5' />
					Statistiques de visites du site
				</CardTitle>
				<CardDescription>
					Clé de <strong>lecture</strong> des compteurs de visites
					d'axemusique.shop, affichés dans PocketStats → Web. Elle ne donne
					aucun accès au catalogue.
				</CardDescription>
			</CardHeader>
			<CardContent className='space-y-4'>
				<div className='flex items-center gap-2'>
					{isLoading ? (
						<Loader2 className='h-4 w-4 animate-spin' />
					) : status?.configured ? (
						<>
							<CheckCircle2 className='h-4 w-4 text-green-500' />
							<span className='text-sm text-green-600'>Clé renseignée</span>
						</>
					) : (
						<>
							<AlertCircle className='h-4 w-4 text-amber-500' />
							<span className='text-sm text-amber-600'>Clé absente</span>
						</>
					)}
				</div>

				<div className='space-y-2'>
					<Label htmlFor='site-stats-url'>URL de lecture</Label>
					<Input
						id='site-stats-url'
						type='url'
						value={endpointUrl}
						onChange={(e) => {
							setUrlTouched(true)
							setEndpointUrl(e.target.value)
						}}
					/>
					<p className='text-xs text-muted-foreground'>
						Lue en GET, en HTTPS seulement. Ce qui part : une période et la clé
						; ce qui revient : des compteurs agrégés, sans donnée personnelle.
						{!isLoading && !status?.endpoint_url && (
							<span className='block text-amber-600'>
								Adresse par défaut, utilisée tant qu'aucune autre n'est
								enregistrée.
							</span>
						)}
					</p>
				</div>

				<div className='space-y-2'>
					<Label htmlFor='site-stats-key'>
						{status?.configured
							? "Nouvelle clé (remplacera l'actuelle)"
							: 'Clé X-API-Key'}
					</Label>
					<div className='relative'>
						<Input
							id='site-stats-key'
							type={showKey ? 'text' : 'password'}
							value={apiKey}
							onChange={(e) => setApiKey(e.target.value)}
							className='pr-10'
							autoComplete='off'
						/>
						<Button
							type='button'
							variant='ghost'
							size='icon'
							className='absolute right-0 top-0 h-full px-3'
							onClick={() => setShowKey(!showKey)}
						>
							{showKey ? (
								<EyeOff className='h-4 w-4' />
							) : (
								<Eye className='h-4 w-4' />
							)}
						</Button>
					</div>
					<p className='text-xs text-muted-foreground'>
						Celle de <code>stats_api_key</code> dans le <code>config.php</code>{' '}
						du serveur. Enregistrée chiffrée, jamais réaffichée.
					</p>
				</div>

				<div className='flex items-center justify-between gap-2'>
					{status?.configured ? (
						<Button
							variant='destructive'
							size='sm'
							onClick={handleDelete}
							disabled={deleteKey.isPending}
						>
							{deleteKey.isPending ? (
								<Loader2 className='mr-2 h-4 w-4 animate-spin' />
							) : (
								<Trash2 className='mr-2 h-4 w-4' />
							)}
							Supprimer la clé
						</Button>
					) : (
						<span />
					)}
					<Button
						onClick={handleSave}
						disabled={save.isPending || !hasSomethingToSave}
					>
						{save.isPending && (
							<Loader2 className='mr-2 h-4 w-4 animate-spin' />
						)}
						Enregistrer
					</Button>
				</div>
			</CardContent>
		</Card>
	)
}
