import { describe, expect, it } from 'vitest'

import {
	DESCRIPTION_MAX,
	EMPTY_PRODUCT_DETAIL_VALUES,
	messageRefusFormulaire,
	productDetailSchema,
} from './product-detail-form'

describe('description trop longue', () => {
	// Cas réel du 18 décembre 2026 : la MiniFuse 2 Blanc, 68 841 caractères de
	// styles recopiés, refusait TOUTE modification sans un mot.
	it('est refusée AVEC un message lisible', () => {
		const resultat = productDetailSchema.safeParse({
			...EMPTY_PRODUCT_DETAIL_VALUES,
			name: 'Arturia MiniFuse 2',
			description: 'x'.repeat(DESCRIPTION_MAX + 1),
		})
		expect(resultat.success).toBe(false)
		const issue = resultat.error?.issues.find(
			(i) => i.path[0] === 'description',
		)
		expect(issue?.message).toMatch(/Description trop longue/)
	})

	it('passe à la borne exacte', () => {
		const resultat = productDetailSchema.safeParse({
			...EMPTY_PRODUCT_DETAIL_VALUES,
			name: 'Arturia MiniFuse 2',
			description: 'x'.repeat(DESCRIPTION_MAX),
		})
		expect(resultat.success).toBe(true)
	})
})

describe('messageRefusFormulaire', () => {
	it('nomme le champ et dit pourquoi', () => {
		expect(
			messageRefusFormulaire({
				description: {
					type: 'too_big',
					message: 'Description trop longue (20 000 caractères au plus)',
					ref: { name: 'description' },
				},
			}),
		).toBe(
			'Enregistrement refusé — Description : Description trop longue (20 000 caractères au plus)',
		)
	})

	it('descend dans une liste (liens)', () => {
		expect(
			messageRefusFormulaire({
				web_links: [undefined, { url: { message: 'Adresse invalide' } }],
			}),
		).toBe('Enregistrement refusé — Liens : Adresse invalide')
	})

	it('reste lisible sans erreur détaillée', () => {
		expect(messageRefusFormulaire({})).toBe('Enregistrement refusé')
	})
})
