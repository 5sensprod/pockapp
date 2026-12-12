// frontend/modules/connect/features/customers/customer-filters.ts
//
// Filtres de la page Clients, traduits en filtre PocketBase. Règle unique :
// la page ne compose aucune clause elle-même.

export type FiltreType =
	| 'tous'
	| 'individual'
	| 'professional'
	| 'administration'
	| 'association'

/** Profil commercial : tags du client, ou état de ses dépôts. */
export type FiltreProfil =
	| 'tous'
	| 'prospect'
	| 'deposant'
	| 'depot_en_cours'
	| 'depot_vendu'
	| 'depot_rendu'
	| 'carte_cadeau'

/** Fiches à compléter : coordonnées manquantes. */
export type FiltreCoordonnees =
	| 'toutes'
	| 'sans_email'
	| 'sans_telephone'
	| 'sans_adresse'

export interface FiltresClients {
	recherche: string
	type: FiltreType
	profil: FiltreProfil
	coordonnees: FiltreCoordonnees
}

export const FILTRES_PAR_DEFAUT: Omit<FiltresClients, 'recherche'> = {
	type: 'tous',
	profil: 'tous',
	coordonnees: 'toutes',
}

export const OPTIONS_TYPE: { value: FiltreType; label: string }[] = [
	{ value: 'tous', label: 'Tous les types' },
	{ value: 'individual', label: 'Particuliers' },
	{ value: 'professional', label: 'Professionnels' },
	{ value: 'administration', label: 'Administrations' },
	{ value: 'association', label: 'Associations' },
]

export const OPTIONS_PROFIL: { value: FiltreProfil; label: string }[] = [
	{ value: 'tous', label: 'Tous les profils' },
	{ value: 'prospect', label: 'Prospects' },
	{ value: 'deposant', label: 'Déposants' },
	{ value: 'depot_en_cours', label: 'Dépôt en cours' },
	{ value: 'depot_vendu', label: 'Article vendu en dépôt' },
	{ value: 'depot_rendu', label: 'Article rendu au déposant' },
	{ value: 'carte_cadeau', label: 'Carte cadeau' },
]

export const OPTIONS_COORDONNEES: {
	value: FiltreCoordonnees
	label: string
}[] = [
	{ value: 'toutes', label: 'Toutes les fiches' },
	{ value: 'sans_email', label: 'Sans e-mail' },
	{ value: 'sans_telephone', label: 'Sans téléphone' },
	{ value: 'sans_adresse', label: 'Sans adresse' },
]

/** Échappe une valeur saisie avant de la placer entre guillemets. */
function litteral(valeur: string): string {
	return `"${valeur.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

const CLAUSE_TYPE: Record<Exclude<FiltreType, 'tous'>, string> = {
	// Un client sans type est affiché « Particulier » (CustomerTable) : il
	// doit sortir avec les particuliers.
	individual: '(customer_type = "individual" || customer_type = "")',
	professional: 'customer_type = "professional"',
	administration: 'customer_type = "administration"',
	association: 'customer_type = "association"',
}

// `consignment_items_via_customer` est la relation inverse : plusieurs
// articles par client, d'où `?=` (« au moins un ») et non `=` (« tous »).
const CLAUSE_PROFIL: Record<Exclude<FiltreProfil, 'tous'>, string> = {
	prospect: 'tags ~ "prospect"',
	deposant: 'tags ~ "déposant"',
	depot_en_cours: 'consignment_items_via_customer.status ?= "available"',
	depot_vendu: 'consignment_items_via_customer.status ?= "sold"',
	depot_rendu: 'consignment_items_via_customer.status ?= "returned"',
	// Toute carte a un montant initial positif : « au moins une carte
	// associée », quel que soit son statut (12 décembre 2026).
	carte_cadeau: 'gift_cards_via_customer.initial_amount ?> 0',
}

const CLAUSE_COORDONNEES: Record<
	Exclude<FiltreCoordonnees, 'toutes'>,
	string
> = {
	sans_email: 'email = ""',
	sans_telephone: 'phone = ""',
	sans_adresse: 'address = ""',
}

/**
 * Ce qu'une saisie peut désigner dans `gift_cards.code` : majuscules, sans
 * espaces ni tirets, et sans le préfixe « AXE » qu'on lit sur l'étiquette
 * mais que la base ne garde pas. Moins de 4 caractères : rien, pour ne pas
 * sortir tous les porteurs sur deux lettres.
 */
export function morceauDeCodeCarte(saisie: string): string {
	const brut = saisie.toUpperCase().replace(/[\s-]/g, '')
	if (!/^[A-Z0-9]+$/.test(brut)) return ''
	const sansPrefixe =
		brut.startsWith('AXE') && brut.length > 3 ? brut.slice(3) : brut
	return sansPrefixe.length >= 4 ? sansPrefixe : ''
}

export function filtreClients(filtres: FiltresClients): string {
	const recherche = filtres.recherche.trim()
	const clauses: string[] = []

	if (recherche) {
		const v = litteral(recherche)
		const code = morceauDeCodeCarte(recherche)
		// Le numéro d'une carte cadeau trouve son porteur (12 décembre 2026).
		const parCarte = code
			? ` || gift_cards_via_customer.code ?~ ${litteral(code)}`
			: ''
		clauses.push(
			`(name ~ ${v} || email ~ ${v} || phone ~ ${v} || company ~ ${v} || customer_number ~ ${v}${parCarte})`,
		)
	}
	if (filtres.type !== 'tous') clauses.push(CLAUSE_TYPE[filtres.type])
	if (filtres.profil !== 'tous') clauses.push(CLAUSE_PROFIL[filtres.profil])
	if (filtres.coordonnees !== 'toutes')
		clauses.push(CLAUSE_COORDONNEES[filtres.coordonnees])

	return clauses.join(' && ')
}

export function nombreFiltresActifs(
	filtres: Omit<FiltresClients, 'recherche'>,
): number {
	return (
		(filtres.type !== 'tous' ? 1 : 0) +
		(filtres.profil !== 'tous' ? 1 : 0) +
		(filtres.coordonnees !== 'toutes' ? 1 : 0)
	)
}
