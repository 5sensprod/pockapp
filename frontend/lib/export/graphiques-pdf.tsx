// frontend/lib/export/graphiques-pdf.tsx
//
// Les graphiques des écrans, redessinés en VECTORIEL pour `@react-pdf/renderer`
// — recharts ne rend que dans une page web, et une capture d'écran serait floue
// à l'impression. Mise en forme seule : les valeurs arrivent calculées.
//
// Un PDF n'a pas d'infobulle : chaque valeur utile est écrite à côté du dessin,
// ou dans le tableau qui l'accompagne.

import {
	Circle,
	G,
	Line,
	Path,
	Polyline,
	Svg,
	Text,
	View,
} from '@react-pdf/renderer'

const ENCRE = '#333333'
const ENCRE_DISCRETE = '#777777'
const GRIS_RESTE = '#D1D5DB'

// ── Camembert ───────────────────────────────────────────────────────────────

export interface Part {
	nom: string
	couleur: string
	/** De 0 à 100, tel qu'affiché. */
	pourcentage: number
}

const point = (r: number, tour: number): [number, number] => {
	const angle = tour * 2 * Math.PI - Math.PI / 2
	return [r * Math.cos(angle), r * Math.sin(angle)]
}

export function secteur(r: number, de: number, a: number): string {
	// Un tour complet a les mêmes extrémités : un seul arc ne dessinerait rien.
	if (a - de >= 0.9999)
		return `M 0 ${-r} A ${r} ${r} 0 1 1 0 ${r} A ${r} ${r} 0 1 1 0 ${-r} Z`
	const [x1, y1] = point(r, de)
	const [x2, y2] = point(r, a)
	const n = (v: number) => v.toFixed(3)
	return `M 0 0 L ${n(x1)} ${n(y1)} A ${r} ${r} 0 ${a - de > 0.5 ? 1 : 0} 1 ${n(x2)} ${n(y2)} Z`
}

/**
 * Les parts gardent leur VRAI pourcentage du total : ce que les parts montrées
 * ne couvrent pas reste en gris, au lieu d'être réparti entre elles.
 */
export function Camembert({
	titre,
	parts,
	taille = 165,
}: {
	titre: string
	parts: Part[]
	taille?: number
}) {
	const rayon = taille / 2 - 20
	const somme = parts.reduce((s, p) => s + p.pourcentage, 0)
	const tour = Math.max(100, somme)
	let courant = 0
	const secteurs = parts
		.filter((p) => p.pourcentage > 0)
		.map((p) => {
			const de = courant
			courant += p.pourcentage / tour
			return { ...p, de, a: courant }
		})
	return (
		<View style={{ width: taille, alignItems: 'center' }}>
			<Text style={{ fontSize: 9, fontFamily: 'Helvetica-Bold' }}>{titre}</Text>
			<Svg
				width={taille}
				height={taille}
				viewBox={`${-taille / 2} ${-taille / 2} ${taille} ${taille}`}
			>
				{/* Le reste, d'abord : les parts se posent dessus. */}
				<Circle cx={0} cy={0} r={rayon} fill={GRIS_RESTE} />
				{secteurs.map((s) => (
					<Path
						key={s.nom}
						d={secteur(rayon, s.de, s.a)}
						fill={s.couleur}
						stroke='#ffffff'
						strokeWidth={1}
					/>
				))}
				{/* Sous 5 %, les étiquettes se chevaucheraient : le tableau les porte. */}
				{secteurs
					.filter((s) => s.pourcentage >= 5)
					.map((s) => {
						const [x, y] = point(rayon + 10, (s.de + s.a) / 2)
						return (
							<Text
								key={s.nom}
								x={x}
								y={y + 2.5}
								textAnchor='middle'
								style={{ fontSize: 7, fill: ENCRE }}
							>
								{`${Math.round(s.pourcentage)}%`}
							</Text>
						)
					})}
			</Svg>
		</View>
	)
}

export function Pastille({ couleur }: { couleur: string }) {
	return (
		<View
			style={{
				width: 7,
				height: 7,
				borderRadius: 2,
				backgroundColor: couleur,
				marginRight: 5,
			}}
		/>
	)
}

/** La couleur des catégories hors des parts montrées. */
export const COULEUR_RESTE = GRIS_RESTE

// ── Courbes ─────────────────────────────────────────────────────────────────

export interface Serie {
	nom: string
	couleur: string
	valeurs: number[]
}

/** Un pas « rond » (1, 2, 5 × 10ⁿ), entier, pour quatre ou cinq graduations. */
export function pasRond(maximum: number): number {
	const brut = Math.max(1, maximum) / 4
	const puissance = 10 ** Math.floor(Math.log10(brut))
	const multiple = [1, 2, 5, 10].find((m) => m * puissance >= brut) ?? 10
	return Math.max(1, multiple * puissance)
}

export function Courbes({
	etiquettes,
	series,
	largeur,
	hauteur,
	formater,
}: {
	etiquettes: string[]
	series: Serie[]
	largeur: number
	hauteur: number
	formater: (n: number) => string
}) {
	const gauche = 34
	const bas = 16
	const haut = 6
	const droite = 14
	const l = largeur - gauche - droite
	const h = hauteur - haut - bas
	const maximum = series.reduce(
		(m, s) => s.valeurs.reduce((n, v) => Math.max(n, v), m),
		0,
	)
	const pas = pasRond(maximum)
	const sommet = Math.max(pas, Math.ceil(maximum / pas) * pas)
	const n = etiquettes.length
	const x = (i: number) => gauche + (n > 1 ? (i / (n - 1)) * l : l / 2)
	const y = (v: number) => haut + h - (v / sommet) * h
	const graduations = Array.from(
		{ length: Math.round(sommet / pas) + 1 },
		(_, i) => i * pas,
	)
	// Une douzaine d'étiquettes au plus, la première comprise.
	const saut = Math.max(1, Math.ceil(n / 12))

	return (
		<View>
			<View style={{ flexDirection: 'row', gap: 14, marginBottom: 4 }}>
				{series.map((s) => (
					<View
						key={s.nom}
						style={{ flexDirection: 'row', alignItems: 'center' }}
					>
						<Pastille couleur={s.couleur} />
						<Text style={{ fontSize: 8 }}>{s.nom}</Text>
					</View>
				))}
			</View>
			<Svg width={largeur} height={hauteur}>
				{graduations.map((g) => (
					<G key={g}>
						<Line
							x1={gauche}
							x2={largeur - droite}
							y1={y(g)}
							y2={y(g)}
							stroke={g === 0 ? '#999999' : '#E5E7EB'}
							strokeWidth={0.5}
						/>
						<Text
							x={gauche - 5}
							y={y(g) + 2.5}
							textAnchor='end'
							style={{ fontSize: 7, fill: ENCRE_DISCRETE }}
						>
							{formater(g)}
						</Text>
					</G>
				))}
				{etiquettes.map((e, i) =>
					i % saut === 0 ? (
						<Text
							// biome-ignore lint/suspicious/noArrayIndexKey: ordre figé
							key={i}
							x={x(i)}
							y={hauteur - 4}
							textAnchor='middle'
							style={{ fontSize: 7, fill: ENCRE_DISCRETE }}
						>
							{e}
						</Text>
					) : null,
				)}
				{series.map((s) =>
					n > 1 ? (
						<Polyline
							key={s.nom}
							points={s.valeurs
								.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`)
								.join(' ')}
							fill='none'
							stroke={s.couleur}
							strokeWidth={1.5}
							strokeLinejoin='round'
						/>
					) : (
						<Circle
							key={s.nom}
							cx={x(0)}
							cy={y(s.valeurs[0] ?? 0)}
							r={3}
							fill={s.couleur}
						/>
					),
				)}
			</Svg>
		</View>
	)
}

// ── Barres horizontales ─────────────────────────────────────────────────────

/** Une grandeur par ligne, une seule couleur, la valeur écrite au bout. */
export function Barres({
	lignes,
	couleur,
}: {
	lignes: { nom: string; valeur: number; texte: string }[]
	couleur: string
}) {
	const maximum = lignes.reduce((m, l) => Math.max(m, l.valeur), 0)
	return (
		<View style={{ gap: 5 }}>
			{lignes.map((ligne) => (
				<View key={ligne.nom}>
					<View
						style={{
							flexDirection: 'row',
							justifyContent: 'space-between',
							marginBottom: 2,
						}}
					>
						<Text style={{ fontSize: 8, maxWidth: '65%' }}>{ligne.nom}</Text>
						<Text style={{ fontSize: 8 }}>{ligne.texte}</Text>
					</View>
					<View
						style={{ height: 5, borderRadius: 2, backgroundColor: '#EEF0F3' }}
					>
						<View
							style={{
								height: 5,
								borderRadius: 2,
								backgroundColor: couleur,
								width: `${maximum > 0 ? (ligne.valeur / maximum) * 100 : 0}%`,
							}}
						/>
					</View>
				</View>
			))}
		</View>
	)
}
