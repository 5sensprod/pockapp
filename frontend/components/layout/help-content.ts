// frontend/components/layout/help-content.ts
//
// CONTENU DU PANNEAU « AIDE » (en-tête, à droite). Des données, pas du JSX :
// pour étoffer l'aide, ajouter une entrée ici. Rien n'y est décrit qui n'existe
// dans le code — chaque section dit quoi, et où cliquer.
//
// Règle : toute logique modifiée ajoute ou met à jour une rubrique ici. Toute
// nouveauté ajoute une rubrique avec `date` (AAAA-MM-JJ, le jour de la
// modification) et un `theme` de `THEMES_AIDE` ; le panneau trie lui-même.
// Chaque phrase doit correspondre au code (le vérifier avant d'écrire) ; une
// capture n'est déclarée que si le fichier existe dans `frontend/assets/aide/`.
//
// Pour l'instant, seulement les nouveautés récentes de l'interface.

export type ThemeAide =
	| 'apparence'
	| 'stock'
	| 'documents'
	| 'caisse'
	| 'rapports'

export interface RubriqueAide {
	id: string
	titre: string
	/** Date de la nouveauté, AAAA-MM-JJ. */
	date: string
	/** Identifiant d'un thème de `THEMES_AIDE` : une rubrique, un seul thème. */
	theme: ThemeAide
	/** Une phrase : ce que c'est. */
	resume: string
	/** Nom d'un fichier de `frontend/assets/aide/` (ex. `raccourcis.jpg`).
	 *  Absent ou introuvable : la rubrique s'affiche sans capture. */
	capture?: string
	/** Où cliquer, étape par étape. */
	ouCliquer: string[]
	/** Précisions courtes (règles, limites). */
	details?: string[]
}

export interface ThemeAideDef {
	id: ThemeAide
	titre: string
}

/** Thèmes fixes, dans l'ordre d'affichage. */
export const THEMES_AIDE: ThemeAideDef[] = [
	{ id: 'apparence', titre: 'Apparence et navigation' },
	{ id: 'stock', titre: 'Stock et catalogue' },
	{ id: 'documents', titre: 'Documents' },
	{ id: 'caisse', titre: 'Caisse et clôture' },
	{ id: 'rapports', titre: 'Rapports' },
]

/** Plus récente d'abord (égalité : ordre de déclaration). */
export function triParDate(rubriques: RubriqueAide[]): RubriqueAide[] {
	return rubriques
		.map((r, i) => ({ r, i }))
		.sort((a, b) => b.r.date.localeCompare(a.r.date) || a.i - b.i)
		.map((x) => x.r)
}

const NB_NOUVEAUTES = 6

/** Bloc « Nouveautés » : les 6 rubriques les plus récentes. */
export function nouveautesRecentes(
	rubriques: RubriqueAide[],
	aujourdhui: string,
): RubriqueAide[] {
	// Les 6 plus récentes, toujours : « voir vite ce qui est neuf » ne tient pas
	// si le bloc grossit avec le temps. `aujourdhui` est gardé pour l'appelant.
	void aujourdhui
	return triParDate(rubriques).slice(0, NB_NOUVEAUTES)
}

export const RUBRIQUES_AIDE: RubriqueAide[] = [
	{
		id: 'themes',
		date: '2026-11-24',
		theme: 'apparence',
		capture: 'themes.jpg',
		titre: 'Thèmes d’affichage',
		resume:
			'L’écran était jugé trop clair : un menu de thèmes permet de choisir Clair, Sombre ou l’un des trois thèmes contrastés.',
		ouCliquer: [
			'En haut à droite de l’en-tête, cliquer sur l’icône de contraste.',
			'Choisir le thème dans le menu.',
		],
		details: [
			'Le menu de gauche, les tableaux et les pastilles (tags, statuts) suivent le thème choisi : fond légèrement teinté, survol et élément actif de la couleur du thème.',
			'Les contrastes de texte sont calculés pour rester lisibles dans les cinq thèmes.',
			'Les PDF et les tickets imprimés ne changent pas.',
		],
	},
	{
		id: 'raccourcis',
		date: '2026-11-24',
		theme: 'apparence',
		capture: 'raccourcis.jpg',
		titre: 'Raccourcis « Caisse » et « Créer »',
		resume:
			'Au milieu de la barre du haut, deux boutons ouvrent directement la caisse ou une création, depuis n’importe quel écran.',
		ouCliquer: [
			'« Caisse » : ouvre le terminal de vente.',
			'« + Créer » : menu avec Bon de commande, Facture, Devis, Client et Produit.',
			'Chaque entrée affiche le module concerné ; l’icône prend la couleur de ce module (bleu PocketConnect, orange PocketStock).',
		],
		details: [
			'Le bouton « Caisse » suit la couleur du thème choisi.',
			'Sur petit écran, seules les icônes s’affichent ; sur mobile, ils sont remplacés par la barre du bas.',
		],
	},
	{
		id: 'stock-alert',
		date: '2026-11-24',
		theme: 'stock',
		capture: 'stock-alert.jpg',
		titre: 'Bouton « Stock alert »',
		resume:
			'Un triangle d’alerte dans l’en-tête signale les produits arrivés au seuil de stock minimum.',
		ouCliquer: [
			'En haut à droite, cliquer sur le triangle d’alerte : le badge indique le nombre de produits concernés.',
			'La liste montre les plus bas (stock / stock minimum) ; cliquer une ligne ouvre la fiche du produit.',
			'« Ouvrir le catalogue » en bas du menu renvoie à la liste complète.',
		],
	},
	{
		id: 'stock-minimum',
		date: '2026-11-24',
		theme: 'stock',
		capture: 'stock-minimum.jpg',
		titre: 'Stock minimum',
		resume:
			'Chaque produit peut avoir un seuil ; c’est lui qui alimente le bouton « Stock alert ».',
		ouCliquer: [
			'Fiche produit : carte « Stock », champ « Stock minimum ».',
			'Création rapide d’un produit : champ « Stock minimum ».',
		],
		details: [
			'0 veut dire « pas d’alerte ».',
			'Les services sont exclus : ils n’ont pas de stock.',
		],
	},
	{
		id: 'filtre-alerte',
		date: '2026-11-24',
		theme: 'stock',
		capture: 'filtre-alerte.jpg',
		titre: 'Filtre « Alerte stock » du catalogue',
		resume:
			'Le catalogue peut n’afficher que les produits au seuil, et la pastille de stock signale l’alerte.',
		ouCliquer: ['Stock > Produits, panneau des filtres : « Alerte stock ».'],
		details: [
			'Le badge de stock est entouré d’orange en alerte, rouge quand le stock est à 0.',
		],
	},
	{
		id: 'creer-produit-document',
		date: '2026-11-24',
		theme: 'documents',
		capture: 'creer-produit-document.jpg',
		titre: 'Créer un produit depuis un document',
		resume:
			'Dans un bon de commande, une facture ou un devis, on peut créer un produit sans quitter le document.',
		ouCliquer: [
			'Dans le sélecteur de produit du document, ouvrir la modale « Créer un produit ».',
			'Valider avec « Créer et ajouter » : le produit est créé puis ajouté à la ligne.',
		],
		details: [
			'Le produit est créé en brouillon (il n’est pas en ligne sur le site).',
			'La modale propose aussi le champ « Stock minimum ».',
		],
	},
	{
		id: 'assistant-catalogue',
		date: '2026-11-24',
		theme: 'stock',
		capture: 'assistant-catalogue.jpg',
		titre: 'Assistant du catalogue',
		resume:
			'Un champ « Demander » au-dessus de la liste des produits : on écrit une demande, l’assistant règle les filtres de l’écran ou compte.',
		ouCliquer: [
			'Stock > Produits : champ avec l’icône étincelle, au-dessus de la liste.',
			'Exemples : « les guitares classiques Prodipe entre 0 et 500 € », « combien de Yamaha ? ».',
			'« Annuler » rend les filtres d’avant la demande.',
		],
		details: [
			'Il ne fait que régler les filtres existants (recherche, publication, marque, catégorie, état, tarif, manques, prix, tri) : il ne modifie rien.',
			'Le nombre affiché est compté par la liste elle-même, jamais dit par l’IA.',
			'Si plusieurs marques ou catégories correspondent, il pose une question avec des boutons à cliquer, sans choisir à votre place.',
			'Seule la demande (500 caractères) et les réglages précédents partent vers l’IA : ni produits, ni prix, ni stock.',
			'La conversation n’est pas conservée : quitter l’écran l’efface.',
		],
	},
	{
		id: 'fiche-compacte',
		date: '2026-11-24',
		theme: 'stock',
		capture: 'fiche-compacte.jpg',
		titre: 'Fiche produit plus compacte',
		resume:
			'La fiche produit a été resserrée pour montrer davantage d’informations sans défiler.',
		ouCliquer: ['Stock > Produits, ouvrir un produit.'],
	},
	{
		id: 'mon-ca',
		date: '2026-11-25',
		theme: 'caisse',
		titre: '« Mon CA » dans l’en-tête de la caisse',
		resume:
			'À côté du montant « Caisse », « Mon CA » affiche le chiffre d’affaires net de la session pour la personne connectée.',
		ouCliquer: [
			'Caisse : dans l’en-tête, lire « Mon CA » à côté de « Caisse ».',
		],
		details: [
			'C’est le CA net : les ventes du jour moins les avoirs, attribués à l’utilisateur connecté.',
			'Le calcul est fait par le serveur (rapport X), pas par l’écran.',
			'Il n’apparaît que si une session est ouverte.',
			'Si le serveur ne fournit pas le détail par utilisateur, c’est le CA net de toute la session qui s’affiche.',
		],
	},
	{
		id: 'par-vendeur',
		date: '2026-11-25',
		theme: 'rapports',
		titre: 'Détail « Par vendeur »',
		resume:
			'Le rapport X et le Journal des ventes montrent ce que chaque vendeur a encaissé.',
		ouCliquer: [
			'Caisse > Rapport X : section « Par vendeur ».',
			'Journal des ventes : carte « Sur la période », bloc « Par vendeur » ; chaque document porte aussi le nom de son vendeur.',
		],
		details: [
			'Un document est attribué à celui qui l’a encaissé ; à défaut, à celui qui l’a émis.',
			'Un avoir est retranché de celui qui rembourse, pas du vendeur du ticket d’origine.',
			'Les anciens documents sans auteur sont rangés dans « Non attribué » : la somme des vendeurs égale toujours le total.',
		],
	},
	{
		id: 'cloture-journee',
		date: '2026-11-25',
		theme: 'caisse',
		titre: 'Clôture de la journée réservée aux administrateurs et managers',
		resume:
			'Le bouton « Clôturer la journée » n’est actif que pour les rôles administrateur et manager.',
		ouCliquer: [
			'Caisse : bouton « Clôturer la journée » (grisé pour les autres rôles).',
		],
		details: [
			'La clôture ferme la session et émet le rapport Z pour toute la caisse, en un seul geste.',
			'Le serveur refuse aussi la clôture et l’émission du Z à tout autre rôle.',
			'Une journée clôturée ne se rouvre pas.',
			'Un autre poste voit la fermeture de la session dans les 30 secondes.',
			'Le comptage du tiroir est proposé à ce moment, mais reste facultatif.',
		],
	},
	{
		id: 'session-unique',
		date: '2026-11-25',
		theme: 'caisse',
		titre: 'Une seule session ouverte par caisse',
		resume:
			'Tous les postes (application et navigateur) partagent la même session de caisse : elle ne peut plus être ouverte en double.',
		ouCliquer: [
			'Caisse : « Commencer la journée », ou simplement le premier encaissement du jour.',
		],
		details: [
			'Si deux postes encaissent au même instant en début de journée, une seule session est créée.',
			'La base l’interdit aussi par un index unique : deux sessions ouvertes sur la même caisse sont impossibles.',
			'Sans cela, la clôture refusait d’avancer tant qu’une autre session restait ouverte.',
		],
	},
	{
		id: 'caisses-admin',
		date: '2026-11-25',
		theme: 'caisse',
		titre: 'Les caisses : administrateur seul, une seule active',
		resume:
			'Créer, modifier ou supprimer une caisse est réservé à l’administrateur, et le magasin n’a qu’une caisse active.',
		ouCliquer: [
			'Seul l’administrateur peut créer une caisse quand aucune n’est configurée.',
		],
		details: [
			'Une seconde caisse active est refusée.',
			'La seule caisse active ne peut pas être désactivée : plus aucun encaissement ne serait possible.',
			'Une caisse qui porte des sessions n’est jamais supprimée : les tickets et les rapports Z la désignent.',
		],
	},
	{
		id: 'adresse-reseau',
		date: '2026-11-25',
		theme: 'apparence',
		titre: 'Adresse d’accès réseau (QR code)',
		resume:
			'Dans la barre du haut, le QR code et l’adresse IP permettent d’ouvrir l’application depuis un autre poste du réseau local.',
		ouCliquer: [
			'Barre du haut : cliquer sur le petit QR code pour l’agrandir et lire l’adresse.',
		],
		details: [
			'Seules les adresses de réseau local privées (10.x, 172.16 à 172.31, 192.168.x) sont annoncées.',
			'Les adaptateurs virtuels d’antivirus, de VPN et de machines virtuelles sont écartés.',
		],
	},
	{
		id: 'creation-compacte',
		date: '2026-11-25',
		theme: 'documents',
		titre: 'Pages de création compactes',
		resume:
			'Les pages de création (produit, client, facture, devis, bon de commande) ont été resserrées pour montrer davantage sans défiler.',
		ouCliquer: ['Créer > Produit, Client, Facture, Devis ou Bon de commande.'],
	},
	{
		id: 'recap-client',
		date: '2026-11-25',
		theme: 'documents',
		titre: 'Client dans le récapitulatif et « Nouveau client »',
		resume:
			'Dans une facture ou un devis, les infos et le client figurent dans le récapitulatif ; un bouton « Nouveau client » est à côté du sélecteur.',
		ouCliquer: [
			'Facture ou devis : lire le client dans le récapitulatif.',
			'Facture, devis ou bon de commande : « Nouveau client » à côté du sélecteur de client.',
		],
		details: [
			'Dans la facture, la liste des produits occupe toute la largeur.',
		],
	},
	{
		id: 'cartes-cadeaux-vendre',
		date: '2026-12-08',
		theme: 'caisse',
		capture: 'cartes-cadeaux-vendre.jpg',
		titre: 'Vendre une carte cadeau',
		resume:
			'Une carte cadeau a un code unique et un solde qui diminue à chaque achat. Elle se vend au terminal ou depuis la page Cartes cadeaux.',
		ouCliquer: [
			'Terminal de vente : bouton « Carte cadeau » en haut à droite. Ou PocketConnect > Cartes cadeaux > « Vendre une carte ».',
			'Choisir le montant (20, 30, 50, 100 € ou un autre montant entre 5 et 500 €).',
			'Choisir le moyen de paiement.',
			'Client (facultatif) : chercher un client existant ou le créer avec le bouton à côté ; sinon, saisir juste un e-mail. Un client sans e-mail : saisir son adresse, elle est enregistrée sur sa fiche.',
			'Carte déjà imprimée : activer l’option et scanner ou saisir son numéro. Non sécable : activer l’option pour une carte utilisable en une seule fois.',
			'« Encaisser ».',
			'Le code de la carte s’affiche : « Imprimer la carte » sort l’étiquette du code, à coller sur la carte physique.',
		],
		details: [
			'La vente d’une carte n’est pas une vente d’articles : elle n’a pas de TVA. La TVA est due quand la carte sert à payer des articles.',
			'Une carte ne se paie pas avec une autre carte cadeau.',
			'La carte est valable un an, jusqu’à la veille de sa date anniversaire.',
			'Le tiroir s’ouvre comme pour un ticket, si l’ouverture automatique est activée sur le poste.',
		],
	},
	{
		id: 'cartes-cadeaux-payer',
		date: '2026-12-08',
		theme: 'caisse',
		capture: 'cartes-cadeaux-payer.jpg',
		titre: 'Payer avec une carte cadeau',
		resume:
			'Au paiement, le moyen « Carte cadeau » demande le code de la carte, affiche son solde et ne débite que ce qu’elle contient.',
		ouCliquer: [
			'Paiement : cliquer sur « Carte cadeau », scanner l’étiquette ou taper le code, puis « Vérifier ».',
			'Le solde et la date de fin s’affichent ; le montant est proposé (le solde, ou le reste à payer s’il est plus petit).',
			'S’il manque de l’argent sur la carte, ajouter la ligne puis régler le reste avec un autre moyen.',
		],
		details: [
			'Une fois : Caisse > Configuration caisse > Moyens de paiement > « Gérer tout » > « Modifier » sur la carte cadeau > Catégorie comptable « Carte cadeau ». Sans cela, aucun code n’est demandé.',
			'Une carte expirée, annulée ou épuisée est refusée ; le ticket n’est alors pas enregistré.',
			'Une carte ne rend pas de monnaie.',
			'Carte non sécable : elle ne sert qu’une fois. Si l’achat est inférieur à son solde, le reste est perdu ; la caisse l’annonce avant de confirmer.',
			'Une carte déjà imprimée se scanne ou se saisit avec son propre numéro.',
			'Le code s’écrit avec ou sans tirets, en majuscules ou en minuscules.',
		],
	},
	{
		id: 'cartes-cadeaux-suivre',
		date: '2026-12-08',
		theme: 'caisse',
		capture: 'cartes-cadeaux-suivre.jpg',
		titre: 'Suivre les cartes cadeaux',
		resume:
			'La page Cartes cadeaux liste les cartes, leur solde et leur échéance, avec ce que le magasin doit encore aux porteurs.',
		ouCliquer: [
			'PocketConnect > Cartes cadeaux.',
			'En haut : l’encours (total des soldes des cartes actives), le nombre de cartes actives et celles qui expirent dans 30 jours.',
			'Filtrer par statut, ou chercher par code, client, e-mail ou note.',
			'Cliquer une carte : sa fiche montre qui l’a vendue, son historique (achats, remboursements) et permet de réimprimer l’étiquette.',
		],
		details: [
			'Une carte associée à un client se retrouve aussi dans l’onglet « Cartes cadeaux » de sa fiche client ; depuis la carte, « Voir la fiche client » y mène.',
			'Administrateur, sur la fiche : ajuster le solde, prolonger ou annuler la carte, avec un motif obligatoire.',
			'Le lendemain de sa date de fin, une carte passe en « Expirée » et son solde restant est retiré.',
		],
	},
	{
		id: 'cartes-cadeaux-emails',
		date: '2026-12-08',
		theme: 'caisse',
		capture: 'cartes-cadeaux-emails.jpg',
		titre: 'E-mails et remboursement sur la carte',
		resume:
			'Le client reçoit un e-mail à l’achat de la carte, le décompte après chaque achat, et un rappel un mois avant la fin.',
		ouCliquer: [
			'Fiche de la carte : saisir ou corriger l’e-mail du client, « Enregistrer », puis « Envoyer le relevé » si besoin.',
			'Rembourser un ticket payé par carte : dans l’avoir, méthode « Recréditer la carte cadeau ».',
		],
		details: [
			'Le code complet ne figure que dans l’e-mail d’achat ; les e-mails suivants le masquent.',
			'Les e-mails partent par le serveur d’envoi réglé pour les factures (SMTP). Sans lui, rien ne part et la fiche l’indique.',
			'Un avoir ne rend à la carte que ce qu’elle a payé sur ce ticket.',
		],
	},
	{
		id: 'exporter-listes',
		date: '2026-12-28',
		theme: 'documents',
		titre: 'Exporter une liste en PDF ou en CSV',
		resume:
			'Un bouton « Exporter » enregistre la liste affichée : en PDF pour l’imprimer, en CSV pour l’ouvrir dans un tableur.',
		ouCliquer: [
			'Ouvrir la liste : produits, fournisseurs, clients, factures, devis, bons de commande, tickets, journal des ventes ou journal des espèces.',
			'Régler les filtres, la recherche et la période : l’export les suit.',
			'Cliquer « Exporter », puis « PDF, à imprimer » ou « CSV, pour un tableur ».',
		],
		details: [
			'Toutes les lignes des filtres sont exportées, pas seulement la page affichée.',
			'Le PDF montre les colonnes principales ; le CSV les contient toutes.',
			'Les factures n’ont pas de total en bas : acomptes, soldes et avoirs compteraient deux fois le même argent. Le chiffre d’affaires se lit dans le journal des ventes.',
			'En ouvrant un CSV d’un double-clic, Excel peut retirer les zéros au début des codes-barres et des téléphones.',
			'Les coordonnées bancaires des fournisseurs ne sont jamais exportées.',
		],
	},
	{
		id: 'exporter-rapport-stock',
		date: '2026-12-28',
		theme: 'rapports',
		titre: 'Rapport de stock : PDF avec graphiques, ou CSV',
		resume:
			'Le PDF du rapport de stock contient maintenant les camemberts par catégorie : valeur, nombre de produits et marge.',
		ouCliquer: [
			'PocketStats > Rapports de stock.',
			'Cliquer « Exporter », choisir PDF ou CSV, puis les options du rapport.',
			'Pour un PDF sans camemberts, décocher « Inclure les graphiques ».',
		],
		details: [
			'La TVA du rapport est une estimation, celle du stock s’il était vendu : ce n’est pas une TVA à déclarer.',
		],
	},
	{
		id: 'visites-site',
		date: '2026-12-16',
		theme: 'rapports',
		titre: 'Visites du site',
		resume:
			'Une page montre la fréquentation du site : pages vues et entrées par jour, provenances, appareils et pages les plus vues.',
		ouCliquer: [
			'PocketStats > Web > Visites du site.',
			'Choisir la période : 7, 30 ou 90 jours, ou des dates libres.',
			'« Exporter » : le PDF reprend la courbe et les barres, le CSV les chiffres.',
		],
		details: [
			'Une entrée est une page vue arrivée de l’extérieur du site.',
			'Le site ne pose pas de cookie : le nombre de visiteurs uniques n’est pas connu.',
		],
	},
]
