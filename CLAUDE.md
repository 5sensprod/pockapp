# PocketApp — carte du dépôt

Logiciel de caisse Wails (Go + React) embarquant PocketBase. Remplaçant à terme
d'AppPos. Pilote aussi le site vitrine axemusique.shop.

`README.md` à la racine est le README du template d'origine, pas celui du
projet. Ne pas s'y fier.

## Les trois dépôts

| Dépôt | Rôle | Statut |
|---|---|---|
| **PocketApp** (`I:\pockapp`, ce dépôt) | Caisse + pilotage du site | actif |
| **AppPos** (non versionné ici) | React / Express / NeDB `:3000` — **autorité** sur produits, catégories, marques, fournisseurs | on n'y touche pas |
| **Site** (`I:\divi-child\frontend-wp`) | Build React servi en `frontend/` à la racine web — vitrine, **pas de vente en ligne**. **WordPress est coupé depuis le 2026-09-16** : `axe.5sensprod.com` répond 403, le site ne vit plus que de `menu.json` et de `catalog.php`. Lit le menu publié, et depuis le 2026-08-11 ses premiers produits dans notre base SQL via `server/api/catalog.php` — drapeau `VITE_USE_AXE_CATALOG`, **à `true` et en production**. Depuis le 2026-08-20 l'accueil aussi : bandeau de chiffres, carrousel de marques et aperçu du catalogue passent par `catalog.php` (`stats`, `brands`, `latest`). **Audité le même jour : plus aucun appel WooCommerce ne part du site.** Et le 2026-09-16, mesuré sur le bundle **en production** (`/assets/index-BN-0HNVh.js`) : zéro `wp-json`, zéro `wp-content`, zéro clé WooCommerce — `services/woocommerce.js` n'existe plus et l'appel `site-data` a disparu | menu, catalogue, images |

Ce dépôt est le seul documenté. AppPos et le site sont décrits ici, jamais
depuis leur propre dépôt.

## Structure

```
main.go, proxy.go, app.go      Wails + PocketBase embarqué (:8090)
remote_notifications.go        canal vers le mini-SaaS distant (X-API-Key)
backend/migrations/            schéma PocketBase, importé par main.go:15
pb_hooks/                      hooks PocketBase
migrations/                    non importé — vestige, ne pas y ajouter
frontend/routes/               routes TanStack Router (générées)
frontend/modules/<nom>/        un module = un domaine métier
frontend/modules/<nom>/<Nom>-docs/   doc du module, versionnée avec lui
frontend/lib/queries/          accès données (TanStack Query)
frontend/lib/apppos/           client HTTP vers AppPos (REST seul depuis le 19/08)
server/                        code PHP du serveur mutualisé d'axemusique.shop —
                               versionné ici, déposé par FTP, ne s'exécute pas
                               dans PocketApp. Voir server/README.md
docs/DECISIONS.md              pourquoi les choses sont comme elles sont
```

Le module `stick` (**PocketStick**, `/stick`) porte depuis le 14 septembre 2026
l'**éditeur d'affiches et d'étiquettes** repris d'AppPos (« Outils → Affiche ») :
canvas Konva, planches A4, export PDF, templates. Il est en `.jsx`/`.js`, non
typé (`allowJs` sans `checkJs`) et non formaté par Biome — état, attaches et
dette assumée dans
[`frontend/modules/stick/PocketStick-docs/01-portage-affiche.md`](frontend/modules/stick/PocketStick-docs/01-portage-affiche.md).
Ses templates et sa bibliothèque d'images sont **locaux au poste** (IndexedDB) :
aucune collection PocketBase ne les porte encore.
**Les données produit ont UN chemin** (29 septembre 2026,
[`04-donnees-produit.md`](frontend/modules/stick/PocketStick-docs/04-donnees-produit.md)) :
les champs liables (`el.dataBinding`) sont dans le registre
`labels/utils/champsProduit.js` — clés canoniques, alias **lus sans jamais
être réécrits** dans les templates IndexedDB ou `.json` —, se changent par le
bloc `LiaisonProduit.jsx` du panneau de réglages, et les éléments liés (texte, photo,
galerie `product_gallery_N`, logo de la marque `brand_image`, image de la
catégorie `category_image`, QR, code-barres, fiche) ne s'ajoutent QUE depuis
l'onglet orange « Infos produit » (« Données produit » jusqu'au 3 octobre 2026 ;
son `id` reste `donnees`), par les créations uniques de
`utils/ajoutsProduit.js`. Texte, Images et Formes (ex-« Médias », ex-« Assets »)
n'ajoutent que du statique — y compris le sous-onglet PocketStock d'Images
(logos des marques, images des catégories, logo de l'entreprise,
`lib/images-catalogue.ts`).
`getProductField` (`utils/dataBinding.js`) est la seule résolution, à l'écran
comme dans l'export planche. **Un élément peut nommer SON produit, `el.produitId`**
(6 octobre 2026, même document) : absent — tous les templates d'avant —, il
suit le produit de la page ; présent, il suit ce produit ÉPINGLÉ, qui n'entre
PAS au tirage — une affiche de pack tient sur une page. `produitDe`
(`dataBinding.js`) choisit le produit et ne lit aucune valeur : ce n'est pas un
second résolveur, et **un produit épinglé introuvable ne retombe JAMAIS sur
celui de la page**. La liste des épinglés se déduit de `elements`
(`idsEpingles`) ; `idsSuivis` (store) est ce que relit la synchro. Le choix se
fait en tête d'« Infos produit » (`ChoixProduit.jsx`, `produitCible`) et dans le
bloc « Lié à ». En planche, un élément épinglé est le même dans toutes les
cases (`utils/elementsPourProduit.js`, seul remplissage de l'export planche et
de la bande). **Une image peut n'être que sur la page d'UN produit,
`el.seulementPour`** (15 décembre 2026, même document) : ce n'est pas une
épingle — elle dit sur QUELLE page, pas de quel produit —, et `surLaPage`
(`utils/surLaPage.js`) est la seule règle, canvas et export planche. Une image a un **ajustement** (`el.fit`,
`utils/ajustementImage.js`) : `contain` (Contenir, défaut des NOUVELLES images)
montre la photo entière quelles que soient ses proportions ; absent = Remplir,
l'ancien comportement — aucun template ne change d'aspect. Le dessin passe par
`sceneImage` (`imageForme.js`) pour le canvas et les deux exports ;
`utils/crop.js` reste une copie à l'identique de PocketStick, ne pas y
toucher. Les onglets fusionnés de la barre latérale partagent
`templates/OngletsPanneau.jsx`. La source de référence de PocketStick est
**`I:\PocketStick`** (Konva 10 + MobX).
L'**outil Dessin** (29 septembre 2026,
[`05-dessin.md`](frontend/modules/stick/PocketStick-docs/05-dessin.md)) crée
des éléments `dessin` qui GARDENT leurs points ; `dessinTrace`
(`utils/dessin.js`) est la seule règle de rendu, canvas et export planche. La
fusion du surligneur va sur le Path à l'écran mais sur le GROUPE dans
l'export planche — c'est lui que les effets mettent en cache.
Un tracé prend tremblé et ondulation (`contourStyle`) sur ses POINTS, avant
perfect-freehand (`pointsDeformes`), et se **ferme** en forme `shape: 'libre'`
(`utils/formeLibre.js`) : points normalisés `pointsLibres`, tracé d'origine
gardé dans `traceLibre` pour que le lissage reste réglable (`relisser`).
Le **contour à main levée des lettres** (30 septembre 2026,
[`07-contour-lettres.md`](frontend/modules/stick/PocketStick-docs/07-contour-lettres.md))
lit le FICHIER de la police (opentype.js, servi en TTF par
`/api/fonts/file`, point 9) mais garde la mise en page de Konva : la police
ne donne que la forme des lettres. `texteContourStylise.js` est la seule règle
de rendu, canvas et export planche ; sans police chargée, contour ordinaire.
**Les réglages d'un élément sont dans la barre latérale, dans l'onglet de son
type** (3 octobre 2026, [`06-reprise-ui.md`](frontend/modules/stick/PocketStick-docs/06-reprise-ui.md)) :
`PropertyPanel.jsx` et la barre d'options qui défilait n'existent plus.
Sélectionner un élément affiche `templates/ReglagesPanel.jsx` à la place des
propositions de l'onglet ; désélectionner les ramène. Quel réglage pour quel
type, et dans quel onglet : `utils/reglagesParType.js`, seule décision. La
barre du haut ne porte que l'œil, « Réglages », « Effets » et le zoom.
Les contrôles de la barre latérale sont communs (`components/ui/` : `Section`,
`Interrupteur`, `Segments`, `Curseur`, `Pave2D`, `ChampNombre`, `styles.js`) :
un seul accent, le bleu ; l'orange est réservé aux données produit. L'ombre se
règle sur un pavé qui écrit X et Y ENSEMBLE (un glisser = un pas d'annulation).
Un panneau de réglages = un NOYAU sans titre (les réglages courants) puis des
sections rares repliées (`SECTIONS_RARES`). Un réglage vaut pour toute la
sélection du même type, en un pas d'historique : `useMajSelection`, seul chemin
d'écriture du panneau ET des options rapides de la barre du haut
(`ReglagesRapides.jsx`) — où il n'y a **ni couleur, ni Dupliquer, ni Supprimer**
(décisions du propriétaire). La casse d'un texte (`el.casse`) est un style
appliqué au dessin, jamais une réécriture du texte.
Les panneaux qui PROPOSENT (modèles, page, texte, images, formes, dessin,
calques, produits, infos produit) sont sur le même système depuis le 3 octobre
2026 — `ui/CarteProposition`, `Vignette`, `LigneListe`, `TitreGroupe`,
`EtatVide`, `Note`, `Bouton`, `ChampRecherche` ; audit et lots dans
[`09-audit-barre-laterale.md`](frontend/modules/stick/PocketStick-docs/09-audit-barre-laterale.md)
et `06-reprise-ui.md`. **Un nombre se saisit par `ui/ChampValide.jsx`, et par
lui seul** : validé à Entrée, avec SES deux flèches — plus aucun
`<input type="number">`, dont les flèches sont celles du navigateur. **Le papier
se lit et se saisit en millimètres** (`utils/formatsPage.js`) ; le store garde
des points entiers.
Le **détourage IA** d'une image (5 octobre 2026,
[`10-detourage-ia.md`](frontend/modules/stick/PocketStick-docs/10-detourage-ia.md),
point 3 des entrées réseau) est le bouton « Détourer » du noyau d'une image
(`ReglagesImage.jsx`) ; toute la logique est dans `labels/lib/detourage.ts`. Il
**remplace la photo sans aperçu** (Ctrl+Z la rend), au choix **Rapide ou Précis**
(`lib/detourage.ts`, mémorisé sur le poste, un historique de durées par qualité),
ne se propose ni sur une photo
liée au produit, ni verrouillée, ni en sélection multiple, et n'affiche aucun prix.
**Une image générée est rangée avant d'être posée** : dès que la route rend le PNG,
`presetImageService.ajouterGeneree` le garde (`origine: 'generation'`) AVANT de
toucher à l'élément, puis la pose n'a lieu que si l'élément existe encore, n'est pas
verrouillé et porte la même `src` — sinon rien n'est écrasé et l'image attend dans le
sous-onglet **« Génération »** de Médias (`UploadTemplate` filtré ; « Mes images » ne
montre plus que les images importées ou sans marque). Le rangement ne dépend pas de
l'historique : Ctrl+Z rend l'originale, l'image détourée reste. `SEUIL_ENVOI_OCTETS`
(6 Mio) reste sous le plafond du mini-SaaS (8 Mio). **L'attente se lit sur une
jauge par ÉTAPES** (`ui/JaugeDetourage.jsx`, sous le bouton et dans la barre du
haut) : jamais de pourcentage, un temps restant estimé depuis les détourages
précédents du poste, et une phrase rassurante passé la durée habituelle.
**« Modifier par IA »** (image-to-image, 5 octobre 2026,
[`11-image-to-image.md`](frontend/modules/stick/PocketStick-docs/11-image-to-image.md))
est l'atome `Retoucher`, sous « Détourer » : une consigne, une QUALITÉ (Rapide,
Équilibrée, Soignée), et l'image est remplacée. **Le poste n'envoie jamais un
modèle** : la table qualité → modèle et prix ne vit que sur le mini-SaaS. Le
trajet est celui du détourage, par la MÊME fonction — `lancerTraitement`
(`labels/lib/detourage.ts`), dont `lancerDetourage` et `lancerRetouche`
(`labels/lib/retouche.ts`) ne sont que deux `TacheIA` : ne pas en écrire un
second. **Une seule requête d'IA à la fois**, les deux partageant
`useEtatDetourage` (champ `tache`). Seule `src` est écrite : cadre, recadrage et
ajustement ne bougent pas. Historique de durées par qualité, aucun prix affiché.
**« Embellir par IA » la PAGE entière** (6 octobre 2026, §10 du même document)
est dans l'onglet « Page » (`templates/EmbellirPage.jsx`, `labels/lib/embellir.ts`),
**jamais en planche**. Le rendu de la page (`utils/renduPage.js`, un clone hors
écran comme `exportPdf.js`) part par la même route, et l'image revient comme un
**NOUVEAU CALQUE sur la même page** (`addElement(element, { index })`, un pas
d'historique) : rien de la page n'est modifié. Deux modes — *Décor seul* (textes,
codes et éléments liés au produit ne partent pas et restent DESSUS : `estVivant`,
`rangDePose`) et *Page entière* (image à plat, au-dessus de tout) —, huit formats
et deux définitions (1536 / 2048 px), envoyés en **identifiants, jamais en
pixels**. Consigne et qualité sont partagées avec « Modifier par IA »
(`templates/ConsigneIA.jsx`).
**« Composer par IA » et « Générer une image »** (6 octobre 2026,
[`12-composition-et-generation.md`](frontend/modules/stick/PocketStick-docs/12-composition-et-generation.md))
sont deux `TacheIA` de plus sur `lancerTraitement`, par la même route (champ
`tache`). Composer (`labels/lib/composer.ts`, bloc `templates/ComposerIA.jsx`
du panneau de réglages dès 2 éléments sélectionnés, **jamais en planche**) :
2 à 4 images, formes ou dessins servent d'ingrédients — une photo liée est
résolue pour le produit affiché, une forme est rendue seule
(`rendreElement`) ; textes, codes, fiches et verrouillés sont refusés, **rien
n'est tronqué** — et l'image revient en nouveau calque au-dessus de tout.
Générer (`labels/lib/generer.ts`, `templates/GenererImage.jsx`, en tête du
sous-onglet « Génération ») : un texte seul, un format NOMMÉ, et l'image est
**rangée sans être posée** (`sansPose`).
**La reprise de la retouche** (5 octobre 2026,
[`14-reprise-retouche.md`](frontend/modules/stick/PocketStick-docs/14-reprise-retouche.md),
même trajet, aucun champ de plus vers le mini-SaaS) : une image par IA porte
`el.ia` (`MemoireIA`, `lib/detourage.ts`) — tâche, **consigne**, qualité — écrit
AVEC `src`, et « Génération » garde la même mémoire plus, pour une retouche,
l'image d'AVANT (`departSrc`). ⚠️ La consigne est un texte du vendeur écrit dans
le template et dans IndexedDB ; un `.json` exporté porte `contientConsignesIA`.
« Refaire » (`lib/refaire.ts`) repart du DÉPART, jamais du résultat, et ne se
propose ni pour une composition ni pour un embellissement. Une forme ou un
dessin seul se modifie (`lib/retouche-seul.ts`) : le résultat est un NOUVEAU
calque au-dessus. « Détourer ensuite » enchaîne deux requêtes, décochée au départ.
`lancerRetouche` seul n'écrit que `src` ; la mémoire passe par `memoriser`.

**Le mini-chat « Photos »** (5 octobre 2026,
[`15-photos.md`](frontend/modules/stick/PocketStick-docs/15-photos.md), point 10
des entrées réseau) est le quatrième sous-onglet de Médias
(`templates/PhotosChat.jsx`, `labels/lib/photos.ts`) : le vendeur décrit une photo,
Gemini la traduit en recherche, quatre résultats reviennent dans des cadres aux
proportions de la page. **Ce n'est PAS le trajet de `lancerTraitement`** (un texte
part, du JSON revient, rien n'est rangé ni posé sans clic) ; il en partage
`useEtatDetourage` — tâche `photos`, **une seule requête d'IA à la fois** — et
`presetImageService`. La page part en **orientation nommée**
(`orientationDeLaPage`, depuis `canvasSize`) et en millimètres, jamais en pixels.
« Ajouter » range la photo par `ajouterPhoto` (`origine: 'photo'`) dans **« Photos
gardées »**, sous le chat — ni dans « Mes images », ni dans « Génération » ;
« Télécharger » écrit un fichier. Rien n'est posé d'ici. La conversation vit dans
la mémoire de l'onglet (`useConversationPhotos`), écrite nulle part.

**La bibliothèque d'images du poste** (« Images → Mes images / Génération »,
5 octobre 2026, [`13-performance-medias.md`](frontend/modules/stick/PocketStick-docs/13-performance-medias.md))
affiche des **vignettes** (256 px, WebP) rangées dans un second magasin
IndexedDB, `vignettes` (base v2), et sa liste est **en cache dans
`presetImageService`** — seul écrivain, il le tient à jour (import, suppression,
image rangée) : ne pas relire IndexedDB depuis un composant. L'originale ne se
lit qu'au clic qui la pose ; les anciennes images sont rattrapées en
arrière-plan, sans jamais réécrire l'originale.

Le module `stats` porte depuis le 14 septembre 2026 les **rapports de stock**
repris d'AppPos (« Rapports », `/rapports`), sur `/stats/rapports` : valorisation
du stock, marge, ventilation par taux de TVA, camembert par catégorie racine et
export PDF. ⚠️ **La TVA de ce rapport n'est pas une TVA fiscale** — c'est celle
que le stock porterait s'il était vendu, elle ne s'additionne à rien du Z et ne
se rapproche d'aucune déclaration. Tout y est **calculé en Go**
(`backend/routes/stock_statistics_routes.go` et `…_detail_routes.go`,
sous-totaux compris) parce que ce PDF part chez le comptable ; le PDF lui-même
est fabriqué sur le poste par `@react-pdf/renderer`, comme le Z. Les composants
sont en `.jsx`, non typés et non formatés : dette assumée dans
[`frontend/modules/stats/reports/PocketReports-docs/01-portage-rapports.md`](frontend/modules/stats/reports/PocketReports-docs/01-portage-rapports.md).

Modules : `cash` (caisse — tickets, sessions, rapports X et Z ; sa doc est
dans `frontend/modules/cash/PocketCash-docs/`), `stock` (produits, lecture
**et** écriture),
`site` (pilotage du site — en construction), `stats` (**journal des ventes**,
depuis le 24 août 2026 — servi par `/api/reports/journal`, qui réutilise le
classificateur du Z ; il lit les documents jour par jour et NON les `z_reports`,
parce que 69 % de l'argent hors caisse tombe des journées sans clôture ; et
depuis le 16 décembre 2026 les **visites du site**, sous-menu « Web »,
`/stats/web` — point 15 des entrées réseau), plus
`auth`, `home`, `settings`, `stick`, `connect`, `updater`, `common`.

## Points d'entrée réseau

Trois, et trois seulement :

1. **PocketBase local** — `frontend/lib/use-pocketbase.ts:5` — `127.0.0.1:8090`
   sous Wails, sinon proxy Vite (`VITE_BACKEND_URL`).
2. **AppPos** — `frontend/lib/apppos/apppos-config.ts:5` — `VITE_APPPOS_URL`,
   sinon `127.0.0.1:3000`. Jeton Bearer en `sessionStorage`. **REST seul** : le
   canal WebSocket est retiré depuis le 19 août 2026, il n'avait plus aucun
   consommateur. Depuis le 10 septembre 2026, plus aucun écran ne lit AppPos :
   le seul importateur de `@/lib/apppos` est `main.tsx:6`
   (`AppPosSessionProvider`, la session ouverte au lancement).
3. **Mini-SaaS distant** — `remote_notifications.go:27`,
   `backend/routes/gemini_routes.go` et `backend/routes/detourage_routes.go` —
   `pocketapp.5sensprod.com/api/notifications.php` pour les notifications,
   `/api/usage.php` pour déclarer les jetons Gemini — et, depuis le 6 octobre
   2026, pour **lire le solde des crédits** (`?balance=1`,
   `backend/routes/credits_routes.go`, route locale `GET /api/credits/balance`,
   toute session vérifiée) : avant, c'est le RENDERER qui appelait le mini-SaaS,
   avec la clé que `GET /api/settings/pocketapp-key` rendait **déchiffrée sans
   aucune garde**. Cette route est supprimée, **aucune route ne rend plus une
   clé au renderer — ne pas en réintroduire** (gardien :
   `credits_routes_test.go`) —, et depuis le 5 octobre
   2026 `/api/detourage.php`, en-tête `X-API-Key` (clé des notifications) et
   `User-Agent` explicite. Notifications, clés API, crédits IA : télémétrie,
   jamais de catalogue — **sauf `detourage.php`, qui porte le CONTENU d'une
   image** (POST multipart, PNG/JPEG/WebP ≤ 20 Mio, le PNG détouré revient dans
   la réponse), première sortie de ce type du dépôt. **Depuis le 6 octobre 2026
   le vendeur choisit « Rapide » ou « Précis »** : le poste n'envoie qu'un champ
   `qualite` (`rapide` | `precis`), **jamais un modèle** ; la table qualité →
   modèle et prix ne vit que sur le mini-SaaS (`DETOURAGE_QUALITES`, comme
   `RETOUCHE_QUALITES`), `DETOURAGE_MODEL` n'est plus lu. Inconnue : `400
   qualite_inconnue`, jamais remplacée ; absente (poste ancien) : `rapide`.
   « Détourer ensuite » de la retouche emploie la qualité choisie dans
   « Détourer » (§14 de `10-detourage-ia.md`). La clé du fournisseur
   d'images n'est PAS sur le poste : le mini-SaaS l'appelle, décompte les
   crédits IA et renvoie l'image ; la route `POST /api/ai/remove-background`
   n'appelle donc pas `usage.php`. Refuse de partir hors HTTPS ; type vérifié
   sur les octets, réponse vérifiée PNG. Erreurs rendues avec leur `code`
   (`credit_epuise` ≠ `fournisseur_en_echec` ≠ `delai_depasse`, qui n'est pas
   une panne). La durée de l'appel revient dans `X-Detourage-Ms`. Gardien :
   `detourage_routes_test.go`.
   Le même jour, **`/api/retouche.php`** (`backend/routes/retouche_routes.go`,
   route locale `POST /api/ai/image-to-image`) : seconde sortie qui porte le
   contenu d'une image, **et la première qui porte un TEXTE saisi par le
   vendeur** (la consigne, 500 caractères au plus), avec un identifiant de
   qualité — jamais un modèle ni des dimensions. Depuis le 6 octobre, l'image
   peut être le **rendu d'une page entière** de l'affiche (prix et textes
   compris en mode « Page entière »), avec deux identifiants facultatifs,
   `format` et `definition` (code `format_inconnu`). Même relais que le détourage
   (`relaisImage`, `detourage_routes.go`) : mêmes gardes, même délai de 165 s
   (au-dessus des 150 s que le mini-SaaS laisse à Runware — les deux se
   changent ensemble ; 90 s et 75 s jusqu'au 6 octobre 2026),
   même en-tête `X-Detourage-Ms`. La consigne n'est journalisée nulle part, ni
   ici ni sur le mini-SaaS. Codes en plus : `prompt_absent`,
   `prompt_trop_long`, `qualite_inconnue`, et `contenu_refuse` (modération du
   fournisseur : ne pas réessayer à l'identique). Gardien :
   `retouche_routes_test.go`.
   Depuis le 6 octobre 2026, la même route et la même porte prennent un champ
   `tache` : avec `generation`, **un TEXTE SEUL part, sans aucune image** —
   première sortie de ce type — ; avec `composition`, **1 à 4 images partent
   ensemble** (`images[]`, poids total borné comme une seule, code
   `trop_d_images` au-delà, jamais de troncature). Absent : la retouche,
   inchangée. `relaisImage` envoie zéro, une ou plusieurs images
   (`relayerImages`). Gardien : `generation_routes_test.go`.

Toute nouvelle sortie réseau s'ajoute à cette liste, dans ce fichier.

14. **E-mails par le SMTP de PocketBase** — `pb.NewMailClient()`, serveur et
    expéditeur réglés dans « SMTP » (`backend/routes/smtp_settings_routes.go`).
    Existait sans être inscrit ici : factures, avoirs, devis, bons de commande
    et dépôts (`*_email_routes.go`), tous sur un geste du vendeur. ⚠️ **Depuis
    le 8 décembre 2026, des envois AUTOMATIQUES** : les cartes cadeaux
    (`backend/giftcards/emails.go`, `tache.go`) écrivent à l'acheteur à la
    vente, après chaque achat payé par la carte et un mois avant la fin. Ce
    qui part : l'adresse de l'acheteur, le nom du magasin, un solde, une date,
    le montant du dernier mouvement — **le code complet dans l'e-mail de vente
    SEULEMENT** (décision du propriétaire), masqué ensuite. Aucun article.
    Sans SMTP réglé, rien ne part (`ErrSMTPAbsent`, pas de repli sur
    `sendmail`). Gardien : `backend/giftcards/emails_test.go`.

15. **Statistiques de visites du site** (PocketStats → Web, `/stats/web`,
    16 décembre 2026, lot W3) — `backend/routes/site_web_stats_routes.go`,
    route locale `GET /api/site/web-stats?from=…&to=…` (session vérifiée) —
    `https://axemusique.shop/server/api/web-stats.php`, **GET**, en-tête
    `X-API-Key` et `User-Agent` explicite (couche anti-bot). **Ce qui sort :
    une période** (deux jours AAAA-MM-JJ, vérifiés en Go) **et la clé de
    LECTURE** `stats_api_key` — secret chiffré (`secrets.KeySiteStatsAPI`),
    DISTINCT de la clé du catalogue : il ne lit que des compteurs. URL en
    réglage `site_stats_url` (vide : l'adresse ci-dessus). **Ce qui entre :
    des agrégats sans donnée personnelle** — pages vues et entrées par jour,
    pages les plus vues avec le nom du produit ou du rayon, provenances (un
    domaine au plus), part des appareils — relus dans une **forme fermée**
    (un champ hors contrat n'atteint pas le renderer, un `path` qui n'est pas
    un chemin du site est remis à null). Le site ne pose ni cookie ni
    identifiant : **pas de visiteurs uniques**, l'écran le dit. Refuse de
    partir hors HTTPS ; codes nommés (`cle_absente` ≠ `cle_refusee` ≠
    `injoignable` ≠ `delai_depasse` ≠ `periode_invalide` ≠
    `serveur_en_echec`). Réglages : `/api/settings/site-stats` (admin) ;
    l'état dit « renseignée / absente », **jamais la clé**. Aucun calcul côté
    React. Contrat : `server/api/web-stats.php`. Gardien :
    `site_web_stats_routes_test.go`.

4. **Publication du menu** — `backend/routes/site_publish_routes.go` —
   `https://axemusique.shop/server/api/publish-menu.php`, POST, en-tête
   `X-API-Key`. Sortante uniquement, déclenchée par le bouton « Publier le
   menu » (ticket 6). L'URL et la clé sont des réglages
   (`site_publish_url`, `site_publish_api_key`) ; rien n'est en dur.
   Le code serveur qui reçoit est dans `server/`.

5. **Export du catalogue** — `backend/routes/site_catalog_routes.go` —
   `https://axemusique.shop/server/api/products-sync.php`, en-tête `X-API-Key`
   et `User-Agent` explicite (même couche anti-bot). **GET** pour lire
   l'inventaire de la base SQL distante, **POST** pour y pousser un lot.
   Réglages `site_catalog_url` et `site_catalog_api_key`, distincts de ceux du
   menu : cette clé-là écrit dans la base de données du catalogue. Contrat :
   `frontend/modules/site/PocketSite-docs/12-contrat-catalogue.md`.

6. **Assistant éditorial Gemini** — `backend/routes/gemini_routes.go` —
   `https://generativelanguage.googleapis.com`. Le titre et les documents
   utilisent `gemini-3.1-flash-lite` ; Google Search utilise
   `gemini-2.5-flash-lite`, dont le niveau gratuit accepte le grounding. Le
   renderer appelle la route locale authentifiée et restitue les sources. La
   clé reste dans le processus Go et part dans l'en-tête `x-goog-api-key`,
   jamais dans le bundle ni dans l'URL. Depuis le 2026-09-03 elle est un
   **secret chiffré** (`secrets.KeyGeminiAPI`, `gemini_api_key`), saisi dans
   « Clés API & Secrets » et servi par `/api/settings/gemini` ; la variable
   d'environnement `GEMINI_API_KEY` n'est plus qu'un **repli**, pour le poste
   de développement qui a un `.env`.
   ⚠️ Depuis le 2026-09-04, `/api/ai/product-images` rend des **adresses de
   photos** trouvées par Google Search. Rien n'est téléchargé par le Go — mais
   **le renderer, lui, charge ces images depuis des domaines tiers
   arbitraires** pour les afficher en vignette. C'est la seule sortie réseau du
   dépôt dont la destination n'est pas connue d'avance ; elle est en lecture
   seule, en `https` uniquement (`urlImageRetenue`), sans cookie ni referrer
   (`referrerPolicy='no-referrer'`), et rien de ce qui est chargé n'entre dans
   la galerie. Avant cette date elle n'était lue QUE
   dans l'environnement : sur un poste client, où aucun `.env` n'accompagne
   l'exécutable, toutes les routes `/api/ai/*` répondaient « Gemini n'est pas
   configuré sur ce poste » — y compris avec la clé des notifications
   renseignée, qui est un autre service et ne sert qu'à DÉCLARER les jetons
   consommés à `usage.php`.

7. **Miroir des images du catalogue** — `backend/routes/site_images_routes.go` —
   `https://axemusique.shop/server/api/images-sync.php`, en-tête `X-API-Key` et
   `User-Agent` explicite (même couche anti-bot). **GET** pour l'inventaire
   `legacy_id → image_checksum`, **POST multipart** pour envoyer TOUTES les
   images d'une entité. Réglage `site_images_url` ; la **clé est celle du
   catalogue** (`site_catalog_api_key`) — même base, même portée d'écriture.
   Route distincte du point 5 parce que son plafond de corps n'a rien à voir :
   24 Mio ici contre 1 Mio là. Mécanisme :
   `frontend/modules/site/PocketSite-docs/16-conception-images.md`.
   Depuis le 2026-08-20, le serveur accepte aussi **`products`** — image
   principale au rang 0, galerie derrière dans son ordre — et **fait le ménage**
   dans le dossier de l'entité : les rangs que la nouvelle liste ne désigne plus
   sont EFFACÉS. C'est le seul geste destructeur du mécanisme ; il vient APRÈS
   les octets et APRÈS le `UPDATE`, ne rejette jamais, et ce qu'il a repris est
   rendu (`cleaned`) puis affiché. L'inventaire rend aussi l'espace disque du
   mutualisé (§9 de la conception).
   Depuis le 16 décembre 2026, le serveur fabrique à la réception deux
   **vignettes WebP** du rang 0 des produits et catégories (GD, 320 et 640 px,
   `server/lib/vignettes.php`, colonne `thumb_paths`, `thumbs` dans
   `catalog.php`) ; `api/vignettes.php` rattrape celles déjà en ligne. Rien de
   plus ne part de PocketApp, et `image_checksum` ne les couvre pas (§10 de la
   conception). Le même jour, **toute URL d'image rendue par `catalog.php`
   porte `?v=`** + 12 caractères de `image_checksum` (`medias_version()`,
   `server/lib/medias.php`) : le nom distant étant calculé, une photo remplacée
   se réécrit sous le même nom, et sans version le navigateur gardait
   l'ancienne. Ne pas mettre `immutable` sur les médias pour autant.
   **Une fiche qui perd TOUTES ses images part avec une liste vide**
   (17 décembre 2026) : l'onglet Images la liste tant que l'inventaire du
   miroir lui en connaît (`imagesARetirer`, `image-checksum.ts`), avec
   l'empreinte `aucune-image` ; le serveur efface alors photos et vignettes.
   Avant, elle sortait de l'onglet et le site gardait l'ancienne photo.

8. **Sauvegarde de la base vers le mini-SaaS** — `backend/backup/envoi.go` —
   `https://pocketapp.5sensprod.com/api/backup.php`, en-tête `X-API-Key` et
   `User-Agent` explicite. Quatre actions (`init`, `etat`, `tranche`,
   `valider`), tranches de 1 Mio, reprise après coupure. Ce qui part est un
   **`VACUUM INTO` de `data.db`**, gzippé puis **chiffré en AES-256-GCM sur le
   poste** : le serveur n'a pas la clé et ne peut rien lire. Sans `storage/`
   (déjà miroité, point 7) ni `logs.db`. Réglages `backup_url`,
   `backup_interval_hours`, `backup_enabled` ; secrets `backup_api_key` et
   `backup_encryption_key`. Le client **refuse de partir hors HTTPS**.
   Déclenchée par l'horloge ET **après chaque rapport Z**
   (`backend/backup/apres_z.go`, hook de modèle, différé et amorti).
   Les **images** ont leur propre miroir différentiel, par la même porte
   (`storage-diff` / `storage-fichier`) : le CHEMIN est l'identité du contenu —
   PocketBase suffixe chaque fichier d'un aléa —, donc aucun hachage, et un
   « socle » déclaré par la clé super-admin évite de transporter les 1,6 Gio
   que l'éditeur détient déjà. Un troisième pouvoir existe, la **clé
   super-admin** (`backup-admin.php`) : elle lit, télécharge et supprime chez
   tous les clients, mais ne peut **pas** déposer.
   Conception : `docs/SAUVEGARDE.md`.

9. **Fichiers de police pour le contour vectoriel des lettres** (PocketStick,
   30 septembre 2026) — `backend/polices/polices.go`, servi par
   `GET /api/fonts/file` (`backend/routes/polices_routes.go`) —
   `https://fonts.googleapis.com/css2` puis `https://fonts.gstatic.com`, GET,
   `User-Agent` explicite : c'est lui qui fait servir du **TTF** et non du
   WOFF2. Téléchargée **une fois** par famille et graisse, puis gardée dans
   `pb_data/polices/` : le poste retrouve hors ligne les polices déjà
   utilisées. Les polices système (Arial…) sont lues dans `%WINDIR%\Fonts`,
   sans réseau, vrais fichiers italiques compris (`italic=1`). Familles validées (lettres, chiffres, espaces), graisses 400
   et 700 seulement, adresse de fichier restreinte à `fonts.gstatic.com`. Le
   renderer chargeait déjà ces polices depuis Google pour les afficher
   (`utils/loadGoogleFont.js`) ; c'est le processus Go qui est nouveau.

10. **Banque d'images du mini-chat « Photos »** (PocketStick, 5 octobre 2026) —
    `backend/routes/photos_routes.go` —
    `https://pocketapp.5sensprod.com/api/photos.php`, **POST** (formulaire, jamais
    de paramètre d'adresse : une requête n'a pas à finir dans un journal d'accès),
    en-tête `X-API-Key` (clé des notifications) et `User-Agent` explicite. Deux
    actions : `recherche` — **ce qui sort : une requête TEXTE courte**, une
    orientation nommée, une page ; ce qui entre : quatre photos au plus, en
    JSON — et `fichier` — une référence sort, **les octets d'une photo entrent**
    (JPEG, PNG ou WebP, 12 Mio au plus, type lu sur les octets). La clé de la
    banque d'images (`UNSPLASH_ACCESS_KEY`) n'est PAS sur le poste, et **le poste
    ne reçoit aucune adresse du fournisseur** : `miniature` et `image` sont des
    références opaques signées par le mini-SaaS, que le poste lui rend. Le Go ne
    suit donc aucune adresse lue dans une réponse, et le renderer ne charge rien
    d'un domaine tiers. Le fournisseur n'est connu que de l'adaptateur de
    `api/photos-lib.php` (dépôt du mini-SaaS). Refuse de partir hors HTTPS ;
    codes nommés (`quota_atteint` ≠ `fournisseur_en_echec` ≠ `aucun_resultat`).
    Routes locales : `POST /api/ai/photos-chat`, `POST /api/ai/photos-suite` et
    `POST /api/ai/photos-fichier`. **« Afficher plus » (`photos-suite`) n'appelle
    PAS Gemini et ne déclare rien : il est gratuit** (décision du propriétaire) ;
    raffiner est une nouvelle demande, décomptée comme la première.
    La première appelle AUSSI Gemini (point 6, même modèle, même clé), avec un
    seul outil, `chercher_photos` : **la demande du vendeur part chez Google**
    (500 caractères au plus), jamais la clé de la banque. Ni la demande ni la
    requête ne sont journalisées, ni ici ni sur le mini-SaaS. Rien n'est décompté
    par `photos.php` : c'est la discussion, en jetons, qui est déclarée à
    `usage.php`. **Ni attribution affichée, ni appel de « déclaration de
    téléchargement »** : décision du propriétaire, ne pas en ajouter. Gardien :
    `photos_routes_test.go`.

11. **Publication sur une Page Facebook** (PocketStick, 6 octobre 2026,
    [`16-publication-facebook.md`](frontend/modules/stick/PocketStick-docs/16-publication-facebook.md)) —
    `backend/routes/facebook_routes.go` —
    `https://pocketapp.5sensprod.com/api/facebook.php`, **POST**, en-tête
    `X-API-Key` (clé des notifications) et `User-Agent` explicite. ⚠️ **Première
    sortie du dépôt dont le contenu est PUBLIÉ** : une image de l'affiche (prix
    et textes compris, 8 Mio au plus, type lu sur les octets) et un texte du
    vendeur (2000 caractères au plus) partent au mini-SaaS, qui les publie
    comme photo sur la Page du magasin. **Le poste n'appelle jamais Facebook** :
    ni le secret de l'application (`FB_APP_SECRET`) ni le jeton de Page ne sont
    ici — le jeton est gardé chiffré sur le mini-SaaS, par client, et **aucun
    jeton ne revient au renderer** (les réponses sont relues dans une forme
    fermée). À la connexion seulement, un jeton UTILISATEUR collé par un
    administrateur traverse le Go vers le mini-SaaS, sans y être gardé ni
    journalisé (phase 1 ; la phase 2, connexion par fenêtre Facebook, ne
    changera que cela). Routes locales : `GET /api/facebook/etat` et
    `POST /api/facebook/publier` (session), `POST /api/facebook/connecter`,
    `/choisir`, `/deconnecter` (**admin**, sur la session vérifiée par
    PocketBase). **Un seul envoi, jamais de second essai** : un post parti deux
    fois est public deux fois ; un identifiant d'envoi à usage unique le refuse
    aussi côté mini-SaaS. Après un échec sans réponse nette, le code est
    `publication_incertaine` — **ne jamais dire « rien n'est parti » sans le
    savoir** (`rienNestParti`). Refuse de partir hors HTTPS ; codes nommés
    (`jeton_expire` ≠ `permission_manquante` ≠ `contenu_refuse` ≠
    `fournisseur_en_echec`). Rien n'est décompté, rien n'est journalisé qu'un
    code. **Rien ne part sans confirmation** (`useConfirmModal`), jamais en
    planche. Gardiens : `facebook_routes_test.go`, `lib/facebook.test.ts`,
    `tests/facebook-test.php` (mini-SaaS, contre un faux Graph).

12. **Texte de post Facebook rédigé par Gemini** (PocketStick, 6 octobre 2026,
    §12 de [`16-publication-facebook.md`](frontend/modules/stick/PocketStick-docs/16-publication-facebook.md)) —
    `backend/routes/post_facebook_routes.go`, route locale
    `POST /api/ai/facebook-post` (session) — vers
    `https://generativelanguage.googleapis.com` (point 6 : même modèle
    `gemini-3.1-flash-lite`, même clé dans le processus Go, en-tête
    `x-goog-api-key`, jetons déclarés à `usage.php`). ⚠️ **Nouvelle sortie de
    contenu vers Google** : les **textes visibles de l'affiche** (12 au plus),
    une **consigne libre du vendeur** (300 caractères), et pour chaque produit
    de la page — six au plus — nom, marque, catégories, description, état, prix
    et prix promo. **Le poste n'envoie que des IDENTIFIANTS de produits** : le
    Go relit les fiches dans PocketBase et juge la promo par `promo.PrixActif`
    (`backend/promo/jour.go`, la copie Go de `prixPromoActif`) au jour du
    serveur — jamais un prix venu du renderer, jamais l'horloge du navigateur.
    **Ni stock, ni disponibilité, ni référence, ni prix d'achat ne partent.**
    Ce qui entre : un texte, borné à 2000 caractères, rendu comme une
    PROPOSITION dans le champ du message. **Rien n'est publié par cette
    route** : la publication reste le point 11, avec sa confirmation. Un champ
    vide est ABSENT du bloc envoyé ; un montant en euros que les données ne
    portent pas rend `alerte: prix_a_verifier`, sans réécrire le texte.
    Descriptions et textes d'affiche sont un bloc de DONNÉES, jamais des
    consignes ; le ton est un identifiant (`ton_inconnu` sinon). Ni la consigne,
    ni les textes, ni la proposition ne sont journalisés, ici ou sur le
    mini-SaaS. Une seule requête d'IA à la fois (`useEtatDetourage`, tâche
    `post`), jamais en planche, aucun prix affiché. Gardiens :
    `post_facebook_routes_test.go`, `lib/post-facebook.test.ts`,
    `backend/promo/promo_test.go`.

13. **Assistant du catalogue** (PocketStock, `/stock/produits`, 6 octobre 2026,
    [`06-assistant-catalogue.md`](frontend/modules/stock/PocketStock-docs/06-assistant-catalogue.md)) —
    `backend/routes/assistant_catalogue_routes.go`, route locale
    `POST /api/assistant/catalogue` (session) — vers
    `https://generativelanguage.googleapis.com` (point 6 : même modèle
    `gemini-3.1-flash-lite`, même clé dans le processus Go, en-tête
    `x-goog-api-key`, jetons déclarés à `usage.php`). ⚠️ **Nouvelle sortie de
    contenu vers Google** : la **demande du vendeur** (500 caractères), les
    demandes précédentes de la conversation (8 tours), les réglages posés au
    tour précédent **avec le nom de la marque et de la catégorie**, et, après
    une question d'ambiguïté, **les 5 noms candidats** qu'elle cite. **Rien
    d'autre du catalogue ne part** : ni produit, ni prix, ni stock, ni décompte,
    ni fournisseur, ni prix d'achat — le modèle ne reçoit JAMAIS un résultat.
    Il traduit la demande en **réglages des filtres de l'écran** par un outil du
    **registre** (`backend/assistant/` : nom, schéma, niveau ; seul le niveau
    `lecture` s'enregistre et s'exécute, `ecriture` et `envoi` sont prévus avec
    confirmation et **refusés tant qu'elle n'est pas codée**). Le Go valide les
    arguments (champ inconnu ou valeur hors liste : refus sans lire la base) et
    résout marque et catégorie (`assistant_resolution.go`) : plusieurs
    correspondances → une QUESTION, **jamais un choix** ; aucune → c'est dit.
    **C'est l'écran qui filtre et qui compte**, par `buildCatalogProductsFilter`
    et le `totalItems` de la liste : **ne pas écrire un second filtre ni un
    second décompte en Go**, et le modèle ne dit aucun nombre (une phrase qui en
    porte un inconnu est remplacée). L'entreprise est celle de l'écran, vérifiée
    existante, comme `GET /api/catalog/counts`. La conversation vit dans la
    mémoire du composant ; ni la demande ni la réponse ne sont journalisées.
    Gardiens : `assistant_catalogue_routes_test.go`,
    `backend/assistant/registre_test.go`,
    `frontend/lib/catalog/assistant-catalogue.test.ts`.

## Commandes

```bash
pnpm dev              # Wails en dev (front + PocketBase)
pnpm build:windows    # binaire Windows
pnpm format           # Biome, à passer avant commit
pnpm router:generate  # après ajout/renommage d'une route
pnpm typegen          # types TS depuis le schéma PocketBase (serveur démarré)
```

## Contraintes à ne pas franchir

- **Ne pas modifier AppPos.** La caisse en dépend, c'est le maillon le moins
  négociable. PocketApp lit AppPos ; l'inverse n'existe pas.
- **Le catalogue PocketBase est chargé depuis le 2026-08-11** :
  2999 produits, 463 catégories, 287 marques, 43 fournisseurs, et 4665 images
  (1,7 Go) dans `%LOCALAPPDATA%\PocketReact\pb_data`. Il a été une
  **projection de NeDB**, reconstructible par
  `go run ./backend/cmd/catalog-import -load`.
  **Ce n'est plus vrai depuis le 2026-08-19** : la base porte des ventes, des
  comptages et des produits nés en caisse. `backend/catalog/load/guard.go`
  refuse la purge dès qu'il en trouve, et `-force-purge` détruit sans retour.
- **La base NeDB de référence est `%APPDATA%\AppPOS\data`** (installation).
  `I:\AppPOS\AppServe\data` est une copie de développement **périmée** —
  2306 produits contre 3034, 219 catégories contre 463, et **aucun logo de
  marque** alors que la référence en porte 225. Tout chiffre mesuré avant le
  2026-08-11 vient de la base périmée. Voir `docs/DECISIONS.md`.
- **`pnpm typegen` casserait le front** tant que `apppos-transformers.ts` n'est
  pas aligné : le schéma catalogue n'a plus `price_ht`, `cost_price`, `active`,
  `stock_max`, `unit` ni `weight`, et 21 fichiers les référencent.
- **La base PocketBase est dans `%LOCALAPPDATA%\PocketReact\pb_data`**
  (`main.go:71-75`), pas dans le dépôt. **`I:\pockapp\pb_data` est un vestige**
  de novembre 2025, avec un schéma `products` incompatible (`price`, `cost`,
  `stock`) : ne jamais s'y fier pour juger du schéma en place.
- **`categories.parent` est cassé au schéma** — `collectionId` vide,
  `backend/migrations/catalog.go:143` annonce un correctif jamais écrit.
  Invisible tant que la collection est vide. À réparer avant toute écriture.
- **Les fonctions `ensure*Collection` sortent si la collection existe par son
  nom** (`catalog.go:17, 88, 163, 257`). Modifier `catalog.go` ne modifie donc
  **aucune base déjà installée**, et une base portant des collections homonymes
  plus anciennes est acceptée sans erreur ni mise à niveau. Toute évolution du
  schéma passe par une nouvelle migration.
- **Un seul chemin d'écriture pour les produits**, depuis le 18 août 2026 :
  `useCreateCatalogProduct` / `useUpdateCatalogProduct`
  (`frontend/lib/queries/catalog-products.ts`), vers PocketBase.
  `useUpdateProductUniversal` — qui routait entre les deux bases sur une chaîne
  non typée, `source === 'apppos_products'` en paramètre **optionnel** — a été
  supprimé avec son unique appelant. **Ne pas le réintroduire :** la source se
  déclare au point d'appel, typée. Un test le garde
  (`frontend/modules/stock/single-source.test.ts`).
- **Il n'y a plus qu'un écran catalogue**, `/stock/produits`, sur PocketBase
  (2026-08-18). `/stock` y renvoie. `/stock-apppos` et sa moitié AppPos —
  `StockView`, `StockPageAppPos`, `useStockModule`, `BrandFilterPanel`,
  `CategoryTreeAppPos`, `SupplierListAppPos` — sont supprimés, comme l'étaient
  déjà `StockPage.tsx`, `ProductDialog.tsx` et `CategoryPickerAppPos.tsx`.
  **Les images des produits sont servies par PocketBase**, par
  `pb.files.getUrl` : elles y sont depuis l'import du 2026-08-11 (2639 images
  principales, 747 galeries, 1,7 Go). Depuis le 2026-08-19, **plus aucun
  fichier du module `stock` n'importe `@/lib/apppos`** — l'inventaire physique
  était le dernier ; un test le garde
  (`frontend/modules/stock/single-source.test.ts`).
- **Le slug est posé au premier enregistrement publié, puis figé** (11 septembre 2026).
  Un produit créé en brouillon reste sans slug. `frontend/lib/queries/slug.ts`
  le dérive du nom lors du premier enregistrement en `published`, l'unicité
  étant vérifiée dans PocketBase — le serveur ne décide de rien (§2 du
  contrat), et `products-sync.php` protège un slug existant sans jamais en
  inventer. **Un slug non vide ne se retouche jamais** : renommer un produit ne
  déplace pas sa page. Avant cette date, un produit créé au comptoir partait en
  ligne sans adresse et sa page rendait « Produit introuvable ». Le dialogue
  produit l'AFFICHE en lecture seule, et enregistrer une fiche publiée qui n'en a pas
  la répare — il faut alors la ré-exporter. La publication en lot suit la même règle.
  Les slugs déjà attribués aux brouillons sont conservés. Gardiens : `slug.test.ts`,
  `product-publication.test.ts` et
  `catalog-fields.test.ts`.
- **L'image principale d'un produit ne s'écrase pas, elle se désigne**
  (19 août 2026). Tout fichier importé entre par `gallery` ; `image` est une
  désignation. **Promouvoir passe obligatoirement par
  `POST /api/catalog/products/:id/promote-image`**
  (`backend/routes/product_image_routes.go`) : l'API REST de PocketBase refuse
  un nom de fichier venu d'un autre champ — mesuré,
  `forms/record_upsert.go:428-435`, « The field contains unknown filenames. »
  L'ordre du tableau `gallery` **est** l'ordre des vignettes, et la liste
  s'envoie toujours ENTIÈRE : une entrée omise supprime le fichier, sans
  confirmation. Gardiens : `backend/routes/product_image_test.go`,
  `frontend/lib/queries/gallery-order.test.ts` et les tests galerie de
  `image-upload.test.ts`.
- **Le déploiement est multi-postes** (19 août 2026) : un poste sur
  l'application bureau, les autres au navigateur, sur le même PocketBase.
- **Le stock ne se lit ni ne s'écrit depuis le client.** Le mouvement passe par
  `POST /api/stock/adjust` (`backend/routes/stock_routes.go`), qui tient la
  lecture et l'écriture dans une seule transaction ; `stock-adjust.ts` ne fait
  plus qu'appeler la route et journaliser. **Ne pas réintroduire un
  `pb.collection('products').update({ stock })`** : deux postes s'écraseraient
  — mesuré, 60 ventes concurrentes n'en retiraient que 15. Deux gardiens :
  `backend/routes/stock_atomic_test.go` et le faux PocketBase de
  `frontend/lib/queries/stock-adjust.test.ts`, qui lève dès qu'on touche la
  collection.
  **Le journal `product_events` s'écrit dans la MÊME transaction** (10 septembre
  2026) : le client envoie le motif dans un bloc `journal`, la route écrit
  l'événement après le stock, et **un journal refusé annule le mouvement** —
  vente comprise, rendue en échec sur sa ligne. `event_type` et `source` sont
  vérifiés contre le schéma par la route, parce que `Dao.SaveRecord` ne valide
  pas un select. Ne pas réécrire le journal depuis le client. Gardiens :
  `backend/routes/stock_journal_test.go` et `stock-adjust.test.ts`.
  **Le Stock B est un second compteur, `products.stock_b`** (10 septembre
  2026), pas un état du produit : une fiche, deux quantités. Même chemin que
  `stock` — un mouvement nomme son `counter` —, et le **passage neuf → B est un
  seul mouvement** (`transfer_to_b`) : une transaction, un événement portant
  les deux deltas, **refusé si le neuf n'a pas les unités**. Un retour classé
  « Stock B » alimente ce compteur. **La caisse vend du B** (même jour) : une
  ligne de panier porte son compteur (`stockCounter`), choisi à l'ajout par
  `compteurParDefaut` — le neuf s'il en reste, sinon le B — et basculable sur la
  ligne. La vente décrémente ce compteur (`recordSale`, champ `counter`). Une
  unité B se vend au **prix B de la fiche** (`stock_b_price_ttc`), posé en
  remise de ligne comme le prix promo, et **jamais à la promo du neuf** ; sans
  prix B, le vendeur fixe sa remise. Le nom de la ligne porte « (Stock B) », sur
  le ticket enregistré ET sur le reçu imprimé — aucun champ n'est ajouté aux
  lignes d'un document fiscal. ⚠️ Les factures et devis hors caisse ne vendent
  que du neuf, et `stock_b` n'entre pas dans le décompte « stock à 0 ». Il part
  en revanche vers le site depuis le 11 septembre 2026, avec son prix (voir la
  règle du prix promo, juste en dessous).
- **Le prix promo n'est jamais le prix d'une ligne** (10 septembre 2026).
  `products.promo_price_ttc` devient une **remise de ligne** sur `price_ttc`, à
  l'ajout au panier ou au document, et seulement si `sale_state` vaut `sale` ou
  `promo` et que le prix promo est inférieur au prix — règle UNIQUE dans
  `frontend/lib/pricing/promo-price.ts`, appelée par la caisse et les quatre
  écrans facture/devis. Le ticket garde donc le prix d'origine
  (`unit_price_ttc_before_discount`), et le Z compte la promo dans
  `total_discounts` par le chemin existant : **aucune règle ajoutée au Z**. Les
  factures et devis posent un pourcentage NON arrondi, parce que leur remise
  « montant » est un total de ligne qui ne suivrait pas la quantité. La remise
  se pose À L'AJOUT : une ligne déjà au panier ne change pas si la promo change.
  Gardiens : `promo-price.test.ts` et `promo-caisse.test.ts`.
  **La promo a une période** (11 septembre 2026) : `promo_start` / `promo_end`,
  TEXTE « AAAA-MM-JJ », bornes incluses, vides = sans borne. **Le jour qui la juge
  est celui du serveur, à Paris** — `GET /api/time/today`
  (`backend/routes/jour_routes.go`), lu par `useJourServeur` : `prixPromoActif`
  exige ce jour en paramètre et **ne lit jamais l'horloge du navigateur**. Une
  fiche dont la fin est passée **repasse seule en plein tarif**
  (`backend/promo/expiration.go`, toutes les 15 min). Soldé ou Promotion **sans
  prix promo refuse l'enregistrement** (`productDetailSchema`). La règle existe
  en TROIS copies, gardées par les mêmes cas : TypeScript (caisse), Go
  (expiration), PHP (`server/lib/promo.php`, `tests/promo-test.php`).
  **Vers le site**, prix promo, période, `stock_b` et son prix sont des clés
  **absentes quand elles ne valent rien** (`champsFacultatifs`,
  `catalog-export.ts`) : c'est ce qui n'a PAS fait repasser les 2412 fiches
  « modifiées ». **Ne pas les envoyer à `null`** — un gardien compare
  l'empreinte d'un produit ordinaire à sa forme d'avant. `catalog.php` décide
  lui-même de la période et rend `promo` et `stock_b` ; le site (`AxePrice.jsx`)
  affiche sans rien dater. Contrat : §4.1 ter.
  L'atomicité repose sur une propriété **de PocketBase v0.22.22**
  (une seule connexion d'écriture) : à revérifier à chaque mise à jour, voir
  `docs/DECISIONS.md`.
- **La fiche produit porte des liens, et l'ordre est une donnée** (15 septembre
  2026). `products.web_links` est un JSON unique — une liste de
  `{kind:'link'|'video', url, label}` — et non deux champs : le type est une
  donnée de l'entrée. Règle UNIQUE dans `frontend/lib/catalog/web-links.ts`
  (`https` obligatoire, hôte YouTube contrôlé pour une vidéo), appelée par le
  formulaire ET par l'export ; le champ étant un JSON libre, **rien de ce qu'on
  y relit n'est digne de confiance** — toujours passer par `liensNormalises`.
  Le serveur revalide (`server/lib/web-links.php`) et **revalide encore à la
  lecture** : ces adresses finissent dans des `href` et dans une iframe du
  site. Les entrées invalides sont ÉCARTÉES, l'entité n'est pas refusée —
  l'inverse des dates de promo, qui, elles, désactiveraient la promo en
  silence. **L'identifiant d'une vidéo n'est jamais stocké** : il se dérive au
  seul endroit qui l'affiche, `AxeProductLinks.jsx` dans le dépôt du site.
  Vers le site, c'est une clé **absente quand elle ne vaut rien**
  (`champsFacultatifs`) — ne pas l'envoyer à `null`, sous peine de faire
  repasser les 2412 fiches « modifiées ». `catalog.php` la rend sous le nom
  `links`, sur la SEULE action `product`, comme `gallery`. Contrat : §4.1
  quater. **Deux listes à tenir d'accord en plus de la chaîne `fields`** :
  `CHAMPS_PRODUIT_EXPORTES` (`catalog-export.ts`), sans quoi la modale
  d'après-enregistrement reste muette sur un lien modifié ou retiré — c'est
  arrivé le 15 septembre 2026, et son gardien ne l'a pas vu parce que sa fiche
  « complète » ne portait pas le champ ; et `CHAMPS_JSON`
  (`image-upload.ts`), sans quoi un champ JSON enregistré EN MÊME TEMPS qu'une
  image part en « [object Object] », la boucle `FormData` traitant tout tableau
  comme une relation multiple. Gardiens : `web-links.test.ts`, `catalog-export.test.ts`,
  `catalog-fields.test.ts` et `server/tests/web-links-test.php`.
- **Le solde d'une carte cadeau ne s'écrit qu'en Go** (8 décembre 2026,
  [`09-cartes-cadeaux.md`](frontend/modules/cash/PocketCash-docs/09-cartes-cadeaux.md)).
  `gift_cards` et `gift_card_movements` n'ont AUCUNE règle d'écriture par
  l'API ; tout passe par `backend/giftcards` (`ecrire`, seul point d'écriture :
  la carte ET son mouvement), dans une transaction tenue par l'appelant. Le
  débit n'a pas de route à lui : il vit dans `POST /api/pos/ticket`, **qui est
  en transaction depuis cette date** — une carte refusée annule le ticket.
  C'est la CATÉGORIE `gift_card` d'un moyen qui fait débiter, jamais son
  libellé. Une carte est un **bon à usages multiples** : sa vente est un
  document `gift_card_sale` sans HT ni TVA, **ligne 5 du Z en TTC seul**
  (contrat 9, `backend/reports/z_cartes.go`, tranché par le propriétaire sans
  avis du comptable) ; la part d'un ticket payée par carte reste en ligne 1
  mais SORT de l'encaissé — elle a été encaissée à la vente de la carte —,
  et un avoir recrédité sur une carte n'est pas de l'argent rendu. Ces parts
  se lisent dans le journal des cartes, par session. Une carte peut être
  **non sécable** (`single_use` : son reste est abandonné au premier usage,
  mouvement `abandon`, sans effet sur le Z) et porter **le numéro d'une carte
  déjà imprimée** (`code_source = saisi`, cherché après les codes PocketApp par
  `Trouver`). Gardiens :
  `backend/giftcards/cartes_test.go`, `backend/routes/gift_cards_routes_test.go`,
  `backend/reports/z_cartes_test.go`.
- **Il n'y a plus d'interrupteur « Suivi du stock »** (24 septembre 2026).
  `manage_stock` n'avait aucun lecteur ; `type = service` dit déjà qu'un article
  n'a pas de stock, et **`/api/stock/adjust` n'applique ni ne journalise aucun
  mouvement sur un service** (`stock_routes.go`, gardé par
  `stock_journal_test.go`) — la règle est côté serveur parce que caisse,
  factures, devis et inventaire passent tous par là. La colonne reste, écrite
  dérivée de `type` : **ne pas rouvrir un champ éditable**. Ce qu'on voulait
  vraiment, c'est dire quelque chose stock à zéro : `availability_label`, texte
  libre de la colonne PocketSite, rendu par `catalog.php` en
  `availability: null | {label}` **seulement stock neuf à zéro** (contrat §4.1
  septies). Vide, c'est le « Réappro » du site, qui ne s'écrit ni en base ni
  dans l'export. Comme les autres clés facultatives : **absente de l'export
  quand elle est vide**, sous peine de faire repasser les 2412 fiches
  « modifiées ». Trois listes à tenir d'accord, gardées par
  `catalog-fields.test.ts` et `catalog-export.test.ts` : `PRODUCT_FIELDS` (les
  deux), `CHAMPS_PRODUIT_EXPORTES`.
- **Pas de publication sans image principale ni catégorie, et le lot le fait
  respecter dans la mutation** (24 septembre 2026). La règle est unique :
  `frontend/lib/catalog/publication-requirements.ts`, lue par le verrou de la
  fiche (`ProductSitePanel`) ET par « Publier la sélection »
  (`useUpdateCatalogProductStatusBatch`). Le lot publie les fiches complètes,
  laisse les autres en brouillon et rend `refused` (avec ce qui manque) pour que
  la page prévienne le vendeur ; il relit chaque fiche **dans la base**, jamais
  la copie de la sélection. Dépublier n'exige rien. **Un produit né en caisse
  naît en BROUILLON** (`CreateProductDialog`) — il n'a ni image ni catégorie —, et
  **la caisse ET les sélecteurs de documents cherchent aussi les brouillons**
  (`inclureBrouillons` de `useCatalogProductSearch`) : « publié » dit « en
  ligne », pas « vendable ». Les sept sélecteurs (facture, devis, bon de
  commande) portent `AjoutRapideProduit` (`modules/connect/components/`), qui
  ouvre le dialogue de la caisse — mêmes règles, un seul formulaire. Les deux
  moitiés vont ensemble : créer en brouillon sans chercher les brouillons ferait
  recréer le produit au document suivant. Gardiens : `product-publication.test.ts`
  et `modules/cash/creation-rapide-brouillon.test.ts`.
- **La recherche produit plie la casse ET les accents, et cherche marque et
  catégories** (24 septembre 2026). Le `LIKE` de SQLite ne connaît pas les
  accents (« eclat » ne trouvait pas « Éclat », mesuré). `products.search_text`
  (nom, désignation, référence, code-barres, plié par
  `backend/catalog/searchkey`, tenu par un hook de modèle et une migration
  idempotente) est cherché AVEC `brand.name_sort` et `categories.name_sort ?~`
  — la marque et les catégories ne sont PAS recopiées dans le produit. Chaque
  MOT de la requête doit se retrouver quelque part (`buildCatalogProductsFilter`,
  `frontend/lib/catalog/search-key.ts`). **Le pliage existe en deux copies, Go et
  TypeScript, et doit rester le même** : cas partagés dans `searchkey_test.go` et
  `search-key.test.ts`. Gardiens : `catalog_search_test.go` (contre un vrai
  PocketBase : pas de doublon sur relation multiple) et
  `catalog-search-filter.test.ts`. Un mot passé brut à `search_text` ne
  trouverait plus rien : toujours par `motsDeRecherche`.
- **Une description ne garde que sa STRUCTURE quand on la colle** (18 décembre
  2026). Mesuré sur la base du magasin : 28 fiches nées à l'import AppPos
  portaient les variables `--tw-…` d'un site Tailwind, recopiées par un
  copier-coller — la MiniFuse 2 Blanc pesait 68 841 caractères pour 1 609 de
  texte —, et les 13 qui dépassaient les 20 000 du schéma refusaient TOUTE
  modification, sans un mot. Le collage dans `HtmlContentEditor` passe par
  `htmlColleNettoye` (`frontend/lib/catalog/html-colle.ts`) : titres,
  paragraphes, listes, tableaux, gras, liens sûrs ; ni style, ni classe hors
  `wc-…`, ni image. La règle existe en **deux copies**, TS et Go
  (`backend/catalog/descriptionhtml`, qui répare les fiches déjà en base par
  `go run ./backend/cmd/description-nettoyer`, simulation sans `-apply`, et
  n'écrit une fiche que si son texte visible est inchangé) : cas partagés
  dans `html-colle.test.ts` et `nettoyer_test.go`. Un refus de validation de la
  fiche produit s'affiche désormais (`messageRefusFormulaire`,
  `product-detail-form.ts`) : `handleSubmit` sans second argument se taisait.
- **Le PDF « Fournisseurs et marques »** (24 septembre 2026, bouton de la page
  `/stock/fournisseurs`) est un repère pour le vendeur : un INDEX DES MARQUES de
  A à Z — la marque est l'entrée, le fournisseur la réponse, tous cités si une
  marque en a plusieurs — puis la fiche de chaque fournisseur, puis les marques
  sans fournisseur. Fabriqué sur le poste par `@react-pdf/renderer`, chargé à la
  demande ; les données viennent de `construireRepertoire`
  (`modules/stock/lib/suppliers-directory.ts`). ⚠️ **Il n'imprime JAMAIS les
  coordonnées bancaires ni les conditions de règlement** (`banking`,
  `payment_terms`) : le document est fait pour circuler au comptoir, et un test
  le garde. La liaison marque ↔ fournisseur n'est portée que par
  `suppliers.brands`. Gardiens : `suppliers-directory.test.ts` et
  `SuppliersDirectoryPDF.test.tsx` (rendu réel sur 287 marques).
- **Une liste s'exporte par `BoutonExport` — un seul bouton, CSV ou PDF —, et
  par lui seul** (28 décembre 2026) : produits, fournisseurs, clients, factures
  et avoirs, devis, bons de commande, tickets, journaux des ventes et des
  espèces, visites du site. Les rapports de stock offrent les deux mêmes formats
  dans leur modale. **Pas d'Excel** (décision du propriétaire). Un écran décrit
  ses colonnes une fois (`frontend/lib/export/tableau.ts`) ; celles sans largeur
  `pdf` ne sont que dans le CSV. Tout est fabriqué sur le poste, rien ne part sur
  le réseau. **L'export relit TOUTES les lignes du filtre** (`fetchAllInvoices`,
  `fetchAllQuotes`, `fetchAllOrders`, `fetchAllCustomers`,
  `fetchAllCatalogProducts`), jamais la page affichée, par la même fonction de
  filtre que la liste. **Aucun total n'est calculé** : un `pied` vient du serveur,
  et les factures n'en ont pas — acomptes, soldes et avoirs ne se somment pas. Le
  PDF de liste est dessiné avec `jspdf` (`liste-pdf.ts`) : `@react-pdf/renderer`
  mettait 13 s pour 3000 lignes. Les **graphiques** des PDF (camemberts du stock,
  courbe et barres des visites) sont vectoriels, dans `graphiques-pdf.tsx` ; les
  couleurs du camembert sont partagées avec l'écran (`couleurs-camembert.ts`).
  Les cartes cadeaux ne s'exportent PAS : leur code vaut de l'argent. Gardiens :
  `frontend/lib/export/export.test.ts`, `tableaux-stock.test.ts` et
  `modules/stats/pdf/pdf-graphiques.test.tsx`.
- **Les décomptes du catalogue se calculent côté serveur** (25 août 2026) :
  `GET /api/catalog/counts` (`backend/routes/catalog_counts_routes.go`) rend,
  par marque et par catégorie, ce que trois écrans du module `stock`
  obtenaient en balayant les 2999 produits depuis le navigateur. Et
  `getFullList` n'est pas une requête : lots de 500, chacun demandé APRÈS la
  réponse du précédent — **six allers-retours en série**, refaits à chaque
  montage d'écran. La route rend **deux** nombres par catégorie, `direct` et
  `total`, parce que le total d'une branche n'est PAS la somme de ceux de ses
  enfants : un produit rangé dans deux catégories sœurs ne compte qu'une fois
  dans leur ancêtre commun. **Ne pas recalculer ces décomptes côté React** —
  c'est la même règle que pour l'agrégation de la caisse, et pour la même
  raison. Gardiens : `backend/routes/catalog_counts_test.go` et
  `frontend/lib/realtime/catalog-realtime.test.ts`, qui exige que
  `catalog-counts` soit périmée par `products` ET par `categories` (déplacer
  une catégorie change deux branches sans qu'aucun produit ne bouge).
  Depuis le 2026-09-05 la même réponse porte aussi **les manques**
  (`par_manque` : sans image, sans description, sans prix d'achat, stock à 0),
  pour que le panneau de filtres cesse de poser ses questions à l'aveugle. Ces
  comptages passent par `filteredProductQuery` avec **les chaînes de filtre du
  client** (`CLAUSES_MANQUE`, `catalog-products.ts`) et non par du SQL écrit à
  la main : c'est ce qui garantit que « Sans image · 437 » et la liste obtenue
  en cliquant annoncent le même nombre. Gardien :
  `frontend/lib/queries/catalog-gap-filters.test.ts`.
  **La note de santé ne se FILTRE plus depuis l'écran** (même date) : elle reste
  une colonne triable, et `/api/catalog/products/health` ne sert plus qu'à
  ORDONNER — SQLite trie sur les six prérequis, React ne trierait que les 25
  lignes visibles. Le paramètre `health` de cette route n'a plus d'appelant.
- **Le cache TanStack Query est persisté, mais PAS en entier** (25 août 2026).
  `frontend/main.tsx` monte un `PersistQueryClientProvider` sur `localStorage`
  — sans lui, un simple rechargement vidait tout et les écrans repartaient de
  zéro quel que soit leur `staleTime`. **Quatre clés seulement**, nommées dans
  `CLES_PERSISTEES` : `brands`, `categories`, `suppliers`, `catalog-counts`.
  Ni caisse, ni factures, ni clients — données commerciales et nominatives, sur
  un poste partagé, alors que `main.tsx` efface déjà la session PocketBase à
  chaque démarrage. Élargir cette liste, c'est décider d'écrire ces données sur
  le disque du poste : le faire sciemment, et changer le `buster` si la forme
  d'une réponse persistée change. Fait le 2026-09-05 (`catalogue-v2`) quand
  `catalog-counts` a gagné `par_manque` et `par_sante`.
- **Le catalogue se met à jour d'un poste à l'autre sans rechargement**
  (19 août 2026) : `frontend/lib/realtime/` s'abonne au temps réel natif de
  PocketBase sur `products`, `categories`, `brands`, `suppliers`, et invalide
  les caches TanStack Query correspondants. Monté une fois, sous
  l'authentification (`frontend/main.tsx`). Deux règles gardées par
  `frontend/lib/realtime/catalog-realtime.test.ts` : les événements sont
  **regroupés** (un ticket de trente lignes n'invalide qu'une fois), et la
  table `COLLECTIONS_SURVEILLEES` doit périmer **exactement** ce que périme
  `invalidateCatalog` — sinon l'écran se tient à jour quand on modifie
  soi-même, et pas quand un autre poste modifie.
  Les écritures Go diffusent aussi : le temps réel de PocketBase est accroché
  aux événements de **modèle**, pas à l'API REST (`apis/realtime.go:257`).
- **L'autre temps réel est le SSE Go**, pour la présence —
  `backend/routes/sse_routes.go:101` et
  `frontend/lib/presence/use-presence-events.ts:120`. La scanette
  (`frontend/lib/pos/scanner.ts:65`) et l'afficheur client VFD
  (`backend/pos/vfd.go`, binding Wails, `CashTerminalPage.tsx:204`) sont
  locaux et n'ont jamais dépendu d'AppPos.
- **Une migration non inscrite dans la liste de `RunMigrations`**
  (`backend/migrations/migrations.go:13`) ne s'exécute jamais, sans erreur.
- **L'hébergement du site est un mutualisé PHP/MySQL.** Aucun processus
  persistant : pas de Node, pas de Docker, pas de WebSocket serveur, pas de
  SQLite distant. Ne pas proposer de solution qui en suppose un.
- **Une couche anti-bot filtre axemusique.shop avant Apache**, et elle **rejette
  l'agent utilisateur par défaut de Go** (`Go-http-client/1.1`) : page HTML
  « The page is temporarily unavailable » en `503`, le PHP n'étant jamais
  atteint. Tout appel Go vers ce domaine doit poser un `User-Agent` explicite —
  voir `backend/routes/site_publish_routes.go`. Constaté le 2026-08-10, à clé,
  URL et corps identiques.
- **Les images du catalogue partent par un miroir, pas par le lot d'entités**
  (19 août 2026). Le checksum d'entité (§4.4 du contrat) ne couvre AUCUN champ
  image : promouvoir une image ou réordonner une galerie n'écrit ni nom, ni
  prix, ni relation, et un export incrémental fondé sur lui ne verrait jamais
  un changement d'image. D'où une **seconde empreinte**, `image_checksum` —
  SHA-1 de la liste ordonnée des SHA-256 des octets, principale en tête
  (`frontend/modules/site/lib/image-checksum.ts`). Ne pas élargir le premier
  checksum : cela marquerait les 2563 produits « modifiés » d'un coup.
  L'arborescence distante est `<kind>/<legacy_id>/<rang>.<ext>` — **le nom
  distant est calculé, jamais transporté** —, un envoi porte toutes les images
  d'une entité, et **les octets s'écrivent avant la ligne SQL**. Marques,
  catégories **et produits** depuis le 2026-08-20 : pour un produit, le rang 0
  est `image`, les rangs suivants sont `gallery` DANS SON ORDRE. Deux règles
  d'échelle en découlent, et elles sont dans le code, pas dans l'intention :
  **calculer une empreinte lit les octets** (1,503 Gio pour les 2412 produits
  publiés), d'où un cache persistant, un plafond et une annulation
  (`frontend/modules/site/lib/image-checksum-store.ts`) ; et **`site-catalog.ts`
  a sa propre chaîne `fields`** — sans `gallery` dedans, 1767 fichiers ne
  partiraient jamais, sans une erreur (gardien :
  `frontend/lib/queries/catalog-fields.test.ts`).
  **Le site LIT ces images par `catalog.php`, en URL COMPLÈTE**, composée côté
  serveur par `media_urls()` à partir de `media_base_url` et de `image_paths` ;
  le bundle la consomme telle quelle et ne la préfixe jamais — il est public et
  déjà en production, il ne doit pas porter le préfixe des médias. Trois
  champs : `brand.image` (rang 0 de la marque), `product.image` (rang 0 du
  produit) et `product.gallery` (rangs 1..n) — ce dernier **sur la seule action
  `product`**, parce qu'aucune grille n'affiche de galerie ; il est absent des
  listes, pas vide. Les deux tables ayant une colonne `image_paths` homonyme,
  les alias `brand_image_paths` / `product_image_paths` sont obligatoires :
  sans eux PDO écrase l'une par l'autre, sans erreur.
  **La campagne est terminée le 20 août 2026** — marques, catégories et les
  2412 produits publiés sont en ligne (rapporté par le propriétaire ; l'état
  réel vit dans la base SQL distante et se relit par l'inventaire du miroir).
  Mesuré le même jour par `catalog.php?action=brands` : **179 des 218 marques
  en ligne portent un logo**.
  Le repli reste néanmoins silencieux, et le cadre a la même taille avec ou
  sans image — mesuré, 248×248 dans les deux cas (`BrandBadge`,
  `AxeProductImage`, `ProductGallery`, dans le dépôt du site) : une entité
  ajoutée après la campagne s'affichera sans visuel, sans rien casser.
  Gardiens : `frontend/modules/site/lib/image-checksum.test.ts` et
  `frontend/lib/queries/create-legacy-key.test.ts` — c'est `legacy_id` qui
  nomme toute l'arborescence, et les trois `create` doivent le poser
  (`withLegacyKey`, `frontend/lib/queries/legacy-key.ts`).
- **Dépublier un produit, c'est l'exporter en `draft`** (21 août 2026). Le
  contrat n'a aucune opération de suppression : `products-sync.php` accepte
  `status` valant `published` ou `draft`, l'écrit sans l'interpréter, et
  `catalog.php` ne sert que `published` — la page disparaît, la ligne SQL reste
  avec son `first_seen_at`, ses images et ses rattachements. **`status` entre
  dans le checksum d'export** : une fiche passée en brouillon devient `modified`
  d'elle-même, part, puis redevient `synced`. L'écran lit les brouillons par
  `useUnpublishedProducts` et ne retient que ceux que l'inventaire distant
  connaît (compteur « À retirer ») ; ils n'entrent jamais dans les grilles ni
  dans le panneau d'images. Avant cette date, `toExportProduct` écrivait
  `status: 'published'` en dur et un produit dépublié restait en ligne
  indéfiniment. Gardiens : `catalog-export.test.ts`.
- **Une entrée de menu de catégorie se crée par glisser-déposer, et seulement
  ainsi** (10 septembre 2026). La liste déroulante du formulaire — 460 noms à
  plat, avec leurs homonymes — faisait choisir la mauvaise catégorie ; elle est
  retirée. On glisse une catégorie de l'arbre de gauche (`MenuCategorySource`)
  sur une entrée « sous-menu » ; la règle est `categoryDrop`
  (`frontend/modules/site/lib/menu-tree.ts`) : refus à la racine, sur une
  entrée qui n'est pas un sous-menu, pour une catégorie hors ligne ou déjà
  présente sous ce parent. L'arbre ne montre que les catégories **en ligne**,
  lues dans `par_categorie_publiee` de `GET /api/catalog/counts` — le même
  calcul que `par_categorie`, restreint aux produits `published`, **pas
  recalculé côté React**. Marque, produit et page ne se créent plus depuis le
  formulaire (commentés dans `LINK_TYPE_CHOICES`) : fonctionnalités à venir.
  Gardiens : `frontend/modules/site/lib/category-drop.test.ts` et
  `backend/routes/catalog_counts_test.go`. L'arbre est partagé avec la page
  Produits par `frontend/components/catalog/CategoryTreeRow.tsx` et les
  fonctions de `frontend/lib/queries/category-tree.ts`.
- **Les doublons de produit avertissent, ils ne bloquent pas** (11 septembre
  2026). Désignation, référence et code-barres identiques à une AUTRE fiche
  sont signalés pendant la saisie puis dans un dialogue à la validation ; le
  vendeur confirme « Il s'agit d'un autre produit ». La comparaison est en Go,
  `GET /api/catalog/products/duplicates`
  (`backend/routes/product_duplicates_routes.go`) — désignation sans casse ni
  espaces répétés, référence et code-barres exacts. Branché sur la fiche
  détail (champs MODIFIÉS seulement), la création en caisse et la fiche
  d'occasion d'un dépôt, par `frontend/components/catalog/ProductDuplicateGuard.tsx`.
  **Les noms qui se RESSEMBLENT sont signalés aussi** (même jour) :
  « Casio CDP110 » trouve « Bundle Casio CDP110 », « CDP-110 » et la faute
  « CPD110 », jamais « CDP130 ». La réponse porte `kind` (`identical` |
  `similar`), `score` et `strong` ; identiques d'abord, puis ressemblants par
  score, dix au total. Technique : `backend/routes/product_similarity.go`,
  **jetons normalisés en mémoire, sans dépendance ni index**. Accents retirés,
  mots vides métier (bundle, pack, occasion, couleurs) enlevés, codes modèle
  recollés. Un jeton chiffré ou de trois caractères au plus est une
  **spécification** : si chaque côté en garde une que l'autre n'a pas, la paire
  est exclue (P45/P145, 3 m/6 m, XLR (F)/(M), Mib/Sib). Fautes de frappe : une
  édition sur un mot de quatre lettres ou plus, et **seulement la transposition
  de deux lettres** sur un code modèle (EDC34 ≠ EDQ34). Seuils `seuilSemblable`
  0,55 (encadré) et `seuilFort` 0,9 (dialogue). **Le seuil ne vit qu'en Go** :
  le dialogue n'ouvre que sur `strong`, React ne compare rien. Mesuré sur une
  copie de la base de dév (3051 produits) : 26 cas « oui » sur 26 et 23 « non »
  sur 23, contre 25 sur 26 sans tolérance aux fautes ; environ 9 ms par requête
  (6,9 ms de découpage et 1,9 ms de comparaison). FTS5 est compilé dans
  `modernc.org/sqlite`, le pilote effectif sans CGO, mais écarté : il n'aurait
  ni recollé les codes ni exclu les faux amis. Référence et code-barres n'ont
  pas d'étage approché. **Une référence ou un code-barres DIFFÉRENT écarte**
  une fiche signalée par sa seule désignation (identique ou semblable) : il faut
  que la saisie et la fiche en portent un, et qu'ils diffèrent. Une fiche sans
  code reste signalée. La fiche détail envoie ses valeurs non modifiées dans
  `entered_sku` et `entered_barcode` : elles départagent sans être comparées.
  **L'avertissement n'ouvre pas la fiche** : chaque correspondance est un
  dépliant (marque, référence, code-barres, prix, stock et Stock B, statut,
  vignette), lus par la route avec une jointure `brands`. Les noms semblables
  sont regroupés dans un pli fermé dans l'encadré, ouvert dans le dialogue.
  Sous Wails, le lien `target='_blank'` d'avant ouvrait une seconde fenêtre de
  l'application.
  Gardiens : `product_duplicates_test.go`, **`product_similarity_test.go`**
  (jeu de 50 cas réels : retoucher un seuil ou un mot vide, c'est le rejouer) et
  `product-creation-editor.test.ts`.
- **WordPress est coupé** (16 septembre 2026). La contrainte inverse a tenu
  jusque-là — ne pas toucher `wp-admin` ni `wp-json` tant que WordPress servait
  le catalogue et la médiathèque — et sa condition est levée : mesuré sur le
  bundle **en production**, zéro `wp-json`, zéro `wp-content`, zéro clé
  WooCommerce. `axe.5sensprod.com` répond **403 sur tout**, par la première
  règle de `server/site/htaccess-racine.conf`. Retirer les seules réécritures
  n'aurait PAS suffi : Apache aurait continué à servir l'`index.php` de
  WordPress par `DirectoryIndex`. C'est **réversible** — l'installation reste
  sur le disque —, au prix de la médiathèque REST du sous-domaine, qui servait
  de source d'images, et de la désindexation par les moteurs.
- **Les pages du site sont servies par PHP depuis le 16 décembre 2026**
  (`server/seo/page.php`, [`server/README.md`](server/README.md), « Le
  référencement ») : le repli SPA du `.htaccess` ne vise plus
  `frontend/index.html` mais ce script, qui en pose le `<head>` par page —
  titre, description, canonique, Open Graph, JSON-LD — et rend un vrai 404 pour
  un produit ou un rayon inconnu. **Ses titres sont ceux de `useTitrePage.js`**
  (dépôt du site) : changer l'un, c'est changer l'autre. Base indisponible :
  `index.html` intact, en 200. `/sitemap.xml` et `/robots.txt` sont dans
  `server/seo/`. L'arbre des rayons (`lib/rayons.php`) et les URL des médias
  (`lib/medias.php`) sont partagés avec `catalog.php` : **une seule copie** du
  départage d'un slug ambigu. Gardiens : `tests/seo-test.php`,
  `tests/rayons-test.php`.
- **Le `.htaccess` de la racine du site est versionné ici**, en entier :
  `server/site/htaccess-racine.conf`, déposé par FTP renommé `.htaccess`. Il
  porte la réécriture SPA vers `frontend/` **et** les en-têtes de cache. Deux
  pièges s'y lisent : `<LocationMatch>` est **interdit** en `.htaccess` et y
  provoque un 500 sur tout le site — d'où le `SetEnvIf` —, et `immutable` ne
  vaut QUE pour `/assets/`, dont Vite hache les noms, **jamais** pour les images
  du catalogue, dont le chemin est calculé et donc réécrit à l'identique quand
  la photo change. Sans en-tête, le navigateur applique un cache **heuristique**
  et garde `index.html` des heures sans revalider : c'est ce qui obligeait à
  faire Ctrl+F5 après chaque mise en ligne. Voir `server/README.md`.
- **Le rapport Z dit « un total, quatre lignes », et `schema_version` dit sous
  quelle règle** (24 août 2026, en production). `total_ht` / `total_tva` /
  `total_ttc` ne portent QUE la ligne 1 — les ventes du jour : tickets des
  sessions du Z, plus factures hors caisse **émises ET encaissées le même
  jour** (91,3 % des cas, mesuré). Les lignes 2 à 4 — règlements de factures
  antérieures, acomptes, remboursements — sont en **TTC seul**, et c'est ce qui
  rend une addition accidentelle avec du chiffre d'affaires impossible : la TVA
  d'une facture antérieure a déjà été déclarée à son émission, la refondre dans
  la ligne 1 la ferait déclarer deux fois. Le total encaissé est
  `collected_ttc`, ventilé par `collected_by_method`.
  **`schema_version` entre dans le hash, avec tous les `collected_*`** : un Z
  antérieur au contrat vaut 1, ce contrat vaut 2, et un document scellé **se
  relit sous la règle qui l'a produit** — l'écran, le PDF et le dialogue X
  branchent tous sur le même prédicat `estZQuatreLignes`
  (`frontend/lib/types/cash.types.ts`). Les 46 rapports ont été rejoués en
  production le 24 août : 46 sur 46 en version 2, aucun déséquilibre, aucun
  maillon de hachage rompu.
  Contrat, cas limites et mesures :
  `frontend/modules/cash/PocketCash-docs/04-refonte-du-z.md`.
- **Un seul chemin d'agrégation pour la caisse**, et ce n'est pas négociable :
  `aggregateZ` (`backend/reports/cash_reports.go`), partagée par
  `GenerateRapportZ` et `backend/cmd/z-repair`, et le classificateur
  `backend/reports/z_lignes.go`, partagé en plus par `GenerateRapportX`. **Une
  seconde implémentation des mêmes règles est exactement ce qui a produit la
  régression du 20 mai 2026** — les tickets comptés deux fois du Z-022 au
  Z-045, pendant trois mois, sur un document fiscal. Ne jamais recalculer ces
  règles côté React : l'écran affiche ce que le Go a calculé. Gardiens :
  `backend/reports/cash_reports_test.go`.
- **Une `cash_session` ne s'efface JAMAIS**, ni la collection, ni un
  enregistrement (29 août 2026). `recalculerRapport`
  (`backend/reports/z_repair.go:224-231`) relit `session_ids` et **échoue si une
  session manque** : effacer les sessions rendrait les 60 rapports Z
  **irréparables** — plus de vérification par recalcul, plus de correction, et
  `z-repair` renverrait 60 erreurs. Depuis cette date les sessions sont sorties
  de l'usage : **une par journée**, ouverte par « Commencer la journée » sur le
  terminal (`CashTerminalPage.tsx`) ou, en filet, par `SessionDuJour`
  (`backend/session_du_jour.go`) au premier encaissement — c'est ce filet qui
  empêche `CreateCashMovementIfEspeces` de **perdre** un mouvement espèces reçu
  hors session, ce qu'il faisait en silence jusque-là. Le fonds ne se saisit
  plus : il est **reporté** (`backend/reports/fonds_reporte.go`), le dernier
  tiroir compté augmenté des flux lus dans le journal des espèces. Et une
  session fermée par passage de journée porte un `closed_at` à la **fin de sa
  propre journée** : `GenerateRapportZ` ne retient que les sessions closes dans
  la journée du rapport (`cash_reports.go:1490-1496`), un `closed_at` du
  lendemain les ferait sortir de toute clôture **sans erreur**. Contrat :
  `frontend/modules/cash/PocketCash-docs/07-sortir-des-sessions.md`.
- **Les conversions de ticket s'excluent par une résolution nommée**, pas par
  `original_invoice_id = ''`. Ce filtre disait vouloir écarter les conversions
  et écartait AUSSI les acomptes et les factures de solde, qui portent le même
  champ — `DepositsTTC` en est resté structurellement à zéro pendant des mois.
  On résout l'origine et on ne rejette que si elle est `is_pos_ticket = true`
  (même résolution que `frontend/lib/queries/closures.ts` : le champ est du
  TEXTE, pas une relation, on ne peut pas le déréférencer dans un filtre).
- **Un dossier acompte / solde ne se somme pas naïvement.** `deposit.go` produit
  trois documents pour un seul encaissement possible — la parente, les
  acomptes, la facture de solde — et les trois peuvent porter `is_paid = true`.
  Si un solde existe, la parente n'entre pas ; sinon elle entre amputée des
  acomptes encaissés. Mesuré : 7 parentes, 2 523,70 € qui seraient comptés deux
  fois.
- **Secrets :** le script `typegen` de `package.json` lit ses identifiants
  PocketBase dans le `.env` (`--env`, `PB_TYPEGEN_PASSWORD`) — plus aucun mot
  de passe en clair dans le dépôt, constaté le 2026-09-17. Les anciennes
  versions versionnées du `.env` (commits `2f38b02` à `a7e4461`) ne portaient
  ni mot de passe ni clé. Côté serveur, les secrets vivent dans
  `server/config/config.php`, hors dépôt et interdit en HTTP par
  `server/config/.htaccess`. Le bundle du site, lui, **n'expose plus les clés
  WooCommerce** depuis le 2026-09-16, vérifié sur le bundle en production.
  Ne pas en ajouter ; voir `docs/DECISIONS.md`.

## Travail en cours

**Au 20 août 2026, l'objectif de découplage est atteint côté PocketApp.**
Mesuré : zéro appel `wp-json` ou `wc/v3` dans `frontend/` et `backend/`, et
depuis le 10 septembre 2026 **un seul** importateur de `@/lib/apppos` —
`main.tsx:6` (session). Ni caisse, ni catalogue, ni stock, ni inventaire, ni
menu n'en dépendent plus.

**Un seul chantier reste vraiment, et c'est le gros :**

| # | Chantier | Où | Note |
|---|---|---|---|
| **A** | **Reprendre la base de production du client** pour remettre le développement à niveau | PocketApp | **La grosse étape.** La PocketBase de dév a divergé : ventes, factures et produits créés en caisse chez le client n'y sont pas. Périmètre à définir ; **session séparée** |
| **B** | Fermer la faille 3.1 : **sortir les clés WooCommerce du bundle** | site | **Fait — constaté le 16 septembre 2026.** `services/woocommerce.js` n'existe plus dans les sources, et le bundle **en production** ne porte ni clé (`ck_` / `cs_`), ni `wp-json`, ni `wp-content`. L'appel `site-data` à chaque page a disparu avec lui (`src/utils/constants.js`). Aucun `React.lazy` n'a été nécessaire : les importateurs ont été supprimés |
| **C** | Couper la dernière lecture AppPos | PocketApp | **Fait le 10 septembre 2026** pour le menu : `MenuTreeEditor.tsx` lit PocketBase. Reste `AppPosSessionProvider` dans `main.tsx:6`, qui ouvre une session que plus rien ne consomme — à retirer pour que PocketApp soit **totalement indépendant à la prochaine release** |

État détaillé et archives :
[`frontend/modules/site/PocketSite-docs/README.md`](frontend/modules/site/PocketSite-docs/README.md).

### Mission terminée — AppStock derrière une couche unique

**Mission ouverte le 13 août 2026 — faire passer AppStock derrière une couche
d'accès aux données commune**, pour que ses écrans cessent de dépendre de la
provenance de ce qu'ils affichent : AppPos aujourd'hui, PocketBase à terme.
Quatre entités, `products`, `categories`, `brands`, `suppliers`.

**Point d'entrée :**
[`00-rituel-migration-appstock.md`](frontend/modules/stock/PocketStock-docs/00-rituel-migration-appstock.md).
Le §7 tient l'état ; le §6 quater dit ce qui a été branché et vérifié.

**État au 18 août 2026 — le module `stock` est sur PocketBase**, en lecture et
en écriture, sous `/stock/produits`, `/stock/marques`, `/stock/categories`,
`/stock/fournisseurs`. L'étape 3 (couche unique) et les fronts A et B du plan
sont faits : un seul écran catalogue, images comprises. Un test garde la règle
« une seule provenance » (`frontend/modules/stock/single-source.test.ts`).

**Au 19 août 2026, PocketApp n'écrit plus jamais dans AppPos**, et sa caisse
n'en dépend plus : catalogue, création de produit, vente, inventaire et
reclassement passent tous par PocketBase (fronts A à E du plan,
[`02-plan-source-unique.md`](frontend/modules/stock/PocketStock-docs/02-plan-source-unique.md)).
Les mouvements de stock ont un chemin unique,
`frontend/lib/queries/stock-adjust.ts`.

**Les fronts A à G sont faits.** Le rechargement par purge est gardé
(`backend/catalog/load/guard.go`), et l'inventaire physique lit son snapshot
dans PocketBase (`frontend/lib/queries/catalog-snapshot.ts`).

**Ce qui reste, et ce n'est plus du code** : l'historique d'inventaire est en
identifiants NeDB — sur 2465 entrées, 2370 se résolvent par `legacy_id` et
**95 ne désignent plus aucun produit** et s'affichent « produit absent du
catalogue » (`docs/DECISIONS.md`, 2026-08-19). Le pont `legacy_id` reste donc
nécessaire à la LECTURE tant que ces sessions se relisent.

**AppPos sort de la logique à la prochaine release** (`docs/DECISIONS.md`,
2026-08-13) : l'écriture dans PocketBase est ouverte, la caisse et l'inventaire
se raccordent en dernier, et les divergences NeDB ↔ PocketBase sont acceptées
d'ici là. Deux règles en découlent et ne bougent pas : **on n'écrit jamais dans
AppPos**, et **les identifiants des deux bases ne sont pas interchangeables** —
le pont est `legacy_id`, devenu « clé stable », que PocketApp génère (`pa_…`)
pour toute entité créée ici.

### Mission précédente — terminée

**Migrer le catalogue de NeDB vers PocketBase, tout en local.** Cible :
s'affranchir d'AppServe, PocketBase devient la source de vérité
(`docs/DECISIONS.md`, 2026-08-10). Aucune synchronisation de production dans
cette phase.

**Point d'entrée pour reprendre :**
[`11-rituel-reprise.md`](frontend/modules/site/PocketSite-docs/archive/11-rituel-reprise.md).
Les tickets T1 à T4 sont faits — schéma, lecture NeDB, normalisation,
chargement. L'état réel est au §9 de
[`10-plan-migration.md`](frontend/modules/site/PocketSite-docs/archive/10-plan-migration.md) ;
le modèle est arrêté (`docs/DECISIONS.md`).

En amont, dans l'ordre où ils ont été écrits : le rituel
[`08-rituel-migration-pocketbase.md`](frontend/modules/site/PocketSite-docs/archive/08-rituel-migration-pocketbase.md),
le modèle [`09-modele-cible.md`](frontend/modules/site/PocketSite-docs/09-modele-cible.md)
— dont le §9 confronte le modèle au schéma PocketBase réel —, et l'audit
préalable du flux AppPos ↔ WooCommerce
[`07-audit-flux-apppos.md`](frontend/modules/site/PocketSite-docs/07-audit-flux-apppos.md).

Sortir le menu de navigation de WordPress : **fait, en production
depuis le 10 août 2026.** Le menu est édité dans le module `site`, publié vers
`axemusique.shop` (point 4 ci-dessus), et servi en statique — le site ne lit
plus `/wp-json/wp/v2/menus`, l'appel a disparu de son bundle.

Historique des neuf tickets et état réel :
[`frontend/modules/site/PocketSite-docs/README.md`](frontend/modules/site/PocketSite-docs/README.md).

**La faille 3.1 est fermée** — les clés WooCommerce en clair dans le bundle
public du site. Indépendante de la refonte, elle lui était déclarée prioritaire
du premier jour sans jamais l'être dans les faits ; elle est tombée le
16 septembre 2026 avec la suppression des importateurs, constatée sur le bundle
en production.

## Attentes de travail

- Répondre en français.
- Ce dépôt est volumineux : partir d'un fichier nommé et suivre ses imports,
  plutôt que d'explorer librement.
- Distinguer ce qui est **lu dans le code** (donner le chemin et la ligne) de
  ce qui est **rapporté**. Ne pas présenter le second comme le premier.
- Perdre le fil vaut mieux que deviner : le dire.
