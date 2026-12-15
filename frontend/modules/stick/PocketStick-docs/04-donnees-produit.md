# Données produit : une seule UI pour lier un élément (29 septembre 2026)

Avant cette date, « lier un élément à une donnée produit » (`el.dataBinding`)
se faisait par six chemins, chacun avec sa liste de champs ou sans liste du
tout : Texte (toujours `name`), Tableau (5 champs), Propriétés (10 champs,
seulement sur un élément DÉJÀ lié), QR (`website_url`), code-barres
(`barcode`), Images (`product_image_src`) et le bouton Lier des Propriétés
(`product_image`). Le vendeur ne voyait nulle part ce qui était lié.

## Le registre : `labels/utils/champsProduit.js`

`CHAMPS_PRODUIT` : une clé canonique par donnée, son libellé, ses ALIAS et les
types d'élément qui savent la rendre — un QR n'encode que `website_url`, un
code-barres que `barcode` ou `sku`, une image que `product_image`, un texte
tout ce qui s'écrit.

- **Les clés des templates déjà enregistrés restent lues, jamais réécrites** :
  `product_image_src`, `image.src`, `image_src` sont des alias de
  `product_image`. Seul un geste du vendeur écrit une clé canonique. Une clé
  hors registre (template ancien) reste affichée sous son nom technique.
- `getProductField` (`dataBinding.js`) reste LA règle de résolution ; un test
  vérifie que chaque clé et chaque alias du registre y rendent une valeur.
- **Bug corrigé** : le panneau Images écrivait `product_image_src` mais ne
  reconnaissait une image liée que sur `product_image` — une photo liée
  depuis ce panneau n'y était jamais vue comme liée.

## Délier fige la valeur affichée

`miseAJourLiaison` : choisir « Valeur fixe » écrit, dans la propriété de valeur
du type (`text`, `qrValue`, `barcodeValue`, `src`), ce que l'élément affiche
POUR LE PRODUIT EN COURS, correction manuelle comprise. Avant, un texte délié
retombait sur sa valeur de création, et une image posée par le panneau Images
(`src: '{{product_image}}'`) restait liée par son gabarit après « Délier ».
Les `textOverrides` sont laissés en place (ignorés tant que l'élément n'est
pas lié, retrouvés s'il l'est de nouveau).

## Deux endroits, un seul composant

- **Propriétés** : le bloc « Donnée produit » (`components/LiaisonProduit.jsx`),
  le même pour texte, QR, code-barres et image — « Valeur fixe » puis les seuls
  champs compatibles. La fiche y affiche « Description », sans choix : elle est
  liée par sa `section`. Il remplace le sélecteur « Champ » et le bouton
  Lier/Délier de l'image.
- **Onglet « Données produit »** (`templates/DonneesProduitPanel.jsx`) : tous
  les éléments liés du document (`elementsLies`), leur champ et leur valeur
  pour le produit affiché ; un clic sélectionne l'élément et ouvre le même
  bloc. On y ajoute un texte lié champ par champ, la **photo du produit** et
  les **trois sections de la fiche**, regroupés, puis — voir plus bas — la
  galerie, le QR et le code-barres. Chaque création est écrite UNE fois
  (`utils/ajoutsProduit.js`) : deux copies divergeraient. Une photo ajoutée
  s'écrit désormais en clé canonique `product_image`.
- **Un seul endroit pour ajouter un élément lié** (même jour, après essai) :
  photo, QR vers la page du produit et sections de la fiche s'ajoutent depuis
  « Données produit » (`ajouterPhotoProduit`, `ajouterQRProduit`,
  `ajouterFiche`). L'onglet **Fiche produit** est supprimé ; l'onglet
  **Images** n'est plus qu'une bibliothèque statique (son mode « Images du
  produit » est retiré, avec l'ajout statique d'une image de galerie), puis
  fusionné avec **Upload** en un onglet **Médias** (`UploadTemplate`, qui
  portait déjà import, bibliothèque et suppression ; `ImageTemplates.jsx` est
  supprimé, avec ses « Formats recommandés », purement indicatifs) ;
  l'onglet **QR Code** n'ajoute qu'un QR à valeur fixe ; l'onglet **Texte**
  perd son interrupteur « Utiliser les données » (qui, ALLUMÉ par défaut
  avec un produit, liait au nom tout texte ajouté, quel que soit son style)
  et n'ajoute que des textes statiques. L'onglet
  **Code-barres** est supprimé aussi : ses cinq formats vivent dans
  « Données produit » (`FORMATS_CODE_BARRES`, `ajouterCodeBarres`), grisés
  quand le code-barres du produit ne s'y plie pas (`formatCompatible`). Au
  passage, l'ancien onglet jugeait le format sur le code-barres PUIS la
  référence, mais liait toujours `barcode` : un produit sans code-barres
  donnait un élément vide.
- **La galerie** : « Données produit » montre les photos de la galerie du
  produit affiché (`photosGalerie`, sans celle qui est déjà l'image
  principale) ; un clic ajoute une image LIÉE à `product_gallery_<rang>` — le
  même rang pour chaque produit, vide si un produit n'en a pas autant. Le
  bloc « Donnée produit » propose ces rangs pour une image. `getProductField`
  résout désormais ces clés : avant, seul l'export planche les connaissait
  (`gallerySrcAt`, supprimé) et l'écran rendait une image vide.
- **Calques** affichent le libellé (« Texte (Prix promo) »), plus la clé.
- **Le panneau « Tableau » est supprimé** : il ne faisait qu'ajouter des
  textes liés, ce que fait l'onglet « Données produit ».

**Orange = PocketStock** (`modules/stock/index.ts`, `text-orange-500`), d'où
viennent ces données — et SEULEMENT là où il porte une information : onglets
« Produits » et « Données produit », bloc
lié, champs. Texte, QR ou Images ne
sont pas orange : ils servent aussi au statique.

## Contenir : une photo de produit entière, quelles que soient ses proportions

Une image est un CADRE ; en **Remplir** (le comportement d'origine, `crop.js`)
elle le couvre, rognée depuis le coin haut-gauche de son recadrage. Le cadre
prenant les proportions de la photo du PREMIER produit, et le recadrage réglé
sur elle s'appliquant tel quel aux suivants, les autres produits n'affichaient
qu'un bout de leur photo.

`el.fit` (`utils/ajustementImage.js`) : absent ou `'cover'` = Remplir,
`'contain'` = **Contenir** — l'image entière, centrée (`rectContenu`), marges
vides. Le recadrage est ignoré et CONSERVÉ (repasser en Remplir le retrouve) ;
« Recadrer » et le double-clic sont désactivés (`startCrop` du store refuse).

- **Un seul dessin** : `sceneImage` (`imageForme.js`) reçoit `fit`, pour le
  canvas (`ImageNode`), l'export par clone (le clone emporte la `sceneFunc`)
  et l'export planche (`exportPdfSheet.js`). Masque, miroir, texture et ombre
  s'appliquent au cadre. Sur le canvas de sélection, le cadre entier reste
  cliquable, marges comprises.
- Le nœud reçoit un `crop` EXPLICITE sur l'image entière : un `crop` indéfini
  laisserait sur le nœud Konva le recadrage d'avant.
- Redimensionner une image contenue ne touche pas au recadrage
  (`KonvaCanvas`, `liveMedia.natural` nul).
- `crop.js` n'est PAS modifié : c'est une copie à l'identique de PocketStick.
- **Les nouvelles images naissent en Contenir** (Images, photo liée, Upload :
  `AJUSTEMENT_NOUVELLE_IMAGE`). Un élément existant sans `fit` reste en
  Remplir : aucun template ne change d'aspect à l'ouverture. Pour une photo
  liée d'un template ancien, passer une fois en Contenir à la main.

Gardiens : `champsProduit.test.js`, `ajustementImage.test.js`.

## Images de PocketStock (3 octobre 2026)

Deux champs liables de plus, pour une image : `brand_image` (« Logo de la
marque ») et `category_image` (« Image de la catégorie »). Ils suivent le
produit affiché comme la photo ; vides pour un produit (marque sans logo,
aucune catégorie avec image), l'élément ne dessine rien — à l'écran et dans
l'export, par le même `getProductField`.

- Un produit est rangé dans PLUSIEURS catégories : on prend la première de la
  fiche qui porte une image (`imageCategorieDuProduit`,
  `lib/images-catalogue.ts`).
- La projection (`produit-adapte.ts`) pose `brand_ref.image` et
  `category_image` ; le contexte (`useContexteAffiche`) reçoit les deux tables
  id → URL, tirées des requêtes vivantes `brands` et `categories`.
- Le **logo de l'entreprise** (`companies.logo`) ne dépend d'aucun produit :
  c'est une image FIXE (`ajouterImageFixe`), proposée dans la carte « Médias ».
- L'onglet Médias a un sous-onglet **PocketStock**
  (`BibliothequeCatalogue.jsx`) : entreprise, marques, catégories, avec
  recherche (casse et accents pliés) — images fixes. Rien n'est copié dans le
  poste : les URL sont celles de PocketBase.
- Un logo se pose au tiers de la taille d'une photo.

Gardien : `lib/images-catalogue.test.ts`.

## Produits épinglés : deux produits sur une page (6 octobre 2026)

Une page affichait les données d'UN produit, celui de sa ligne de tirage. Pour
une affiche de pack, il fallait mettre les deux produits au tirage puis délier
les champs à la main — et il restait une page en trop, puisque chaque ligne du
tirage est une page (`03-tirage.md`).

**Un élément peut nommer SON produit : `el.produitId`** (id PocketBase).

- **Absent** — tous les templates d'avant, IndexedDB et `.json` : l'élément
  suit le produit de la page, exactement comme avant. Rien n'est réécrit.
- **Présent** : l'élément suit ce produit-là, quelle que soit la page. Le
  produit est ÉPINGLÉ : il n'entre PAS au tirage, donc aucune page n'est
  ajoutée. Un pack tient sur un tirage « Sans produit × 1 », ou avec A au
  tirage et B épinglé.

### Un seul chemin de résolution

`produitDe(el, produitPage, produitsParId)` (`utils/dataBinding.js`) répond à
« quel produit ? » et ne lit AUCUNE valeur ; son résultat est passé tel quel à
`resolvePropForElement` / `getProductField`, inchangés. Tous les lecteurs
passent par elle : le canvas (`KonvaCanvas.jsx`, fiche et recadrage compris),
la correction manuelle d'un texte (`TextNode`, `ReglagesCommuns` — la
correction reste rangée sous l'id du produit, donc celui de l'élément),
l'export planche et la bande (`utils/elementsPourProduit.js`), « Composer par
IA » (`lib/composer.ts`), les aperçus des panneaux.

**Introuvable ne veut jamais dire « celui de la page »** : un produit épinglé
absent du cache rend `null`, et l'élément ne dessine rien. Retomber sur le
produit de la page imprimerait le prix de l'un sous la photo de l'autre.

Promo, période de promo et tout ce que porte `ProduitAffiche` : un produit
épinglé passe par la même projection (`versProduitAffiche`,
`lib/produit-adapte.ts`), donc par `prixPromoActif`. Rien n'est recopié. Le
Stock B n'est pas un champ de l'éditeur, épinglé ou non.

### Où vivent ces produits

Nulle part à part : la liste se DÉDUIT de `elements` (`idsEpingles`,
`champsProduit.js`). Elle est donc dans l'historique (Ctrl+Z) et dans le
template sans que le format de l'un ou de l'autre change. `idsSuivis`
(`useLabelStore.js`) = le tirage + les épinglés + la cible de l'onglet ; c'est
ce que relit la synchro (`use-synchro-produits-affiche.ts`) et ce que le cache
`produitsParId` garde. Retirer un produit du tirage ne le sort pas du cache
s'il est épinglé (`avecEpingles`).

Un template de pack enregistré garde les ids de ses produits : rouvert, il
montre les mêmes produits **aux prix du jour** (décision du propriétaire).

### Dans l'écran

- **Onglet « Infos produit »** : en tête, `components/ChoixProduit.jsx` —
  « Produit de la page », les produits déjà épinglés, « Autre produit… » (le
  sélecteur du catalogue, sans ajout au tirage). Le choix est `produitCible`
  du store ; tout ce qu'on ajoute ensuite le porte (`cibleAjout`,
  `utils/ajoutsProduit.js`). C'est toujours le SEUL endroit où un élément lié
  s'ajoute.
- **Un produit du TIRAGE n'est jamais une cible d'épingle** (15 décembre
  2026). L'en-tête le proposait à côté de « Produit de la page · X » ; le
  choisir épinglait tous les ajouts suivants, ce choix restait actif d'une
  page à l'autre, et le logo de marque (ou l'image de catégorie, ou le prix)
  de ce produit s'imprimait sur TOUTES les autres pages — signalé par le
  propriétaire. La règle est unique, `cibleEpinglee` (`useLabelStore.js`),
  lue par `cibleAjout` et par le panneau : un produit du tirage, choisi par
  « Autre produit… » ou mis au tirage APRÈS avoir été choisi, vaut « le
  produit de la page ». L'en-tête ne liste plus le tirage (`sansTirage`) ; le
  bloc « Lié à » d'un élément, geste explicite sur UN élément, le propose
  toujours. Gardien : `utils/imagesLiees.test.js` (logo et image de catégorie
  par page et par case de planche, produit du tirage non épinglé, pack
  inchangé).
- **« Remplacer ce produit par… »** (même liste, quand un produit épinglé est
  choisi) : tous ses éléments passent à l'autre produit, en un pas d'historique
  (`remplacerProduitEpingle`). C'est ainsi qu'un modèle de pack se réutilise.
- **Bloc « Lié à »** (`LiaisonProduit.jsx`) : sous le champ, le même choix,
  pour l'élément sélectionné. Délier retire aussi l'épingle. La liste « Sur
  l'affiche » nomme le produit de chaque élément épinglé.

### En planche

Autorisée, avec une règle : **un élément épinglé est le même dans toutes les
cases ; un élément sans épingle suit le produit de la case.** Le cache d'images
par produit de case reste juste. `elementsPourProduit` résout désormais les
éléments épinglés même dans une case SANS produit (avant, une case sans produit
rendait le modèle tel quel — c'est toujours vrai pour un élément sans épingle).

### Si un produit est retiré

- **Du tirage** : rien ne change pour les éléments épinglés.
- **Supprimé du catalogue** : sa dernière valeur connue reste affichée et le
  bandeau de `LabelPage` le signale. « Les retirer » ne retire que du tirage :
  un produit épinglé se remplace depuis « Infos produit », on ne touche pas au
  dessin.
- **Template rouvert dont le produit n'existe plus** : aucun cache, l'élément
  ne dessine rien ; il est listé « produit introuvable » et se remplace.

### Ce qui n'a pas changé

Détourer, « Modifier par IA » et « Refaire » refusent toujours une image liée
(`el.dataBinding`), épinglée ou non. `estVivant` (embellir) n'a pas eu à
changer : un élément épinglé est lié, donc vivant. Le style copié n'emporte pas
le produit (`HORS_STYLE`).

Gardiens : `utils/elementsPourProduit.test.js` (ancien template inchangé, deux
produits résolus chacun, export = écran, règle de planche, produit
introuvable) et `store/produits-epingles.test.js` (aucune page en plus, cache,
produit disparu, remplacement en un pas).

## Une image sur la page d'UN produit (15 décembre 2026)

Demande du propriétaire : pouvoir poser des images contextuelles (photo
d'ambiance, pastille) propres à un produit. Une affiche est un modèle partagé
par tout le tirage — chaque élément est sur chaque page —, d'où un champ :
**`el.seulementPour`**, l'id du produit dont la page porte l'élément.

- **Absent** — tous les templates d'avant — : l'élément est sur toutes les
  pages. Rien n'est réécrit.
- **Présent** : l'élément n'est dessiné que sur la page, ou la case de
  planche, de ce produit. Ailleurs, et dans une case sans produit, il
  n'existe pas : ni dessiné, ni aimanté, ni attrapé par le lasso.
- **Ce n'est pas une épingle.** `el.produitId` dit DE QUEL produit un élément
  lié parle (`produitDe`) ; `seulementPour` dit SUR QUELLE page il se trouve.
  Les deux se combinent sans se toucher.

Une seule règle, `surLaPage` (`utils/surLaPage.js`), lue par le canvas
(`KonvaCanvas.jsx`) et par `elementsPourProduit` (export planche, export
« page » d'un tirage, bande d'aperçu), qui rend l'élément `visible: false`
dans les autres cases. L'export de la seule page affichée clone le canvas et
la suit donc d'office.

- **Le geste** : l'interrupteur « Seulement sur la page de X » du noyau d'une
  image (`ReglagesImage.jsx`, `SeulementSurCettePage`), X étant le produit
  affiché ; désactivé sans produit sur la page. Il passe par `maj`, donc par
  toute la sélection d'images, en un pas d'historique. Pour une image propre à
  chaque produit : la poser sur la page de A, activer ; aller sur B, en poser
  une autre, activer.
- **Les calques** la marquent (signet bleu, nom du produit au survol) et la
  choisir mène à la page de son produit (`LayersPanel.jsx`).
- Elle ne part pas avec la **copie de style** (`HORS_STYLE`). Un produit
  retiré du tirage emporte ses images d'une seule page hors de toute page,
  sans les effacer : elles restent dans les calques.

Gardien : `utils/surLaPage.test.js`.

