import { describe, expect, it } from 'vitest'
import {
	FILTRES_PAR_DEFAUT,
	filtreClients,
	morceauDeCodeCarte,
	nombreFiltresActifs,
} from './customer-filters'

const base = { recherche: '', ...FILTRES_PAR_DEFAUT }

describe('filtreClients', () => {
	it('ne filtre rien par défaut', () => {
		expect(filtreClients(base)).toBe('')
		expect(nombreFiltresActifs(FILTRES_PAR_DEFAUT)).toBe(0)
	})

	it('range un client sans type avec les particuliers', () => {
		expect(filtreClients({ ...base, type: 'individual' })).toBe(
			'(customer_type = "individual" || customer_type = "")',
		)
	})

	it('cherche « au moins un » article de dépôt, jamais « tous »', () => {
		expect(filtreClients({ ...base, profil: 'depot_en_cours' })).toBe(
			'consignment_items_via_customer.status ?= "available"',
		)
	})

	it('garde le tag déposant tel que le schéma l’écrit', () => {
		expect(filtreClients({ ...base, profil: 'deposant' })).toBe(
			'tags ~ "déposant"',
		)
	})

	it('combine les filtres par ET', () => {
		const f = filtreClients({
			recherche: 'dupont',
			type: 'professional',
			profil: 'prospect',
			coordonnees: 'sans_email',
		})
		expect(f.split(' && ')).toHaveLength(4)
		expect(f).toContain('email = ""')
		expect(
			nombreFiltresActifs({
				type: 'professional',
				profil: 'prospect',
				coordonnees: 'sans_email',
			}),
		).toBe(3)
	})

	it('échappe les guillemets de la recherche', () => {
		const f = filtreClients({ ...base, recherche: 'a"b' })
		expect(f).toContain('name ~ "a\\"b"')
	})

	it('trouve les porteurs de carte cadeau, quel que soit le statut', () => {
		expect(filtreClients({ ...base, profil: 'carte_cadeau' })).toBe(
			'gift_cards_via_customer.initial_amount ?> 0',
		)
	})

	it('cherche aussi par numéro de carte, sans le préfixe ni les tirets', () => {
		const f = filtreClients({ ...base, recherche: 'AXE-2W1Z-ASAJ' })
		expect(f).toContain('gift_cards_via_customer.code ?~ "2W1ZASAJ"')
		expect(f.split(' && ')).toHaveLength(1)
	})
})

describe('morceauDeCodeCarte', () => {
	it('normalise un code PocketApp et un numéro de carte imprimée', () => {
		expect(morceauDeCodeCarte('axe-2w1z-asaj-b4nq-2')).toBe('2W1ZASAJB4NQ2')
		expect(morceauDeCodeCarte('0665 ASD')).toBe('0665ASD')
	})

	it('ne cherche rien sur une saisie trop courte ou qui n’est pas un code', () => {
		expect(morceauDeCodeCarte('ab')).toBe('')
		expect(morceauDeCodeCarte('AXE')).toBe('')
		expect(morceauDeCodeCarte('jean dupont@x')).toBe('')
	})
})
