// frontend/modules/stats/StatsWebPage.tsx
//
// « Qui vient voir le site, et pour quoi ? » — les visites d'axemusique.shop,
// comptées par le site lui-même sans cookie ni IP (lot W1), lues ici par la
// route Go `/api/site/web-stats` (lot W3, 16 décembre 2026).
//
// ⚠️ Pages vues et ENTRÉES, PAS de visiteurs uniques : le serveur n'écrit aucun
// identifiant, il ne peut donc pas reconnaître un visiteur qui revient. Une
// entrée est une page vue arrivée de l'extérieur (moteur, réseau social, lien,
// accès direct), pas depuis une autre page du site.
//
// Cet écran ne calcule RIEN au-delà de la mise en forme : totaux, jours vides,
// noms des produits et rayons, parts des appareils viennent du serveur.

import { BoutonExport } from '@/components/BoutonExport'
import { Badge } from '@/components/ui/badge'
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
import { useJourServeur } from '@/lib/pricing/use-jour-serveur'
import {
	ouvrirDansLeNavigateur,
	urlPubliqueDuSite,
} from '@/lib/site/url-publique'
import { Link } from '@tanstack/react-router'
import {
	AlertCircle,
	ExternalLink,
	Info,
	Loader2,
	Monitor,
	RefreshCw,
	Smartphone,
	Tablet,
} from 'lucide-react'
import { useState } from 'react'
import {
	CartesianGrid,
	Legend,
	Line,
	LineChart,
	ResponsiveContainer,
	Tooltip,
	XAxis,
	YAxis,
} from 'recharts'

import { tableauxStatsWeb } from './tableaux-stats'
import {
	ErreurStatsWeb,
	type StatsPage,
	type StatsWebReponse,
	useStatsWeb,
} from './useStatsWeb'

type Choix = '7' | '30' | '90' | 'libre'

const CHOIX: { id: Choix; label: string }[] = [
	{ id: '7', label: '7 jours' },
	{ id: '30', label: '30 jours' },
	{ id: '90', label: '90 jours' },
	{ id: 'libre', label: 'Personnalisé' },
]

/** Le jour « AAAA-MM-JJ » situé `n` jours avant `iso`. Mise en forme seule. */
const joursAvant = (iso: string, n: number): string => {
	const d = new Date(`${iso}T12:00:00Z`)
	d.setUTCDate(d.getUTCDate() - n)
	return d.toISOString().slice(0, 10)
}

const nombre = (n: number) => new Intl.NumberFormat('fr-FR').format(n)

const jourCourt = (iso: string) =>
	new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', {
		day: 'numeric',
		month: 'short',
		timeZone: 'UTC',
	})

const jourLong = (iso: string) =>
	new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'UTC',
	})

const LIBELLE_SORTE: Record<string, string> = {
	produit: 'Produit',
	rayon: 'Rayon',
	accueil: 'Accueil',
	boutique: 'Boutique',
	mentions: 'Mentions',
	autre: 'Autre',
}

const APPAREILS: Record<string, { label: string; icone: typeof Monitor }> = {
	mobile: { label: 'Mobile', icone: Smartphone },
	tablette: { label: 'Tablette', icone: Tablet },
	ordinateur: { label: 'Ordinateur', icone: Monitor },
}

const libelleAppareil = (device: string) => APPAREILS[device]?.label ?? device

const MESSAGES: Record<string, string> = {
	cle_absente:
		"La clé de lecture des statistiques n'est pas renseignée sur ce poste.",
	cle_refusee:
		'Le site refuse la clé de lecture : vérifiez qu’elle est identique à stats_api_key du serveur.',
	injoignable: 'Le site est injoignable pour le moment.',
	delai_depasse: "Le site n'a pas répondu à temps. Réessayez dans un instant.",
}

export function StatsWebPage() {
	const aujourdhui = useJourServeur()
	const [choix, setChoix] = useState<Choix>('30')
	const [libreDu, setLibreDu] = useState('')
	const [libreAu, setLibreAu] = useState('')

	let from = ''
	let to = ''
	if (choix === 'libre') {
		from = libreDu
		to = libreAu
	} else if (aujourdhui) {
		to = aujourdhui
		from = joursAvant(aujourdhui, Number(choix) - 1)
	}

	const {
		data,
		isLoading,
		isError,
		error,
		refetch,
		isFetching,
		dataUpdatedAt,
	} = useStatsWeb({
		from,
		to,
	})
	const code = error instanceof ErreurStatsWeb ? error.code : ''
	const site = data?.site_url || urlPubliqueDuSite()

	return (
		<div className='container mx-auto px-6 py-8 space-y-6'>
			<div className='flex flex-wrap items-start justify-between gap-4'>
				<div>
					<h1 className='text-3xl font-bold mb-1'>Visites du site</h1>
					<p className='text-muted-foreground'>
						Ce que les visiteurs d'axemusique.shop regardent, et d'où ils
						arrivent.
					</p>
				</div>
				{/* La lecture est gardée 5 minutes (`staleTime`) : le bouton relit le
				    site tout de suite, sans attendre. */}
				<div className='flex items-center gap-3'>
					{dataUpdatedAt > 0 && (
						<span className='text-xs text-muted-foreground'>
							Lu à{' '}
							{new Date(dataUpdatedAt).toLocaleTimeString('fr-FR', {
								hour: '2-digit',
								minute: '2-digit',
							})}
						</span>
					)}
					<BoutonExport
						size='sm'
						disabled={!data || isFetching}
						construire={() => ({
							fichier: 'visites-du-site',
							titre: 'Visites du site',
							periode: {
								du: data?.from,
								au: data?.to,
							},
							tableaux: data
								? tableauxStatsWeb(data, site, LIBELLE_SORTE, libelleAppareil)
								: [],
							documentPdf: async (entreprise) => {
								const { VisitesSitePDF } = await import('./pdf/VisitesSitePDF')
								return (
									<VisitesSitePDF
										data={data as StatsWebReponse}
										libelleSorte={LIBELLE_SORTE}
										libelleAppareil={libelleAppareil}
										entreprise={entreprise}
									/>
								)
							},
						})}
					/>
					<Button
						size='sm'
						variant='outline'
						onClick={() => refetch()}
						disabled={isFetching || !from || !to}
					>
						<RefreshCw
							className={`mr-2 h-4 w-4 ${isFetching ? 'animate-spin' : ''}`}
						/>
						Rafraîchir
					</Button>
				</div>
			</div>

			<div className='flex items-start gap-2 rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-100'>
				<Info className='mt-0.5 h-4 w-4 shrink-0' />
				<p>
					<strong>Pages vues et entrées, pas de visiteurs uniques.</strong> Le
					site ne pose ni cookie ni identifiant et ne garde aucune adresse IP :
					il ne peut pas reconnaître quelqu'un qui revient. Une <em>entrée</em>{' '}
					est une page vue arrivée de l'extérieur (moteur de recherche, réseau
					social, lien, accès direct). Les robots ne sont pas comptés.
				</p>
			</div>

			<Card>
				<CardContent className='flex flex-wrap items-end gap-4 pt-6'>
					<div className='flex flex-wrap gap-2'>
						{CHOIX.map((c) => (
							<Button
								key={c.id}
								size='sm'
								variant={choix === c.id ? 'default' : 'outline'}
								onClick={() => setChoix(c.id)}
							>
								{c.label}
							</Button>
						))}
					</div>
					{choix === 'libre' && (
						<div className='flex flex-wrap items-end gap-3'>
							<div className='space-y-1'>
								<Label htmlFor='web-du'>Du</Label>
								<Input
									id='web-du'
									type='date'
									value={libreDu}
									max={libreAu || aujourdhui || undefined}
									onChange={(e) => setLibreDu(e.target.value)}
								/>
							</div>
							<div className='space-y-1'>
								<Label htmlFor='web-au'>Au</Label>
								<Input
									id='web-au'
									type='date'
									value={libreAu}
									min={libreDu || undefined}
									max={aujourdhui || undefined}
									onChange={(e) => setLibreAu(e.target.value)}
								/>
							</div>
							<p className='pb-2 text-xs text-muted-foreground'>
								366 jours au plus.
							</p>
						</div>
					)}
					{data && (
						<p className='ml-auto text-sm text-muted-foreground'>
							Du {jourLong(data.from)} au {jourLong(data.to)}
						</p>
					)}
				</CardContent>
			</Card>

			{choix === 'libre' && (!from || !to) ? (
				<p className='text-sm text-muted-foreground'>
					Choisissez les deux bornes de la période.
				</p>
			) : isLoading || (!data && !isError) ? (
				<div className='flex items-center gap-2 text-muted-foreground'>
					<Loader2 className='h-4 w-4 animate-spin' />
					Lecture des statistiques…
				</div>
			) : isError ? (
				<Card className='border-amber-300'>
					<CardContent className='flex flex-wrap items-center gap-3 pt-6 text-sm'>
						<AlertCircle className='h-5 w-5 text-amber-500' />
						<span>{MESSAGES[code] ?? (error as Error).message}</span>
						{code === 'cle_absente' || code === 'cle_refusee' ? (
							<Link
								to='/settings/secrets'
								className='text-primary underline underline-offset-2'
							>
								Réglages → Clés API & Secrets
							</Link>
						) : (
							<Button
								size='sm'
								variant='outline'
								onClick={() => refetch()}
								disabled={isFetching}
							>
								Réessayer
							</Button>
						)}
					</CardContent>
				</Card>
			) : data ? (
				<>
					<div className='grid gap-4 sm:grid-cols-2'>
						<Card>
							<CardHeader className='pb-2'>
								<CardDescription>Pages vues</CardDescription>
								<CardTitle className='text-3xl'>
									{nombre(data.totals.views)}
								</CardTitle>
							</CardHeader>
						</Card>
						<Card>
							<CardHeader className='pb-2'>
								<CardDescription>Entrées sur le site</CardDescription>
								<CardTitle className='text-3xl'>
									{nombre(data.totals.entries)}
								</CardTitle>
							</CardHeader>
						</Card>
					</div>

					<Card>
						<CardHeader>
							<CardTitle>Par jour</CardTitle>
							<CardDescription>
								Pages vues et entrées, jour par jour.
							</CardDescription>
						</CardHeader>
						<CardContent>
							<div className='h-72 w-full'>
								<ResponsiveContainer width='100%' height='100%'>
									<LineChart
										data={data.days}
										margin={{ top: 8, right: 16, bottom: 0, left: 0 }}
									>
										<CartesianGrid strokeDasharray='3 3' opacity={0.3} />
										<XAxis
											dataKey='day'
											tickFormatter={jourCourt}
											minTickGap={24}
											fontSize={12}
										/>
										<YAxis allowDecimals={false} fontSize={12} width={40} />
										<Tooltip
											labelFormatter={(l) => jourLong(String(l))}
											formatter={(v) => nombre(Number(v))}
										/>
										<Legend />
										<Line
											type='monotone'
											dataKey='views'
											name='Pages vues'
											stroke='#2563eb'
											strokeWidth={2}
											dot={false}
										/>
										<Line
											type='monotone'
											dataKey='entries'
											name='Entrées'
											stroke='#f59e0b'
											strokeWidth={2}
											dot={false}
										/>
									</LineChart>
								</ResponsiveContainer>
							</div>
						</CardContent>
					</Card>

					<div className='grid gap-6 lg:grid-cols-3'>
						<Card className='lg:col-span-2'>
							<CardHeader>
								<CardTitle>Pages les plus vues</CardTitle>
								<CardDescription>
									Produits et rayons sous leur nom ; un clic ouvre la page du
									site dans le navigateur.
								</CardDescription>
							</CardHeader>
							<CardContent>
								<TableauPages pages={data.pages} site={site} />
							</CardContent>
						</Card>

						<div className='space-y-6'>
							<Card>
								<CardHeader>
									<CardTitle>Provenances</CardTitle>
									<CardDescription>
										D'où arrivent les visiteurs, entrées d'abord.
									</CardDescription>
								</CardHeader>
								<CardContent>
									{data.sources.length === 0 ? (
										<p className='text-sm text-muted-foreground'>
											Aucune visite sur la période.
										</p>
									) : (
										<table className='w-full text-sm'>
											<thead className='text-muted-foreground'>
												<tr>
													<th className='pb-2 text-left font-normal'>Source</th>
													<th className='pb-2 text-right font-normal'>
														Entrées
													</th>
													<th className='pb-2 text-right font-normal'>Vues</th>
												</tr>
											</thead>
											<tbody>
												{data.sources.map((s) => (
													<tr key={s.source} className='border-t'>
														<td className='py-1.5'>{s.label}</td>
														<td className='py-1.5 text-right tabular-nums'>
															{nombre(s.entries)}
														</td>
														<td className='py-1.5 text-right tabular-nums text-muted-foreground'>
															{nombre(s.views)}
														</td>
													</tr>
												))}
											</tbody>
										</table>
									)}
								</CardContent>
							</Card>

							<Card>
								<CardHeader>
									<CardTitle>Appareils</CardTitle>
									<CardDescription>Part des pages vues.</CardDescription>
								</CardHeader>
								<CardContent className='space-y-3'>
									{data.devices.map((d) => {
										const a = APPAREILS[d.device] ?? {
											label: d.device,
											icone: Monitor,
										}
										const Icone = a.icone
										return (
											<div key={d.device} className='space-y-1'>
												<div className='flex items-center justify-between text-sm'>
													<span className='flex items-center gap-2'>
														<Icone className='h-4 w-4 text-muted-foreground' />
														{a.label}
													</span>
													<span className='tabular-nums'>
														{d.share.toLocaleString('fr-FR')} %{' '}
														<span className='text-muted-foreground'>
															({nombre(d.views)})
														</span>
													</span>
												</div>
												<div className='h-2 overflow-hidden rounded bg-muted'>
													<div
														className='h-full bg-blue-600'
														style={{ width: `${d.share}%` }}
													/>
												</div>
											</div>
										)
									})}
									<p className='text-xs text-muted-foreground'>
										Un iPad récent se présente comme un ordinateur.
									</p>
								</CardContent>
							</Card>
						</div>
					</div>
				</>
			) : null}
		</div>
	)
}

function TableauPages({ pages, site }: { pages: StatsPage[]; site: string }) {
	if (pages.length === 0) {
		return (
			<p className='text-sm text-muted-foreground'>
				Aucune page vue sur la période.
			</p>
		)
	}
	return (
		<table className='w-full text-sm'>
			<thead className='text-muted-foreground'>
				<tr>
					<th className='pb-2 text-left font-normal'>Page</th>
					<th className='pb-2 text-right font-normal'>Vues</th>
					<th className='pb-2 text-right font-normal'>Entrées</th>
				</tr>
			</thead>
			<tbody>
				{pages.map((p) => (
					<tr key={`${p.kind}/${p.slug}`} className='border-t'>
						<td className='py-1.5'>
							<div className='flex items-center gap-2'>
								<Badge variant='outline' className='shrink-0 font-normal'>
									{LIBELLE_SORTE[p.kind] ?? p.kind}
								</Badge>
								{p.path ? (
									<button
										type='button'
										className='inline-flex items-center gap-1 text-left hover:underline'
										onClick={() => ouvrirDansLeNavigateur(`${site}${p.path}`)}
										title={`${site}${p.path}`}
									>
										{p.name}
										<ExternalLink className='h-3 w-3 shrink-0 text-muted-foreground' />
									</button>
								) : (
									<span>{p.name}</span>
								)}
							</div>
						</td>
						<td className='py-1.5 text-right tabular-nums'>
							{nombre(p.views)}
						</td>
						<td className='py-1.5 text-right tabular-nums text-muted-foreground'>
							{nombre(p.entries)}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	)
}
