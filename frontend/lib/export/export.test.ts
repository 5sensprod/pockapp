// Ce que le client ouvre : un CSV lisible par un tableur français, un PDF où
// aucune ligne ne manque.

import { describe, expect, it } from 'vitest'

import { construireCsv } from './csv'
import { pasRond, secteur } from './graphiques-pdf'
import { construireListePdf, pourHelvetica, texteCellule } from './liste-pdf'
import { type Cellule, type Colonne, tableauDepuis } from './tableau'
import { libellePeriode, nomDuFichier } from './telecharger'

const csvDe = (
	valeur: Cellule,
	format?: Colonne<Cellule>['format'],
): string => {
	const csv = construireCsv([
		tableauDepuis(
			'T',
			[{ titre: 'A', valeur: (v: Cellule) => v, format }],
			[valeur],
		),
	])
	return csv.slice('\uFEFFA\r\n'.length, -2)
}

describe('le CSV', () => {
	it('commence par la marque UTF-8 et sépare par des points-virgules', () => {
		const csv = construireCsv([
			tableauDepuis(
				'Liste',
				[
					{ titre: 'Désignation', valeur: (l: [string, number]) => l[0] },
					{ titre: 'Prix', valeur: (l) => l[1], format: 'euros' },
				],
				[['Éclat', 19.990000000000002]],
				['Total', 5],
			),
		])
		expect(csv).toBe('\uFEFFDésignation;Prix\r\nÉclat;19,99\r\nTotal;5,00\r\n')
	})

	it('protège séparateurs, guillemets et retours à la ligne', () => {
		expect(csvDe('a;b')).toBe('"a;b"')
		expect(csvDe('Ampli 12" \n neuf')).toBe('"Ampli 12"" \n neuf"')
	})

	it('neutralise une formule, pas un téléphone ni un nombre négatif', () => {
		expect(csvDe('=1+1')).toBe("'=1+1")
		expect(csvDe('@SOMME(A1)')).toBe("'@SOMME(A1)")
		expect(csvDe('-A1')).toBe("'-A1")
		expect(csvDe('+33 6 12 34 56 78')).toBe('+33 6 12 34 56 78')
		expect(csvDe(-12.5, 'euros')).toBe('-12,50')
	})

	it('écrit les jours sans décalage de fuseau, et rien pour le vide', () => {
		expect(csvDe('2026-12-28', 'date')).toBe('28/12/2026')
		expect(csvDe('pas une date', 'date')).toBe('pas une date')
		expect(csvDe(null)).toBe('')
		expect(csvDe(Number.NaN, 'euros')).toBe('')
	})

	it('nomme chaque tableau quand il y en a plusieurs', () => {
		const t = (nom: string) =>
			tableauDepuis(nom, [{ titre: 'A', valeur: (n: number) => n }], [1])
		expect(construireCsv([t('Un'), t('Deux')])).toBe(
			'\uFEFFUn\r\nA\r\n1\r\n\r\nDeux\r\nA\r\n1\r\n',
		)
	})
})

describe('le PDF de liste', () => {
	it('écrit toutes les lignes, sur autant de pages que nécessaire', () => {
		const lignes = Array.from({ length: 3000 }, (_, i) => `REF-${i}`)
		const doc = construireListePdf({
			titre: 'Produits',
			sousTitres: [],
			tableaux: [
				tableauDepuis('Produits', [{ titre: 'Réf', valeur: (l) => l }], lignes),
			],
		})
		const contenu = (doc.internal as unknown as { pages: string[][] }).pages
			.flat()
			.join('\n')
		const ecrites = new Set(contenu.match(/REF-\d+/g))
		expect(ecrites.size).toBe(3000)
		expect(doc.getNumberOfPages()).toBeGreaterThan(80)
	}, 20_000)

	it('ne garde que les caractères que la police sait dessiner', () => {
		expect(pourHelvetica('Été\u202f12\u00a0€ 🎸 → œuvre')).toBe(
			'Été 12 € œuvre',
		)
		expect(texteCellule(1234567.5, 'euros')).toBe('1 234 567,50 €')
		expect(texteCellule(-3, 'nombre')).toBe('-3')
	})
})

describe('les graphiques', () => {
	it('dessine un tour complet en deux arcs', () => {
		expect(secteur(10, 0, 1).match(/A/g)).toHaveLength(2)
		expect(secteur(10, 0, 0.6)).toContain('A 10 10 0 1 1')
		expect(secteur(10, 0, 0.4)).toContain('A 10 10 0 0 1')
	})
	it('gradue en nombres ronds et entiers', () => {
		expect([0, 3, 17, 940].map(pasRond)).toEqual([1, 1, 5, 500])
	})
})

it('nomme le fichier d’après la période, sinon le jour', () => {
	expect(nomDuFichier('x', { du: '2026-01-01', au: '2026-01-31' })).toBe(
		'x-2026-01-01-au-2026-01-31',
	)
	expect(nomDuFichier('x', {}, new Date(2026, 11, 28))).toBe('x-2026-12-28')
	expect(libellePeriode({ du: '2026-01-01' })).toBe('Depuis le 01/01/2026')
})
