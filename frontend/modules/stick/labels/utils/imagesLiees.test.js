// Le logo de la marque et l'image de la catégorie, ajoutés depuis l'onglet
// « Infos produit », suivent le produit de CHAQUE page et de CHAQUE case.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// `ajoutsProduit` importe la fiche Konva, qui exige `canvas` sous Node
vi.mock('./ficheKonva', () => ({
	FICHE_PAR_DEFAUT: {},
	construireFiche: () => ({ height: 0 }),
}))
import { casesDuTirage } from '../lib/tirage'
import useLabelStore, { cibleEpinglee } from '../store/useLabelStore'
import { ajouterImageLiee } from './ajoutsProduit'
import { produitDe, resolvePropForElement } from './dataBinding'
import { elementsPourProduit } from './elementsPourProduit'

const etat = () => useLabelStore.getState()
const p = (id, marque, categorie) => ({
	_id: id,
	name: `Nom ${id}`,
	price: 10,
	brand_ref: { name: `Marque ${id}`, image: marque },
	category_image: categorie,
	meta_data: [],
	gallery_images: [],
})
const A = p('a', 'http://x/marque-a.png', 'http://x/cat-a.png')
const B = p('b', 'http://x/marque-b.png', 'http://x/cat-b.png')
const C = p('c', '', '') // ni logo ni image de catégorie

beforeAll(() => {
	// `proportionsImage` : pas d'Image sous Node
	globalThis.Image = class {
		set src(_v) {
			queueMicrotask(() => this.onerror?.())
		}
	}
})

beforeEach(() => {
	etat().startNewDocument()
	etat().setFormatTirage('page')
	etat().setSelectedProducts([A, B, C])
})

const srcEcran = () => {
	const s = etat()
	return s.elements
		.filter((el) => el.type === 'image')
		.map(
			(el) =>
				resolvePropForElement(
					el.src,
					el,
					produitDe(el, s.selectedProduct, s.produitsParId),
				) ?? '',
		)
}

describe('logo de marque et image de catégorie liés', () => {
	it.each(['brand_image', 'category_image'])(
		'%s suit la page affichée',
		async (cle) => {
			await ajouterImageLiee(cle)
			const el = etat().elements.at(-1)
			expect(el.dataBinding).toBe(cle)
			expect(el.produitId).toBeUndefined()
			expect(el.src).toBe('')

			const vus = []
			for (let i = 0; i < 3; i++) {
				vus.push(srcEcran()[0])
				etat().goToNextProduct()
			}
			const suffixe = cle === 'brand_image' ? 'marque' : 'cat'
			expect(vus).toEqual([
				`http://x/${suffixe}-a.png`,
				`http://x/${suffixe}-b.png`,
				'',
			])
		},
	)

	it('chaque case de la planche porte le logo de SON produit', async () => {
		await ajouterImageLiee('brand_image')
		await ajouterImageLiee('category_image')
		const s = etat()
		const cases = casesDuTirage(s)
		const rendu = cases.map((c) =>
			elementsPourProduit(s.elements, s.produitsParId[c.productId] ?? null, {
				produitsParId: s.produitsParId,
			})
				.filter((el) => el.type === 'image')
				.map((el) => el.src),
		)
		expect(rendu).toEqual([
			['http://x/marque-a.png', 'http://x/cat-a.png'],
			['http://x/marque-b.png', 'http://x/cat-b.png'],
			['', ''],
		])
	})

	// Le bug du 15 décembre 2026 : l'en-tête d'« Infos produit » proposait les
	// produits du tirage ; en choisir un ÉPINGLAIT le logo sur toutes les pages.
	it("choisir un produit du tirage n'épingle pas : chaque page garde SON logo", async () => {
		etat().choisirProduitCible('a')
		expect(etat().produitCible).toBeNull()
		await ajouterImageLiee('brand_image')
		expect(etat().elements.at(-1).produitId).toBeUndefined()
		etat().goToNextProduct()
		expect(srcEcran()[0]).toBe('http://x/marque-b.png')
	})

	it("une cible choisie AVANT sa mise au tirage n'épingle plus", async () => {
		etat().choisirProduitCible(p('d', 'http://x/marque-d.png', ''))
		expect(cibleEpinglee(etat())).toBe('d')
		etat().ajouterAuTirage([etat().produitsParId.d])
		expect(cibleEpinglee(etat())).toBeNull()
		await ajouterImageLiee('brand_image')
		expect(etat().elements.at(-1).produitId).toBeUndefined()
	})

	it('un produit HORS tirage reste une épingle (affiche de pack)', async () => {
		etat().choisirProduitCible(p('d', 'http://x/marque-d.png', ''))
		await ajouterImageLiee('brand_image')
		expect(etat().elements.at(-1).produitId).toBe('d')
		etat().goToNextProduct()
		expect(srcEcran()[0]).toBe('http://x/marque-d.png')
	})
})
