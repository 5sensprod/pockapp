// Une image sur la page d'UN seul produit (`surLaPage.js`, 15 décembre 2026).
import { describe, expect, it } from 'vitest'
import { etatsCalque } from './calques'
import { elementsPourProduit } from './elementsPourProduit'
import { HORS_STYLE } from './styleCopie'
import { majSeulementPour, surLaPage } from './surLaPage'

const A = { _id: 'a', name: 'Nom a' }
const B = { _id: 'b', name: 'Nom b' }
const ELEMENTS = [
	{ id: 'partout', type: 'image', src: 'http://x/fond.png' },
	{
		id: 'surA',
		type: 'image',
		src: 'http://x/ambiance-a.png',
		seulementPour: 'a',
	},
]
const visibles = (els) =>
	els.filter((el) => el.visible !== false).map((el) => el.id)

describe('surLaPage', () => {
	it('sans `seulementPour`, partout — tous les templates d’avant', () => {
		expect(surLaPage(ELEMENTS[0], A)).toBe(true)
		expect(surLaPage(ELEMENTS[0], null)).toBe(true)
	})

	it('avec, seulement sur la page de CE produit', () => {
		expect(surLaPage(ELEMENTS[1], A)).toBe(true)
		expect(surLaPage(ELEMENTS[1], B)).toBe(false)
		expect(surLaPage(ELEMENTS[1], null)).toBe(false)
	})

	it('le réglage pose le produit de la page, ou rien sans produit', () => {
		expect(majSeulementPour(true, A)).toEqual({ seulementPour: 'a' })
		expect(majSeulementPour(true, null)).toBeNull()
		expect(majSeulementPour(false, A)).toEqual({ seulementPour: null })
	})
})

describe('en planche et dans la bande', () => {
	it('la case du produit l’a, les autres non', () => {
		expect(visibles(elementsPourProduit(ELEMENTS, A))).toEqual([
			'partout',
			'surA',
		])
		expect(visibles(elementsPourProduit(ELEMENTS, B))).toEqual(['partout'])
	})

	it('une case sans produit ne l’a pas', () => {
		expect(visibles(elementsPourProduit(ELEMENTS, null))).toEqual(['partout'])
	})

	it('sans image d’une seule page, une case sans produit rend le modèle tel quel', () => {
		const modele = [ELEMENTS[0]]
		expect(elementsPourProduit(modele, null)).toBe(modele)
	})
})

describe('ailleurs', () => {
	it('les calques le signalent', () => {
		expect(etatsCalque(ELEMENTS[1]).surUnePage).toBe('a')
		expect(etatsCalque(ELEMENTS[0]).surUnePage).toBeNull()
	})

	it('la copie de style ne l’emporte pas', () => {
		expect(HORS_STYLE.has('seulementPour')).toBe(true)
	})
})
