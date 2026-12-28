// frontend/modules/stats/tableaux-stats.ts
//
// Les journaux et les visites du site à exporter. Les nombres, totaux
// compris, sont ceux que les routes Go ont rendus : aucun calcul ici, comme sur
// les écrans dont ces tableaux sont la copie.

import { type Colonne, type Tableau, tableauDepuis } from '@/lib/export/tableau'

import type {
	JournalEspecesReponse,
	JourneeEspeces,
	MouvementEspeces,
} from './useJournalDesEspeces'
import type {
	JournalDocument,
	JournalJour,
	JournalReponse,
} from './useJournalDesVentes'
import type { StatsWebReponse } from './useStatsWeb'

const vuesEntrees = <
	T extends { views: number; entries: number },
>(): Colonne<T>[] => [
	{ titre: 'Pages vues', valeur: (l) => l.views, format: 'nombre' },
	{ titre: 'Entrées', valeur: (l) => l.entries, format: 'nombre' },
]

export function tableauxStatsWeb(
	data: StatsWebReponse,
	site: string,
	libelleSorte: Record<string, string>,
	libelleAppareil: (device: string) => string,
): Tableau[] {
	return [
		tableauDepuis(
			'Par jour',
			[
				{ titre: 'Jour', valeur: (j) => j.day, format: 'date' },
				...vuesEntrees<(typeof data.days)[number]>(),
			],
			data.days,
			['Total', data.totals.views, data.totals.entries],
		),
		tableauDepuis(
			'Pages les plus vues',
			[
				{
					titre: 'Type',
					valeur: (p) => libelleSorte[p.kind] ?? p.kind,
				},
				{ titre: 'Page', valeur: (p) => p.name },
				...vuesEntrees<(typeof data.pages)[number]>(),
				{
					titre: 'Adresse',
					valeur: (p) => (p.path ? `${site}${p.path}` : null),
				},
			],
			data.pages,
		),
		tableauDepuis(
			'Provenances',
			[
				{ titre: 'Source', valeur: (s) => s.label },
				...vuesEntrees<(typeof data.sources)[number]>(),
			],
			data.sources,
		),
		tableauDepuis(
			'Appareils',
			[
				{ titre: 'Appareil', valeur: (d) => libelleAppareil(d.device) },
				{ titre: 'Pages vues', valeur: (d) => d.views, format: 'nombre' },
				{ titre: 'Part', valeur: (d) => d.share, format: 'pourcent' },
			],
			data.devices,
		),
	]
}

export function tableauxJournalVentes(data: JournalReponse): Tableau[] {
	const jours = data.jours ?? []
	const t = data.totaux
	// Les moyens varient d'un magasin et d'une période à l'autre : une colonne
	// par moyen réellement rencontré.
	const moyens = [
		...new Set(jours.flatMap((j) => Object.keys(j.par_moyen ?? {}))),
	].sort((a, b) => a.localeCompare(b, 'fr'))

	return [
		tableauDepuis<JournalJour>(
			'Journées',
			[
				{ titre: 'Jour', pdf: 10, valeur: (j) => j.date, format: 'date' },
				{
					titre: 'Documents',
					pdf: 11,
					valeur: (j) => j.nb_documents,
					format: 'nombre',
				},
				{
					titre: 'Ventes HT',
					pdf: 11,
					valeur: (j) => j.ventes_ht,
					format: 'euros',
				},
				{ titre: 'TVA', pdf: 10, valeur: (j) => j.ventes_tva, format: 'euros' },
				{
					titre: 'Ventes TTC',
					pdf: 11,
					valeur: (j) => j.ventes_du_jour,
					format: 'euros',
				},
				{
					titre: 'Règlements antérieurs',
					pdf: 16,
					valeur: (j) => j.creances,
					format: 'euros',
				},
				{
					titre: 'Acomptes',
					pdf: 10,
					valeur: (j) => j.acomptes,
					format: 'euros',
				},
				{
					titre: 'Remboursements (à déduire)',
					pdf: 19,
					valeur: (j) => j.remboursements,
					format: 'euros',
				},
				{
					titre: 'Cartes cadeaux vendues',
					pdf: 17,
					valeur: (j) => j.cartes_vendues ?? 0,
					format: 'euros',
				},
				{
					titre: 'Réglé par cartes (à déduire)',
					pdf: 19,
					valeur: (j) => j.regle_par_cartes ?? 0,
					format: 'euros',
				},
				{
					titre: 'Remboursé sur cartes',
					pdf: 15,
					valeur: (j) => j.recredite_sur_cartes ?? 0,
					format: 'euros',
				},
				{
					titre: 'Encaissé',
					pdf: 11,
					valeur: (j) => j.encaisse,
					format: 'euros',
				},
				{
					titre: 'Rapport Z',
					valeur: (j) => (j.z_numbers ?? []).join(', '),
				},
				...moyens.map(
					(moyen): Colonne<JournalJour> => ({
						titre: `Dont ${moyen}`,
						valeur: (j) => j.par_moyen?.[moyen],
						format: 'euros',
					}),
				),
			],
			jours,
			[
				'Total',
				t.nb_documents,
				t.ventes_ht,
				t.ventes_tva,
				t.ventes_du_jour,
				t.creances,
				t.acomptes,
				t.remboursements,
				t.cartes_vendues ?? 0,
				t.regle_par_cartes ?? 0,
				t.recredite_sur_cartes ?? 0,
				t.encaisse,
			],
		),
		tableauDepuis<{ jour: string; doc: JournalDocument }>(
			'Documents',
			[
				{ titre: 'Jour', pdf: 10, valeur: (l) => l.jour, format: 'date' },
				{ titre: 'Heure', pdf: 7, valeur: (l) => l.doc.heure },
				{ titre: 'Numéro', pdf: 17, valeur: (l) => l.doc.number },
				{
					titre: 'Nature',
					pdf: 11,
					valeur: (l) => l.doc.nature.replace(/_/g, ' '),
				},
				{ titre: 'Ligne', pdf: 22, valeur: (l) => l.doc.ligne },
				{ titre: 'Client', pdf: 24, valeur: (l) => l.doc.client },
				{ titre: 'Vendeur', pdf: 14, valeur: (l) => l.doc.vendeur },
				{ titre: 'Moyen', pdf: 14, valeur: (l) => l.doc.moyen },
				// Comme à l'écran, un avoir est de l'argent qui sort.
				{
					titre: 'Montant TTC',
					pdf: 12,
					valeur: (l) => (l.doc.nature === 'avoir' ? -l.doc.ttc : l.doc.ttc),
					format: 'euros',
				},
			],
			jours.flatMap((j) =>
				(j.documents ?? []).map((doc) => ({ jour: j.date, doc })),
			),
		),
	]
}

export function tableauxJournalEspeces(
	jours: JourneeEspeces[],
	libelleType: (type: string) => string,
	/** Omis quand l'écran filtre les journées : les totaux du serveur portent
	 *  sur la période entière et ne seraient pas ceux des lignes au-dessus. */
	totaux?: JournalEspecesReponse['totaux'],
): Tableau[] {
	return [
		tableauDepuis<JourneeEspeces>(
			'Journées',
			[
				{ titre: 'Jour', valeur: (j) => j.date, format: 'date' },
				{
					titre: 'Fonds d’ouverture',
					valeur: (j) => (j.ouverture_connue ? j.solde_ouverture : null),
					format: 'euros',
				},
				{
					titre: 'Espèces des ventes',
					valeur: (j) => j.especes_des_ventes,
					format: 'euros',
				},
				{ titre: 'Apports', valeur: (j) => j.apports, format: 'euros' },
				{ titre: 'Sorties', valeur: (j) => j.sorties, format: 'euros' },
				{
					titre: 'Remises en banque',
					valeur: (j) => j.remises_en_banque,
					format: 'euros',
				},
				{
					titre: 'Remboursements',
					valeur: (j) => j.remboursements,
					format: 'euros',
				},
				{
					titre: 'Solde théorique',
					valeur: (j) => j.solde_theorique,
					format: 'euros',
				},
				{
					titre: 'Compté',
					valeur: (j) => (j.comptage_connu ? j.compte : null),
					format: 'euros',
				},
				{
					titre: 'Écart',
					valeur: (j) => (j.comptage_connu ? j.ecart : null),
					format: 'euros',
				},
			],
			jours,
			totaux && [
				'Total',
				null,
				totaux.especes_des_ventes,
				totaux.apports,
				totaux.sorties,
				totaux.remises_en_banque,
				totaux.remboursements,
			],
		),
		tableauDepuis<{ jour: string; m: MouvementEspeces }>(
			'Mouvements',
			[
				{ titre: 'Jour', pdf: 10, valeur: (l) => l.jour, format: 'date' },
				{ titre: 'Heure', pdf: 7, valeur: (l) => l.m.heure },
				{ titre: 'Type', pdf: 14, valeur: (l) => libelleType(l.m.type) },
				{
					titre: 'Sens',
					pdf: 10,
					valeur: (l) =>
						l.m.sens > 0 ? 'Entrée' : l.m.sens < 0 ? 'Sortie' : 'Non compté',
				},
				{
					titre: 'Montant',
					pdf: 11,
					valeur: (l) => l.m.montant,
					format: 'euros',
				},
				{ titre: 'Motif', pdf: 40, valeur: (l) => l.m.motif },
				{ titre: 'Document', pdf: 17, valeur: (l) => l.m.document },
				{ titre: 'Auteur', pdf: 16, valeur: (l) => l.m.auteur },
			],
			jours.flatMap((j) =>
				(j.mouvements ?? []).map((m) => ({ jour: j.date, m })),
			),
		),
	]
}
