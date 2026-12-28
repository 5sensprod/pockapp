// frontend/modules/connect/components/CustomersPage.tsx
//
// Migré sur ConnectModuleShell.
// Avant : header inline (titre H1, bouton Nouveau), container mx-auto manuel.
// Après : shell gère header/badge/CTA — la page ne fait qu'afficher la table.
//
// Filtres : type, profil (prospect, déposant, état des dépôts) et fiches à
// compléter. La traduction en filtre PocketBase est dans
// `features/customers/customer-filters.ts`, et nulle part ailleurs.

import { BoutonExport } from '@/components/BoutonExport'
import { EmptyState } from '@/components/module-ui'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from '@/components/ui/select'
import { Search, Users, X } from 'lucide-react'
import { ConnectModuleShell } from '../../ConnectModuleShell'
import { CustomerTable } from '../../features/customers/CustomerTable'
import {
	type FiltreCoordonnees,
	type FiltreProfil,
	type FiltreType,
	OPTIONS_COORDONNEES,
	OPTIONS_PROFIL,
	OPTIONS_TYPE,
} from '../../features/customers/customer-filters'
import { useConnectModule } from '../../useConnectModule'
import { tableauxClients } from '../../utils/tableaux-connect'

function FiltreSelect<T extends string>({
	value,
	options,
	onChange,
	label,
}: {
	value: T
	options: { value: T; label: string }[]
	onChange: (value: T) => void
	label: string
}) {
	const actif = value !== options[0]?.value
	return (
		<Select value={value} onValueChange={(v) => onChange(v as T)}>
			<SelectTrigger
				aria-label={label}
				className={`h-8 w-auto min-w-[11rem] text-sm ${actif ? 'border-primary text-primary' : ''}`}
			>
				<SelectValue />
			</SelectTrigger>
			<SelectContent>
				{options.map((o) => (
					<SelectItem key={o.value} value={o.value}>
						{o.label}
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	)
}

export function CustomersPage() {
	const connect = useConnectModule()
	const filtresActifs = connect.nombreFiltresActifs > 0

	return (
		<ConnectModuleShell
			pageTitle='Clients'
			hideBadge
			headerRight={
				<BoutonExport
					size='sm'
					disabled={connect.isLoading || connect.hasNoCustomers}
					construire={async () => ({
						fichier: 'clients',
						titre: 'Clients',
						filtres: [
							connect.searchTerm && `Recherche : ${connect.searchTerm}`,
							...[
								OPTIONS_TYPE.find((o) => o.value === connect.filtres.type),
								OPTIONS_PROFIL.find((o) => o.value === connect.filtres.profil),
								OPTIONS_COORDONNEES.find(
									(o) => o.value === connect.filtres.coordonnees,
								),
							].map((o) => o && !o.value.startsWith('tou') && o.label),
						],
						tableaux: tableauxClients(await connect.chargerTous()),
					})}
				/>
			}
			// Barre de recherche dans la zone centre du subheader
			headerCenter={
				<div className='flex w-full max-w-xl items-center gap-2'>
					<div className='relative min-w-0 flex-1'>
						<Search className='absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground' />
						<Input
							placeholder='Rechercher un client, un n° de carte cadeau…'
							value={connect.searchTerm}
							onChange={(e) => connect.setSearchTerm(e.target.value)}
							className='pl-10 h-8 text-sm'
						/>
					</div>
				</div>
			}
		>
			<div className='flex flex-col gap-4'>
				<div className='flex flex-wrap items-center gap-2'>
					<FiltreSelect<FiltreType>
						label='Type de client'
						value={connect.filtres.type}
						options={OPTIONS_TYPE}
						onChange={(type) => connect.setFiltres({ type })}
					/>
					<FiltreSelect<FiltreProfil>
						label='Profil'
						value={connect.filtres.profil}
						options={OPTIONS_PROFIL}
						onChange={(profil) => connect.setFiltres({ profil })}
					/>
					<FiltreSelect<FiltreCoordonnees>
						label='Fiches à compléter'
						value={connect.filtres.coordonnees}
						options={OPTIONS_COORDONNEES}
						onChange={(coordonnees) => connect.setFiltres({ coordonnees })}
					/>
					{filtresActifs && (
						<Button
							type='button'
							size='sm'
							variant='ghost'
							className='h-8'
							onClick={connect.reinitialiserFiltres}
						>
							<X className='mr-1 h-4 w-4' />
							Réinitialiser
						</Button>
					)}
					{!connect.isLoading && (filtresActifs || connect.searchTerm) && (
						<span className='ml-auto text-sm text-muted-foreground'>
							{connect.totalItems} client{connect.totalItems > 1 ? 's' : ''}
						</span>
					)}
				</div>

				{connect.isLoading ? (
					<div className='flex items-center justify-center py-16'>
						<div className='h-5 w-5 rounded-full border-2 border-primary border-t-transparent animate-spin' />
					</div>
				) : connect.hasNoCustomers ? (
					<EmptyState
						icon={Users}
						title={
							filtresActifs || connect.searchTerm
								? 'Aucun résultat'
								: 'Aucun client pour le moment'
						}
						description={
							filtresActifs || connect.searchTerm
								? 'Aucun client ne correspond à la recherche et aux filtres choisis.'
								: 'Commencez par ajouter votre premier client.'
						}
						fullPage
					/>
				) : (
					<CustomerTable
						data={connect.customers}
						onEditCustomer={connect.handleEditCustomer}
						page={connect.page}
						totalPages={connect.totalPages}
						totalItems={connect.totalItems}
						perPage={connect.perPage}
						onPageChange={connect.setPage}
					/>
				)}
			</div>
		</ConnectModuleShell>
	)
}
