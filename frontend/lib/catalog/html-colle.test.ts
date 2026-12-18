import { describe, expect, it } from 'vitest'

import { attributGarde, sortBalise } from './html-colle'

// Les mêmes cas que `backend/catalog/descriptionhtml/nettoyer_test.go` : les
// deux copies de la règle doivent répondre pareil.
describe('sortBalise', () => {
	it('garde la structure', () => {
		for (const b of [
			'p',
			'H2',
			'ul',
			'li',
			'table',
			'td',
			'strong',
			'a',
			'div',
		])
			expect(sortBalise(b)).toBe('garder')
	})
	it('déballe les balises de mise en forme', () => {
		for (const b of ['span', 'font', 'section', 'article'])
			expect(sortBalise(b)).toBe('deballer')
	})
	it('retire le code et les images avec leur contenu', () => {
		for (const b of ['script', 'style', 'img', 'iframe', 'svg', 'picture'])
			expect(sortBalise(b)).toBe('retirer')
	})
})

describe('attributGarde', () => {
	it('retire tout style, même les variables Tailwind', () => {
		expect(
			attributGarde('h1', 'style', '--tw-border-spacing-x: 0; color: red'),
		).toBeNull()
	})
	it('ne garde que les classes wc-', () => {
		expect(
			attributGarde('div', 'class', 'wc-product-container mt-4 text-sm'),
		).toBe('wc-product-container')
		expect(attributGarde('div', 'class', 'mt-4 text-sm')).toBeNull()
	})
	it('retire data-*, id et itemprop', () => {
		expect(attributGarde('p', 'data-start', '12')).toBeNull()
		expect(attributGarde('h2', 'id', 'specs')).toBeNull()
		expect(attributGarde('span', 'itemprop', 'name')).toBeNull()
	})
	it("ne garde qu'un lien sûr", () => {
		expect(attributGarde('a', 'href', 'https://arturia.com')).toBe(
			'https://arturia.com',
		)
		expect(attributGarde('a', 'href', 'javascript:alert(1)')).toBeNull()
		expect(attributGarde('p', 'href', 'https://arturia.com')).toBeNull()
	})
	it('garde la fusion de cellules', () => {
		expect(attributGarde('td', 'colspan', '2')).toBe('2')
		expect(attributGarde('td', 'colspan', 'abc')).toBeNull()
	})
})
