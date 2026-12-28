// frontend/modules/stats/pdf/VisitesSitePDF.tsx
//
// Les visites du site en PDF, graphiques compris. Comme l'écran, ce document ne
// calcule rien : totaux, jours vides et parts des appareils viennent du serveur.

import { Barres, Courbes } from '@/lib/export/graphiques-pdf'
import { pourHelvetica } from '@/lib/export/liste-pdf'
import { dateFr } from '@/lib/export/tableau'
import { Document, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

import type { StatsWebReponse } from '../useStatsWeb'

const BLEU = '#2563eb'
const ORANGE = '#f59e0b'

const nombre = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')

const styles = StyleSheet.create({
	page: {
		paddingTop: 32,
		paddingHorizontal: 32,
		paddingBottom: 40,
		fontSize: 9,
		fontFamily: 'Helvetica',
		color: '#111',
	},
	entete: {
		borderBottom: '2pt solid #111',
		paddingBottom: 8,
		marginBottom: 12,
	},
	titre: { fontSize: 16, fontFamily: 'Helvetica-Bold' },
	sousTitre: { fontSize: 8, color: '#555', marginTop: 4 },
	cartes: { flexDirection: 'row', gap: 10, marginBottom: 12 },
	carte: {
		flex: 1,
		border: '1pt solid #ddd',
		borderRadius: 3,
		padding: 8,
	},
	carteTitre: { fontSize: 8, color: '#555' },
	carteValeur: { fontSize: 16, fontFamily: 'Helvetica-Bold', marginTop: 3 },
	section: { marginBottom: 14 },
	titreSection: {
		fontSize: 11,
		fontFamily: 'Helvetica-Bold',
		marginBottom: 6,
		paddingBottom: 3,
		borderBottom: '1pt solid #ccc',
	},
	deux: { flexDirection: 'row', gap: 20 },
	titres: {
		flexDirection: 'row',
		backgroundColor: '#f0f0f0',
		padding: 3,
		fontFamily: 'Helvetica-Bold',
		fontSize: 8,
	},
	ligne: {
		flexDirection: 'row',
		paddingVertical: 2.5,
		paddingHorizontal: 3,
		borderBottom: '0.5pt solid #eee',
		fontSize: 8,
	},
	type: { width: '14%' },
	page_: { width: '62%', paddingRight: 6 },
	chiffre: { width: '12%', textAlign: 'right' },
	note: {
		fontSize: 7,
		color: '#555',
		padding: 6,
		backgroundColor: '#f7f7f7',
	},
	pied: {
		position: 'absolute',
		bottom: 18,
		left: 32,
		right: 32,
		fontSize: 7,
		color: '#777',
		textAlign: 'center',
	},
})

/** « 28/12 » */
const jourCourt = (iso: string) => (dateFr(iso) ?? iso).slice(0, 5)

export function VisitesSitePDF({
	data,
	libelleSorte,
	libelleAppareil,
	entreprise,
	genereLe = new Date(),
}: {
	data: StatsWebReponse
	libelleSorte: Record<string, string>
	libelleAppareil: (device: string) => string
	entreprise?: string
	genereLe?: Date
}) {
	return (
		<Document title='Visites du site'>
			<Page size='A4' style={styles.page}>
				<View style={styles.entete}>
					<Text style={styles.titre}>Visites du site</Text>
					<Text style={styles.sousTitre}>
						{[
							entreprise,
							data.site_url.replace(/^https?:\/\//, ''),
							`Du ${dateFr(data.from)} au ${dateFr(data.to)}`,
							`Édité le ${genereLe.toLocaleDateString('fr-FR')}`,
						]
							.filter((t): t is string => !!t)
							.map(pourHelvetica)
							.join('  -  ')}
					</Text>
				</View>

				<View style={styles.cartes}>
					<View style={styles.carte}>
						<Text style={styles.carteTitre}>Pages vues</Text>
						<Text style={styles.carteValeur}>{nombre(data.totals.views)}</Text>
					</View>
					<View style={styles.carte}>
						<Text style={styles.carteTitre}>Entrées sur le site</Text>
						<Text style={styles.carteValeur}>
							{nombre(data.totals.entries)}
						</Text>
					</View>
				</View>

				<View style={styles.section} wrap={false}>
					<Text style={styles.titreSection}>Par jour</Text>
					<Courbes
						largeur={531}
						hauteur={170}
						formater={nombre}
						etiquettes={data.days.map((j) => jourCourt(j.day))}
						series={[
							{
								nom: 'Pages vues',
								couleur: BLEU,
								valeurs: data.days.map((j) => j.views),
							},
							{
								nom: 'Entrées',
								couleur: ORANGE,
								valeurs: data.days.map((j) => j.entries),
							},
						]}
					/>
				</View>

				<View style={[styles.section, styles.deux]} wrap={false}>
					<View style={{ flex: 1 }}>
						<Text style={styles.titreSection}>Provenances (entrées)</Text>
						{data.sources.length === 0 ? (
							<Text>Aucune visite sur la période.</Text>
						) : (
							<Barres
								couleur={BLEU}
								lignes={data.sources.slice(0, 10).map((s) => ({
									nom: pourHelvetica(s.label),
									valeur: s.entries,
									texte: nombre(s.entries),
								}))}
							/>
						)}
						{data.sources.length > 10 && (
							<Text style={[styles.sousTitre, { marginTop: 6 }]}>
								{`Les 10 premières sur ${data.sources.length}.`}
							</Text>
						)}
					</View>
					<View style={{ flex: 1 }}>
						<Text style={styles.titreSection}>Appareils (pages vues)</Text>
						<Barres
							couleur={BLEU}
							lignes={data.devices.map((d) => ({
								nom: libelleAppareil(d.device),
								valeur: d.views,
								texte: `${String(d.share).replace('.', ',')} % (${nombre(d.views)})`,
							}))}
						/>
					</View>
				</View>

				<View style={styles.section}>
					<Text style={styles.titreSection} minPresenceAhead={60}>
						Pages les plus vues
					</Text>
					<View style={styles.titres} fixed>
						<Text style={styles.type}>Type</Text>
						<Text style={styles.page_}>Page</Text>
						<Text style={styles.chiffre}>Vues</Text>
						<Text style={styles.chiffre}>Entrées</Text>
					</View>
					{data.pages.map((p) => (
						<View key={`${p.kind}/${p.slug}`} style={styles.ligne} wrap={false}>
							<Text style={styles.type}>{libelleSorte[p.kind] ?? p.kind}</Text>
							<Text style={styles.page_}>{pourHelvetica(p.name)}</Text>
							<Text style={styles.chiffre}>{nombre(p.views)}</Text>
							<Text style={styles.chiffre}>{nombre(p.entries)}</Text>
						</View>
					))}
				</View>

				<Text style={styles.note} wrap={false}>
					Pages vues et entrées, pas de visiteurs uniques : le site ne pose ni
					cookie ni identifiant et ne reconnaît pas quelqu&apos;un qui revient.
					Une entrée est une page vue arrivée de l&apos;extérieur. Les robots ne
					sont pas comptés.
				</Text>

				<Text
					style={styles.pied}
					render={({ pageNumber, totalPages }) =>
						`Visites du site - page ${pageNumber} sur ${totalPages}`
					}
					fixed
				/>
			</Page>
		</Document>
	)
}
