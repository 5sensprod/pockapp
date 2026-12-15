// frontend/modules/stick/labels/utils/surLaPage.js
//
// UNE IMAGE SUR UNE SEULE PAGE (15 décembre 2026, `04-donnees-produit.md`).
// Une affiche est un modèle partagé par tout le tirage : chaque élément est
// sur chaque page. Une image contextuelle (photo d'ambiance, pastille) peut
// n'appartenir qu'à la page d'UN produit : `el.seulementPour` porte l'id de
// ce produit.
//
// - Absent — tous les templates d'avant — : l'élément est sur toutes les pages.
// - Présent : il n'est dessiné QUE sur la page (ou la case de planche) de ce
//   produit. Ailleurs, et dans une case sans produit, il n'existe pas.
//
// Ce n'est pas une épingle (`el.produitId`, `produitDe`) : une épingle dit DE
// QUEL produit un élément lié parle ; ceci dit SUR QUELLE page il se trouve.
// Seule règle, lue par le canvas (`KonvaCanvas.jsx`) et par l'export planche
// et la bande (`elementsPourProduit.js`) ; l'export d'une page clone le canvas.

/** L'élément est-il sur la page de `produitPage` ? (null : page sans produit) */
export const surLaPage = (el, produitPage) =>
	!el?.seulementPour || el.seulementPour === produitPage?._id

/**
 * Ce qu'il faut écrire pour poser l'élément sur la seule page de `produitPage`
 * (`actif`), ou le remettre sur toutes les pages. `null` : rien à faire (pas
 * de produit sur la page).
 */
export const majSeulementPour = (actif, produitPage) => {
	if (!actif) return { seulementPour: null }
	return produitPage?._id ? { seulementPour: produitPage._id } : null
}
