// frontend/modules/stock/lib/tableau-fournisseurs.ts
//
// Les fournisseurs en CSV — le PDF, lui, est `SuppliersDirectoryPDF`.
//
// Part du répertoire (`construireRepertoire`), qui écarte les coordonnées
// bancaires et les conditions de règlement : ne pas relire la fiche ici.

import { type Tableau, tableauDepuis } from '@/lib/export/tableau'

import type { RepertoireFournisseurs } from './suppliers-directory'

export function tableauxFournisseurs({
	fournisseurs,
}: RepertoireFournisseurs): Tableau[] {
	return [
		tableauDepuis(
			'Fournisseurs',
			[
				{ titre: 'Fournisseur', valeur: (f) => f.nom },
				{ titre: 'Code', valeur: (f) => f.code },
				{ titre: 'Contact', valeur: (f) => f.contact },
				{ titre: 'E-mail', valeur: (f) => f.email },
				{ titre: 'Téléphone', valeur: (f) => f.telephone },
				{ titre: 'Marques', valeur: (f) => f.marques.join(', ') },
			],
			fournisseurs,
		),
	]
}
