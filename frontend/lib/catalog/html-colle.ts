// Le HTML qu'on colle dans une description, réduit à sa STRUCTURE.
//
// Un copier-coller depuis le site d'un fournisseur recopie aussi ses styles en
// ligne : sur un site fait avec Tailwind, chaque balise porte une soixantaine de
// variables `--tw-…`. Mesuré le 18 décembre 2026 sur la base du magasin :
// 28 fiches importées d'AppPos en portent, la MiniFuse 2 Blanc pèse 68 841
// caractères pour 1 609 de texte, et 13 dépassent les 20 000 que le schéma
// accepte — elles ne s'enregistraient plus du tout.
//
// On garde titres, paragraphes, listes, tableaux, gras, italique et liens ; on
// retire TOUT style, toute classe sauf `wc-…` (le gabarit maison), tout `data-*`,
// les images (elles vont dans la galerie, pas dans le texte) et le code.
//
// ⚠️ La même règle existe en Go, `backend/catalog/descriptionhtml`, qui répare les
// fiches déjà en base (`backend/cmd/description-nettoyer`). Les deux listes
// ci-dessous et celles du Go doivent rester les mêmes.

/** Balises retirées AVEC leur contenu. */
export const BALISES_RETIREES = new Set([
	'script',
	'style',
	'meta',
	'link',
	'title',
	'head',
	'noscript',
	'template',
	'iframe',
	'object',
	'embed',
	'svg',
	'math',
	'form',
	'input',
	'button',
	'textarea',
	'select',
	'img',
	'picture',
	'video',
	'audio',
	'source',
])

/** Balises gardées. Toute autre est DÉBALLÉE : son contenu reste, pas elle. */
export const BALISES_GARDEES = new Set([
	'p',
	'br',
	'hr',
	'div',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'ul',
	'ol',
	'li',
	'strong',
	'b',
	'em',
	'i',
	'u',
	'sub',
	'sup',
	'blockquote',
	'a',
	'table',
	'thead',
	'tbody',
	'tfoot',
	'tr',
	'th',
	'td',
])

export type SortBalise = 'garder' | 'deballer' | 'retirer'

export function sortBalise(balise: string): SortBalise {
	const nom = balise.toLowerCase()
	if (BALISES_RETIREES.has(nom)) return 'retirer'
	if (BALISES_GARDEES.has(nom)) return 'garder'
	return 'deballer'
}

const LIEN_SUR = /^(https?:|mailto:|tel:|\/|#)/i

/**
 * La valeur à garder pour un attribut, ou `null` pour le retirer. Une classe ne
 * garde que ses jetons `wc-…` ; un lien n'est gardé que s'il est sûr.
 */
export function attributGarde(
	balise: string,
	nom: string,
	valeur: string,
): string | null {
	const b = balise.toLowerCase()
	const n = nom.toLowerCase()
	if (n === 'class') {
		const jetons = valeur
			.split(/\s+/)
			.filter((jeton) => /^wc-[a-z0-9_-]+$/i.test(jeton))
		return jetons.length ? jetons.join(' ') : null
	}
	if (b === 'a' && n === 'href') {
		const v = valeur.trim()
		return v !== '' && LIEN_SUR.test(v) ? v : null
	}
	if (b === 'a' && n === 'title') return valeur
	if ((b === 'td' || b === 'th') && (n === 'colspan' || n === 'rowspan')) {
		return /^\d{1,2}$/.test(valeur.trim()) ? valeur.trim() : null
	}
	return null
}

function nettoyerNoeud(noeud: Node) {
	for (const enfant of [...noeud.childNodes]) {
		if (enfant.nodeType === Node.COMMENT_NODE) {
			enfant.remove()
			continue
		}
		if (enfant.nodeType !== Node.ELEMENT_NODE) continue
		const element = enfant as Element
		const sort = sortBalise(element.tagName)
		if (sort === 'retirer') {
			element.remove()
			continue
		}
		nettoyerNoeud(element)
		if (sort === 'deballer') {
			element.replaceWith(...element.childNodes)
			continue
		}
		for (const attribut of [...element.attributes]) {
			const garde = attributGarde(
				element.tagName,
				attribut.name,
				attribut.value,
			)
			if (garde === null) element.removeAttribute(attribut.name)
			else if (garde !== attribut.value)
				element.setAttribute(attribut.name, garde)
		}
	}
}

/** Le HTML collé, réduit à sa structure. À appeler dans le navigateur. */
export function htmlColleNettoye(html: string): string {
	const document = new DOMParser().parseFromString(html, 'text/html')
	nettoyerNoeud(document.body)
	return document.body.innerHTML.trim()
}
