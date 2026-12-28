// frontend/modules/connect/useConnectModule.ts

import { useActiveCompany } from '@/lib/ActiveCompanyProvider'
import { useDebounce } from '@/lib/hooks/useDebounce'
import { fetchAllCustomers, useCustomers } from '@/lib/queries/customers'
import { usePocketBase } from '@/lib/use-pocketbase'
import { useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useState } from 'react'
import type { Customer } from './features/customers/CustomerDialog'
import {
	FILTRES_PAR_DEFAUT,
	filtreClients,
	nombreFiltresActifs,
} from './features/customers/customer-filters'

const PER_PAGE = 20

export function useConnectModule() {
	const { activeCompanyId } = useActiveCompany()
	const navigate = useNavigate()
	const pb = usePocketBase()

	const [searchTerm, setSearchTerm] = useState('')
	const [filtres, setFiltresState] = useState(FILTRES_PAR_DEFAUT)
	const [page, setPage] = useState(1)

	const debouncedSearch = useDebounce(searchTerm, 400)

	const filter = filtreClients({ recherche: debouncedSearch, ...filtres })
	const {
		data: customersData,
		isLoading,
		refetch,
	} = useCustomers({
		companyId: activeCompanyId ?? undefined,
		filter,
		page,
		perPage: PER_PAGE,
	})

	useEffect(() => {
		if (activeCompanyId) refetch()
	}, [activeCompanyId, refetch])

	const customers: Customer[] = useMemo(
		() =>
			customersData?.items.map((c: any) => ({
				id: c.id,
				customer_number: c.customer_number,
				name: c.name,
				email: c.email,
				phone: c.phone,
				company: c.company,
				address: c.address,
				notes: c.notes,
				customer_type: c.customer_type || 'individual',
				payment_terms: c.payment_terms,
				tags: Array.isArray(c.tags)
					? (c.tags as string[])
					: c.tags
						? [String(c.tags)]
						: [],
			})) ?? [],
		[customersData],
	)

	return {
		customers,
		isLoading,
		hasNoCustomers: !isLoading && customers.length === 0,
		searchTerm,
		filtres,
		nombreFiltresActifs: nombreFiltresActifs(filtres),
		setSearchTerm: (term: string) => {
			setSearchTerm(term)
			setPage(1)
		},
		setFiltres: (changement: Partial<typeof FILTRES_PAR_DEFAUT>) => {
			setFiltresState((actuels) => ({ ...actuels, ...changement }))
			setPage(1)
		},
		reinitialiserFiltres: () => {
			setFiltresState(FILTRES_PAR_DEFAUT)
			setPage(1)
		},
		page,
		setPage,
		perPage: PER_PAGE,
		totalItems: customersData?.totalItems ?? 0,
		totalPages: customersData?.totalPages ?? 1,
		/** Tous les clients du filtre en cours, pas la page affichée. */
		chargerTous: () =>
			fetchAllCustomers(pb, {
				companyId: activeCompanyId ?? undefined,
				filter,
			}),
		handleNewCustomer: () => navigate({ to: '/connect/customers/new' }),
		handleEditCustomer: (customer: Customer) =>
			navigate({
				to: '/connect/customers/$customerId/edit',
				params: () => ({ customerId: customer.id }),
			}),
	}
}

export type ConnectModuleData = ReturnType<typeof useConnectModule>
