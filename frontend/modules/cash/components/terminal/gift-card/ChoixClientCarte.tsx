// frontend/modules/cash/components/terminal/gift-card/ChoixClientCarte.tsx
// Associer une carte cadeau à un client (11 décembre 2026) : en chercher un,
// en créer un, ou n'en associer aucun — la carte se vend alors avec un simple
// e-mail, ou sans rien.
//
// Le « Client de passage » (getOrCreateDefaultCustomer) n'est jamais proposé :
// il ne sert qu'au document d'encaissement, pas à une carte.

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAllCustomers } from '@/lib/queries/customers'
import { CustomerDialog } from '@/modules/connect/features/customers/CustomerDialog'
import { UserPlus, X } from 'lucide-react'
import * as React from 'react'

export interface ClientCarte {
	id: string
	name: string
	email?: string
}

const NOM_CLIENT_DE_PASSAGE = 'Client de passage'
const EMAIL_FACTICE = 'pos@default.local'

/** L'e-mail utilisable d'un client — jamais l'adresse factice du client de passage. */
export function emailDuClient(client: ClientCarte | null): string {
	const e = client?.email?.trim() ?? ''
	return e === EMAIL_FACTICE ? '' : e
}

export function ChoixClientCarte({
	companyId,
	client,
	onChange,
}: {
	companyId: string | null
	client: ClientCarte | null
	onChange: (client: ClientCarte | null) => void
}) {
	const { data: clients = [] } = useAllCustomers(companyId ?? undefined)
	const [recherche, setRecherche] = React.useState('')
	const [creation, setCreation] = React.useState(false)

	const terme = recherche.trim().toLowerCase()
	const proposes =
		terme.length < 2
			? []
			: clients
					.filter((c) => c.name !== NOM_CLIENT_DE_PASSAGE)
					.filter((c) => {
						const x = c as unknown as Record<string, string | undefined>
						return [x.name, x.email, x.phone, x.company]
							.filter(Boolean)
							.some((v) => (v as string).toLowerCase().includes(terme))
					})
					.slice(0, 6)

	if (client) {
		return (
			<div className='flex items-center justify-between gap-2 rounded-md border px-3 py-2'>
				<div className='min-w-0'>
					<div className='truncate text-sm font-medium'>{client.name}</div>
					<div className='truncate text-xs text-muted-foreground'>
						{emailDuClient(client) || 'pas d’e-mail sur sa fiche'}
					</div>
				</div>
				<Button
					type='button'
					variant='ghost'
					size='icon'
					className='h-7 w-7'
					onClick={() => onChange(null)}
					title='Ne plus associer ce client'
				>
					<X className='h-4 w-4' />
				</Button>
			</div>
		)
	}

	return (
		<div className='space-y-1.5'>
			<div className='flex gap-2'>
				<Input
					value={recherche}
					onChange={(e) => setRecherche(e.target.value)}
					placeholder='Chercher un client (nom, e-mail, téléphone)…'
				/>
				<Button
					type='button'
					variant='outline'
					size='icon'
					onClick={() => setCreation(true)}
					title='Nouveau client'
				>
					<UserPlus className='h-4 w-4' />
				</Button>
			</div>
			{proposes.length > 0 && (
				<div className='rounded-md border'>
					{proposes.map((c) => (
						<button
							key={c.id}
							type='button'
							className='flex w-full items-baseline justify-between gap-2 border-b px-3 py-1.5 text-left text-sm last:border-0 hover:bg-muted'
							onClick={() => {
								onChange({
									id: c.id,
									name: c.name,
									email: (c as unknown as { email?: string }).email,
								})
								setRecherche('')
							}}
						>
							<span className='truncate'>{c.name}</span>
							<span className='truncate text-xs text-muted-foreground'>
								{(c as unknown as { email?: string }).email}
							</span>
						</button>
					))}
				</div>
			)}
			{terme.length >= 2 && proposes.length === 0 && (
				<p className='text-xs text-muted-foreground'>
					Aucun client trouvé — créez-le avec le bouton à droite.
				</p>
			)}
			<CustomerDialog
				open={creation}
				onOpenChange={setCreation}
				onCreated={(c) => onChange(c)}
			/>
		</div>
	)
}
