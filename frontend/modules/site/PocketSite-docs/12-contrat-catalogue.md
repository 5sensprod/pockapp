# Contrat d'export du catalogue vers la base SQL Axemusique

**Écrit le 11 août 2026.** Fixe la forme de ce que PocketApp envoie au serveur
mutualisé et de ce que celui-ci répond. **Ce fichier fait autorité** : toute
divergence du PHP ou du Go avec ce qui est écrit ici est un bogue du PHP ou du
Go.

Il remplace WooCommerce comme destination du catalogue. Aucune référence à Woo
n'y figure, et il ne doit pas en apparaître : la direction du 11 août 2026 les
a déclarées mortes.

---

## 1. L'identité — le point à ne pas rater

**La clé d'une entité est `legacy_id`, jamais l'identifiant PocketBase.**

Le catalogue PocketBase est une projection rechargée **par purge** :
`catalog-import -load` efface les collections et les réécrit. Les identifiants
PocketBase sont donc **régénérés à chaque chargement** — s'en servir comme clé
distante créerait, au premier rechargement, 2562 produits en double dans la base
SQL sans qu'aucune erreur ne soit levée.

`legacy_id` est l'identifiant NeDB d'origine, porté par le schéma
(`backend/migrations/catalog_v2.go:226`). Il survit aux rechargements, et il
survivra au passage à l'import par l'API AppPos, qui expose les mêmes
identifiants.

**Conséquence pour le serveur :** `legacy_id` est la clé primaire côté SQL, et
l'écriture est un **upsert**, jamais un insert.

## 2. Le sens de circulation

Deux opérations, et deux seulement :

| | Sens | Objet |
|---|---|---|
| **inventaire** | PocketApp ← serveur | ce que la base SQL contient déjà |
| **export** | PocketApp → serveur | pousser un lot d'entités |

**Le serveur ne décide de rien.** Il ne calcule pas ce qui est publiable, il
n'interprète pas `status`, il n'invente pas de catégorie. La règle de mise en
ligne est appliquée dans PocketApp (`frontend/modules/site/lib/online-catalog.ts`) ;
le serveur reçoit un résultat, pas une question.

**Rien n'est jamais supprimé côté SQL par l'export.** Un produit retiré du site
devra faire l'objet d'une opération de retrait explicite, qui n'existe pas
encore — la concevoir avant d'en avoir besoin serait deviner. En attendant, un
produit dépublié **reste** dans la base SQL : c'est un manque connu, pas un
oubli.

## 3. L'inventaire

`GET …/products-sync.php?action=inventory`, en-tête `X-API-Key`.

```json
{
  "ok": true,
  "contractVersion": 1,
  "counts": { "products": 2431, "categories": 180, "brands": 217 },
  "products":   { "<legacy_id>": "<checksum>", … },
  "categories": { "<legacy_id>": "<checksum>", … },
  "brands":     { "<legacy_id>": "<checksum>", … }
}
```

Le `checksum` est celui qui avait été **reçu** au dernier export, réémis tel
quel. Le serveur ne le recalcule pas : il n'a pas à connaître la règle de
calcul, et deux implémentations d'un même hachage finiraient par diverger.

C'est ce document qui permet à l'interface de distinguer **trois** états, et
c'est tout ce qu'elle sait :

| État | Condition |
|---|---|
| **absent** | `legacy_id` inconnu de l'inventaire → grisé, seule action possible : exporter |
| **modifié** | présent, checksum différent |
| **à jour** | présent, checksum identique |

## 4. L'export

`POST …/products-sync.php`, en-tête `X-API-Key`, corps :

```json
{
  "contractVersion": 1,
  "exportedAt": "2026-08-11T15:04:05Z",
  "products":   [ { … } ],
  "categories": [ { … } ],
  "brands":     [ { … } ]
}
```

Les trois tableaux sont **facultatifs** ; un lot ne portant que des produits est
valide. L'ordre entre eux n'a pas d'importance : les relations sont portées par
`legacy_id` et non par des clés étrangères contraintes — une catégorie peut
arriver après le produit qui la cite.

### 4.1 Produit

| Champ | Type | Obligatoire | Note |
|---|---|---|---|
| `legacy_id` | chaîne non vide | oui | la clé |
| `checksum` | chaîne non vide | oui | calculé par PocketApp, stocké tel quel |
| `name` | chaîne non vide | oui | le libellé de la caisse |
| `site_title` | chaîne ou `null` | oui | le titre affiché sur le site, quand il diffère |
| `sku` | chaîne ou `null` | oui | |
| `slug` | chaîne ou `null` | oui | **figé au premier envoi**, voir §4.5 |
| `description` | chaîne ou `null` | oui | |
| `price_ttc` | nombre | oui | **TTC**, l'unité est dans le nom |
| `tax_rate` | nombre | oui | |
| `stock` | entier | oui | |
| `status` | `"published"` ou `"draft"` | oui | l'intention, recopiée telle quelle — voir ci-dessous |
| `sale_state` | `""`, `"sale"` ou `"promo"` | oui | l'opération commerciale — **`""` VEUT DIRE « normal »**, voir §4.1 bis |
| `commercial_state` | `"used"` ou `"rental"` | **non** | ce que l'objet EST — **clé absente = neuf**, voir §4.1 sexies |
| `promo_price_ttc` | nombre > 0 | **non** | prix promo TTC — **clé absente = aucun**, voir §4.1 ter |
| `promo_start` | `"AAAA-MM-JJ"` | **non** | premier jour de la promo, inclus |
| `promo_end` | `"AAAA-MM-JJ"` | **non** | dernier jour de la promo, inclus |
| `stock_b` | entier > 0 | **non** | unités Stock B — clé absente = 0 |
| `stock_b_price_ttc` | nombre > 0 | **non** | prix TTC d'une unité Stock B |
| `web_links` | tableau d'objets | **non** | liens et vidéos de la fiche, **dans l'ordre** — voir §4.1 quater |
| `featured` | `true` | **non** | le produit est en vitrine — **jamais envoyé à `false`**, voir §4.1 quinquies |
| `featured_label` | chaîne, 40 caractères au plus | **non** | le texte de la pastille — clé absente = **le défaut du site** |
| `availability_label` | chaîne, 60 caractères au plus | **non** | ce que le site dit quand le stock est à zéro — clé absente = **le défaut du site** (« Réappro »), voir §4.1 septies |
| `brand` | chaîne ou `null` | oui | `legacy_id` de la marque |
| `categories` | tableau de chaînes | oui | `legacy_id`, peut être vide |

**`status` n'admet que `published` et `draft`, et le serveur n'en interprète
aucun** — il écrit ce qu'il reçoit, conformément à §2. C'est `catalog.php` qui,
à la LECTURE, ne sert que `published` : envoyer `draft`, c'est donc retirer la
page du site.

**Révisé le 21 août 2026.** Jusque-là seul `published` était admis, et le
retrait « n'existait pas encore » : une fiche repassée en brouillon dans
PocketApp disparaissait de l'écran d'export — `usePublishedProducts` la
filtrait — pendant que sa ligne SQL gardait `published`. Le site continuait de
la servir, et aucun chemin ne pouvait la corriger. Constaté sur une guitare
Iberia C5 : « 2564 sur le site, 2563 à jour, 0 à envoyer ».

**Dépublier n'efface rien.** La ligne reste, avec son `first_seen_at`, ses
images et ses rattachements de catégories ; le `checksum` reçu est stocké comme
pour tout autre envoi. Republier la fiche la remet en ligne telle quelle. Le
contrat n'a toujours AUCUNE opération de suppression, et n'en veut pas.

Côté PocketApp, `status` entre dans le checksum (§4.4) — c'est ce qui rend le
retrait visible : la fiche passe `modified`, part, et redevient `synced`.

#### 4.1 bis. `sale_state` — l'opération commerciale (27 août 2026)

**Trois valeurs, et trois seulement :** `""` (normal, plein tarif), `"sale"`
(soldé), `"promo"` (en promotion). Le champ est **obligatoire dans le corps** et
**toujours présent** ; c'est sa VALEUR qui peut être vide.

**`""` n'est pas une absence de donnée, c'est l'état ordinaire** — et c'est
celui de la quasi-totalité du catalogue. Le serveur écrit ce qu'il reçoit, sans
l'interpréter : il ne doit ni le convertir en `NULL` porteur de sens, ni le
refuser, ni deviner une valeur par défaut différente.

**Il ne dit RIEN de la publication.** `status` reste la seule autorité sur ce
que `catalog.php` sert (§4.1). Un produit soldé et dépublié part en `draft` et
disparaît du site comme un autre ; un produit `""` reste en ligne. Croiser les
deux ferait disparaître des pages sans que rien ne le dise.

**Il ne porte AUCUN prix.** `price_ttc` reste le prix de vente, tel qu'il doit
être encaissé. `sale_state` est une ÉTIQUETTE d'état, destinée à l'affichage
(un bandeau, une pastille). Une remise chiffrée — montant, pourcentage, dates de
campagne — serait d'autres champs : ils sont arrivés le 11 septembre 2026, §4.1 ter.

**Il est INDÉPENDANT de l'état commercial du produit.** PocketApp porte aussi
`commercial_state` (`used` / `rental`, vide = neuf), qui dit ce que l'objet EST.
**Ce champ-là voyage depuis le 15 septembre 2026** — il ne le faisait pas
jusque-là, et ce paragraphe disait l'inverse ; voir §4.1 sexies. Les deux se cumulent
librement côté caisse — une occasion peut être soldée — et c'est précisément
pourquoi ce sont deux champs et non deux valeurs d'un même select
(`docs/DECISIONS.md`, 2026-08-27).

**Il entre dans le checksum** (§4.4), comme `status` : solder une fiche la fait
passer `modified`, l'envoi la porte, l'empreinte stockée la rend `synced`.

⚠️ **Le prix de son arrivée, payé une fois et sciemment.** Le checksum
sérialise TOUTES les clés du corps : ajouter celle-ci a changé l'empreinte de
**chaque** produit. **Les 2412 fiches publiées sont repassées « modifiées » et
ont été ré-exportées en une fois**, le 27 août 2026, sur décision du
propriétaire. Ce n'est pas un défaut à corriger : retirer la clé pour « réparer »
repaierait exactement le même coût. Même mécanique que la note sur `site_title`
dans `catalog-export.ts`.

#### 4.1 ter. Prix promo, période et Stock B (11 septembre 2026)

**Cinq clés facultatives** : `promo_price_ttc`, `promo_start`, `promo_end`,
`stock_b`, `stock_b_price_ttc`.

**Elles sont ABSENTES quand elles ne portent rien**, et ce n'est pas une
économie d'octets. Le checksum sérialise toutes les clés du corps (§4.4) :
ajouter une clé à `null` pour tout le monde changerait l'empreinte des 2412
fiches publiées, qui repasseraient « modifiées » — le coût déjà payé deux fois
(§4.1 bis, `site_title`). Absente, la clé laisse intacte l'empreinte d'un produit
sans promo ni Stock B ; seules les fiches concernées changent.

**Côté serveur, absence veut dire « aucun »** : NULL (0 pour `stock_b`) est
écrit, y compris sur une ligne existante. C'est ainsi qu'une promo retirée dans
PocketApp disparaît du site.

**Les dates sont des JOURS**, `"AAAA-MM-JJ"`, bornes incluses, jugés à **Paris**.
Une date qui n'est pas un jour réel, ou une fin antérieure au début, **refuse
l'entité** (§5). Le serveur ne décide pas si la promo est en cours : il écrit.

**`catalog.php` décide à la lecture, au jour de Paris**, sans attendre
d'export — une promo finie quitte le site à sa date, même si PocketApp n'a rien
renvoyé. La règle est dans `server/lib/promo.php`, copie de
`frontend/lib/pricing/promo-price.ts` et de `backend/promo/jour.go`, avec les
mêmes cas de test (`server/tests/promo-test.php`).

**Ce que PocketApp envoie n'est pas filtré** : un prix promo saisi sur une fiche
au plein tarif part tel quel. C'est la lecture qui applique les quatre
conditions — opération `sale` ou `promo`, prix promo > 0, inférieur à
`price_ttc`, jour dans la période.

#### 4.1 quater. Les liens de la fiche (15 septembre 2026)

**Une clé facultative de plus** : `web_links`, un tableau d'objets
`{ kind, url, label }` :

| Champ | Type | Note |
|---|---|---|
| `kind` | `"link"` ou `"video"` | `video` = une vidéo YouTube, intégrée par le site |
| `url` | chaîne en **`https`** | pour une vidéo, l'hôte doit être YouTube |
| `label` | chaîne, 120 caractères au plus | peut être vide : le site retombe sur le domaine |

**L'ORDRE DU TABLEAU EST L'ORDRE D'AFFICHAGE** sur le site — c'est une donnée,
saisie par le vendeur, au même titre que l'ordre de la galerie d'images. Le
serveur ne retrie rien, le site non plus. Vingt liens au plus.

**Même règle d'absence que le §4.1 ter** : la clé ne part que lorsqu'il y a au
moins un lien, et son absence écrit NULL — c'est ainsi qu'on retire un lien.
L'empreinte d'une fiche sans lien est donc inchangée, et les 2412 produits
publiés ne repassent pas « modifiés ».

**Les entrées invalides sont ÉCARTÉES, l'entité n'est PAS refusée.** C'est
l'inverse du choix fait pour les dates de promo, et pour une raison précise :
une date invalide écrite désactiverait la promo sans que rien ne le dise, alors
qu'un lien manquant se voit. Un lien tordu sur douze ne doit pas retenir un
produit hors ligne.

**Le serveur revalide ce que PocketApp a déjà validé** — `https` obligatoire,
hôte YouTube contrôlé pour une vidéo (`server/lib/web-links.php`, mêmes cas que
`frontend/lib/catalog/web-links.ts`). Ces adresses finissent dans des `href` et
dans une iframe du site, et un poste sur un vieux build n'est pas une
hypothèse théorique. La colonne étant un `TEXT`, la **relecture** revalide elle
aussi.

**L'identifiant d'une vidéo n'est ni stocké, ni calculé par le serveur.** Il se
dérive de l'URL, au seul endroit qui l'affiche : le bundle du site
(`AxeProductLinks.jsx`). Le stocker en ferait une troisième copie à tenir
d'accord avec les deux autres.

**À la lecture, `catalog.php` rend `links` sur la SEULE action `product`**,
comme `gallery` et pour la même raison : aucune grille n'affiche de liens. Il
est alors toujours présent, éventuellement vide.

Colonne : `server/sql/web-links.sql`. Schéma PocketBase :
`backend/migrations/add_web_links_to_products.go`.

#### 4.1 sexies. L'état commercial (15 septembre 2026)

**Une clé facultative de plus** : `commercial_state`, qui vaut `"used"`
(occasion) ou `"rental"` (location). Vide — donc **neuf** — la clé ne part pas.

**C'est ce que l'objet EST**, quand `sale_state` dit l'OPÉRATION en cours
dessus. Les deux se cumulent : une guitare d'occasion soldée est un cas
ordinaire en magasin, et sa carte porte alors ses deux pastilles. C'est
précisément pourquoi ce sont deux champs et non deux valeurs d'un même select,
qui est mono-valeur (`backend/migrations/add_sale_state_to_products.go`).

Les deux ne vivent pas au même rythme non plus : ce que l'objet EST ne change
qu'une fois — on le reprend d'occasion —, l'opération commerciale se pose et se
retire par campagnes.

**⚠️ Il était HORS CONTRAT jusqu'à cette date, et délibérément.** PocketApp le
porte depuis le 24 août 2026, mais il ne voyageait pas, et un test
(`catalog-fields.test.ts`) INTERDISAIT explicitement de l'ajouter à la liste des
champs exportés sans ouvrir ce contrat d'abord. Le contrat est ouvert ici, sur
décision du propriétaire : les pastilles « Occasion » et « Location » sont
attendues sur le site, au même titre que celles des soldes. Le test a été
inversé, sa justification avec.

**La clé est FACULTATIVE, et c'est tout l'écart avec `sale_state`.** Celui-ci
part TOUJOURS, chaîne vide comprise, et son arrivée a fait repasser les 2412
fiches publiées « modifiées » d'un coup le 27 août 2026 — un coût assumé une
fois. Il n'y a aucune raison de le repayer : une clé qui ne part que lorsqu'elle
vaut laisse intacte l'empreinte d'un produit neuf. Côté serveur, la clé absente
écrit `''` : repasser une occasion en neuf part sans clé, et la pastille
disparaît.

**Il ne dit rien de la publication, ni d'un prix.** `status` reste seul juge de
ce qui part, `price_ttc` reste le prix de vente. Et **il n'a pas de période** :
contrairement à la promo, ce que l'objet EST n'expire pas — le serveur ne date
rien, il n'y a aucun « hors période » à traiter.

**À la lecture, `catalog.php` le rend sur les QUATRE actions**, tel qu'il est en
base, chaîne vide incluse — comme `sale_state`, et pour la même raison : une
pastille « Occasion » a tout son sens dans une grille.

Colonne : `server/sql/commercial-state.sql`. Schéma PocketBase :
`backend/migrations/add_commercial_state_to_products.go`.

#### 4.1 quinquies. Le produit mis en avant (15 septembre 2026)

**Deux clés facultatives de plus** : `featured`, la pastille de vitrine, et
`featured_label`, son texte — libre, écrit par le magasin : « Coup de cœur »,
« Spécial rentrée 2026 », « Notre sélection », « À découvrir ».

**C'est un TROISIÈME AXE**, indépendant de `sale_state` comme de
`commercial_state`. Une guitare d'occasion soldée peut être un coup de cœur —
c'est même le cas qu'on met en vitrine —, et une carte porte alors ses deux
pastilles. Verser « mis en avant » dans le select des opérations commerciales,
qui est mono-valeur, rendrait ce cas inexprimable : il faudrait choisir entre
« Soldes » et « Coup de cœur ».

**`featured` n'est JAMAIS envoyé à `false`.** Comme les six clés facultatives
ci-dessus : l'envoyer partout changerait l'empreinte des 2412 fiches publiées
d'un coup, et elles repartiraient en entier. Clé absente = pas en vitrine ;
c'est ainsi qu'on retire une mise en avant.

**Un libellé vide ne veut PAS dire « pas de pastille »** — il veut dire « le
libellé par défaut du site ». Seul `featured` décide de l'affichage. Une fiche
cochée sans texte envoie donc `featured` seul, et c'est le cas normal.

**Le défaut lui-même ne s'écrit nulle part dans cette chaîne** : ni dans
PocketBase, ni dans le corps d'export, ni dans `products-sync.php`, ni dans
`catalog.php`. Il se décide au SEUL endroit qui l'affiche, le bundle du site
(`AxeFeaturedBadge.jsx`) — même raisonnement que l'identifiant d'une vidéo
YouTube (§4.1 quater). L'écrire en base ferait 3000 fiches portant un texte que
personne n'a choisi, et le changer un jour demanderait de toutes les réécrire.

**Le libellé est revalidé, et il est COUPÉ, jamais refusé** — 40 caractères,
sauts de ligne et suites d'espaces réduits à une espace
(`server/lib/featured.php`, mêmes cas que `frontend/lib/catalog/featured.ts`).
Un texte trop long est une maladresse de saisie, pas une donnée dangereuse : il
ne doit pas retenir un produit hors ligne. Le serveur n'échappe RIEN pour le
HTML — le bundle React échappe le texte qu'il rend, et un
`htmlspecialchars` ici afficherait `Coup de c&oelig;ur` en toutes lettres.

**Rien n'est croisé avec `status`** : une fiche mise en avant et dépubliée part
en `draft` et n'a simplement pas de page.

**À la lecture, `catalog.php` rend `featured` sur les QUATRE actions** —
`category`, `product`, `search`, `latest` —, contrairement à `gallery` et à
`links` : une pastille a tout son sens dans une grille, c'est même là qu'on
l'attend. Sa forme est `null`, ou `{ "label": … }` où `label` peut lui-même
être `null`. Un objet et non une chaîne, pour la même raison que `promo` et
`stock_b` en sont : une clé de plus (couleur, icône) n'y casserait aucun
consommateur, alors que changer une chaîne en objet les casse tous.

Colonnes : `server/sql/featured.sql`. Schéma PocketBase :
`backend/migrations/add_featured_to_products.go`.

#### 4.1 septies. Le message de disponibilité (24 septembre 2026)

**Une clé facultative de plus** : `availability_label`, le texte que le site
affiche à la place de « Réappro » quand le stock neuf est à zéro — libre, écrit
par le magasin : « Sur commande », « Livraison prochaine », « Retour en
octobre », « Sur rendez-vous ». Elle remplace l'usage annoncé de `manage_stock`,
qui n'a jamais eu de lecteur (`docs/DECISIONS.md`, 2026-09-24).

**Un seul champ, et rien à cocher** — contrairement à §4.1 quinquies. Le message
n'a de sens que stock à zéro, et c'est le SERVEUR qui juge ce moment.

**Absente quand elle est vide**, comme les clés facultatives précédentes :
l'envoyer partout, même à `null`, changerait l'empreinte des 2412 fiches
publiées d'un coup. Côté serveur, la clé absente écrit `NULL` : c'est ainsi
qu'on retire un message.

**Un message vide ne veut PAS dire « pas de message »** — il veut dire « le
défaut du site ». Ce défaut (« Réappro ») ne s'écrit nulle part dans cette
chaîne : ni dans PocketBase, ni dans le corps d'export, ni dans
`products-sync.php`, ni dans `catalog.php`. Il se décide au seul endroit qui
l'affiche, le bundle du site (`utils/axeAvailability.js`).

**Elle part quel que soit le stock.** L'export ne juge pas « stock à zéro » :
lier l'empreinte du message au stock la ferait bouger à chaque vente. Le
magasin peut donc écrire « Sur commande » sur une fiche à 12 unités, et n'a pas à
le retirer quand le stock revient.

**Revalidée, COUPÉE et jamais refusée** — 60 caractères, sauts de ligne et
suites d'espaces réduits à une espace (`server/lib/availability.php`, mêmes cas
que `frontend/lib/catalog/availability.ts`). Le serveur n'échappe RIEN pour le
HTML : le bundle React échappe le texte qu'il rend.

**À la lecture, `catalog.php` rend `availability` sur les QUATRE actions**, sous
la forme `null` ou `{ "label": … }`, et **seulement quand le stock NEUF est nul
ou négatif** — un stock négatif est ordinaire en caisse. `null` dit donc deux
choses, qui appellent le même affichage : le produit est en stock, ou rien n'a
été écrit. Le Stock B ne compte pas. Un objet et non une chaîne, pour la même
raison que `promo`, `stock_b` et `featured`.

Colonne : `server/sql/availability.sql`, **à passer avant de déposer**
`products-sync.php` et `catalog.php`, qui incluent en outre
`server/lib/availability.php`. Schéma PocketBase :
`backend/migrations/add_availability_to_products.go`.

### 4.2 Catégorie

`legacy_id`, `checksum`, `name`, `slug`, `description`, `parent` (`legacy_id` ou
`null`), `is_featured` (booléen).

### 4.3 Marque

`legacy_id`, `checksum`, `name`, `slug`, `description`.

### 4.4 Le checksum

SHA-1 de la représentation JSON de l'entité **privée de son propre `checksum`**,
clés triées. Calculé par PocketApp, opaque pour le serveur.

Il ne sert qu'à répondre à une question : *cette entité a-t-elle changé depuis
son dernier export ?* Il n'a aucune valeur de sécurité.

### 4.5 Le slug est figé au premier envoi

**Le serveur ne remplace jamais un slug déjà en base.** Décision du 11 août
2026 (`docs/DECISIONS.md`) : une URL publiée vit dans les favoris et dans
l'index des moteurs ; la recalculer parce que le nom a changé casserait
silencieusement des liens qu'on ne contrôle pas.

Le serveur est le **seul** à pouvoir tenir cette règle : PocketApp recharge son
catalogue par purge et ne sait pas ce qui est déjà en ligne. Vaut pour les
produits, les catégories et les marques.

Conséquence pour le producteur : envoyer un slug différent de celui en place
n'a **aucun effet** et ne produit aucun refus. Renommer une URL sera une
opération explicite, qui n'existe pas encore.

## 5. La réponse à un export

```json
{
  "ok": true,
  "contractVersion": 1,
  "received":  { "products": 100, "categories": 0, "brands": 0 },
  "written":   { "products": 100, "categories": 0, "brands": 0 },
  "rejected":  [ { "kind": "product", "legacy_id": "…", "reason": "…" } ],
  "receivedAt": "2026-08-11T15:04:07Z"
}
```

**Une entité refusée n'annule pas le lot.** Les autres sont écrites, et le refus
est nommé. Un lot dont *toutes* les entités sont refusées répond quand même
`200` avec `ok: true` et un `rejected` plein : le transport a fonctionné, c'est
la donnée qui est en cause, et confondre les deux fait chercher au mauvais
endroit.

En revanche, une enveloppe invalide — `contractVersion` inconnue, JSON illisible,
clé absente — est un **422** ou un **401**, sans rien écrire.

## 6. Les limites du mutualisé, qui dictent le découpage

L'hébergement est un mutualisé PHP/MySQL : aucun processus persistant, et des
limites de taille et de durée qu'on ne contrôle pas.

- **Le lot est plafonné à 200 entités et 1 Mio.** Au-delà, l'export est découpé
  côté PocketApp. 2562 produits font donc une quinzaine d'allers-retours, pas un.
- **Chaque lot est indépendant.** Il n'y a pas de transaction couvrant l'export
  entier : un lot qui échoue laisse les précédents écrits. C'est assumé —
  l'opération est idempotente, on rejoue.
- **L'idempotence est la propriété qui rend tout cela sûr.** Réexporter le même
  lot deux fois produit exactement le même état.

## 6 bis. La lecture publique par le site — `catalog.php`

Ce contrat décrit l'ÉCRITURE (PocketApp → serveur). La lecture, elle, est
assurée par `server/api/catalog.php`, **sans aucune clé** : son consommateur
est un bundle public, où un secret serait lisible de tous
(`docs/DECISIONS.md`, 11 août 2026).

| Action | Rend |
|---|---|
| `?action=categories` | toutes les catégories portant au moins un produit, avec `description`, `is_featured` et l'URL complète de l'`image` éventuelle |
| `?action=featured-categories` | toutes les catégories marquées `is_featured`, y compris les rayons parents sans produit directement rattaché, avec leur image éventuelle |
| `?action=category&slug=…` | la catégorie, ses **ancêtres**, ses enfants, ses produits paginés |
| `?action=product&slug=…` | le produit et les catégories auxquelles il appartient |
| `?action=search&q=…` | les produits publiés dont le nom, la référence ou le slug contient `q` |
| `?action=brands` | les marques portant au moins un produit publié, logo compris |
| `?action=latest&limit=…` | les produits publiés par première mise en ligne décroissante, avec repli sur la date d'export pour les anciennes fiches |
| `?action=featured-products&limit=…` | les produits publiés marqués `featured` (« Mettre en avant »), les plus récemment mis en ligne d'abord — menu « Coups de cœur » du site, 15 décembre 2026 |
| `?action=promotions&limit=…` | produits publiés avec prix réduit actif, soldes compris, les plus récemment mis en ligne d'abord, limite après filtrage |
| `?action=occasion&limit=…` | produits publiés avec `commercial_state = used`, les plus récemment mis en ligne d'abord. Le Stock B seul ne suffit pas |
| `?action=stats` | quatre décomptes : produits, marques, catégories, promotions actives |

Les actions `brands`, `latest` et `stats` datent du 20 août 2026 et servent la page d'accueil : le
carrousel de marques, l'aperçu de la section « Notre catalogue », le bandeau
de chiffres. **Toute action ajoutée s'inscrit dans ce tableau, et dans le
message de l'action inconnue** — celui-ci a déjà été oublié une fois.

**`sale_state` se LIT aussi (27 août 2026).** `catalog.php` doit le restituer
sur toute action qui rend des produits — listes comprises, contrairement à
`gallery` qui n'est rendu que sur `product` : une pastille « Soldé » n'a de sens
que dans une grille. Il se rend **tel qu'il est en base**, chaîne vide incluse ;
le bundle décide de l'affichage. Et il ne remplace aucun filtre : `catalog.php`
continue de ne servir que `published`.

**Depuis le 11 septembre 2026, trois choses changent sur ces mêmes actions**
(§4.1 ter) :

- `sale_state` est rendu **`""` hors de sa période** : une promo finie ou pas
  encore commencée ne montre plus sa pastille ;
- **`promo`** : `null`, ou `{ "price_ttc": 449.0, "ends_on": "2026-09-20" }` —
  le prix réduit en cours et son dernier jour (`null` sans fin). `price_ttc`
  reste le prix d'origine, celui que le site barre ;
- **`stock_b`** : `null`, ou `{ "quantity": 2, "price_ttc": 380.0 }` — le prix
  B vaut `null` s'il n'est pas une baisse.

Les deux objets sont toujours présents, éventuellement `null`, sur toute action
qui rend des produits.

**Le même jour, `commercial_state` s'ajoute — sur les QUATRE actions** (§4.1
sexies) : `""`, `"used"` ou `"rental"`, tel qu'il est en base. Il n'a pas de
période et ne se croise avec rien.

**Le même jour, `featured` s'ajoute — sur les QUATRE actions** (§4.1
quinquies) : `null`, ou `{ "label": "Spécial rentrée 2026" }`, où `label` peut
lui-même être `null` — le bundle affiche alors son défaut, « Coup de cœur », qui
n'est écrit nulle part ailleurs. Rendu sur les listes comme `sale_state`, et
pour la même raison : c'est dans une grille qu'une pastille sert le plus. Les
deux se cumulent sur une même carte.

**Le 24 septembre 2026, `availability` s'ajoute — sur les QUATRE actions**
(§4.1 septies) : `null`, ou `{ "label": "Sur commande" }`. Il n'est rendu que
stock neuf à zéro ou négatif, et le bundle affiche sinon son défaut, « Réappro ».

**Le 16 décembre 2026, `thumbs` s'ajoute — sur les QUATRE actions, et sur les
catégories de `categories` et `featured-categories`** : `null`, ou
`{ "320": url, "640": url }` — les vignettes WebP du rang 0, la clé étant le
PLUS GRAND CÔTÉ en pixels (jamais agrandies : une petite photo garde sa
taille). URL complètes, comme `image`, que le bundle consomme telles quelles.
**`image` reste l'original** : la fiche l'affiche en grand, et un bundle qui
ignore `thumbs` continue de marcher. `null` n'est pas une panne — image pas
encore rattrapée, GD absent, photo illisible : le site montre l'original.
**Rien ne change à l'écriture** : PocketApp envoie les mêmes originaux, et
l'empreinte `image_checksum` ne couvre pas les vignettes ; c'est
`images-sync.php` qui les fabrique à la réception, et `api/vignettes.php` qui
rattrape les images déjà en ligne. Colonne : `server/sql/vignettes.sql`, **à
passer avant de déposer** `images-sync.php`, `vignettes.php` et `catalog.php`,
qui incluent `server/lib/vignettes.php`. Conception : §10 de
`16-conception-images.md`.

**Le même jour, toute URL d'image porte une VERSION** — `image`, `gallery`,
`thumbs`, `brand.image`, et l'`image` des catégories et des marques :
`…/products/pa_x/0.jpg?v=3f786850e387`, les 12 premiers caractères
alphanumériques de l'`image_checksum` de l'entité (`medias_version()`,
`server/lib/medias.php`). Le nom d'une image étant calculé, une photo remplacée
se réécrit sous le MÊME nom ; sans version, le navigateur gardait l'ancienne
par son cache heuristique, des jours parfois. L'empreinte change dès qu'une
image de l'entité change, s'ajoute, s'en va ou change de rang : l'adresse aussi.
Sans empreinte, pas de suffixe. Le bundle consomme l'URL telle quelle et ne la
découpe jamais. Les balises `og:image` et le sitemap (`server/seo/`) ne sont
pas versionnés.

**Depuis le 15 septembre 2026, `links` s'ajoute — sur la SEULE action
`product`** (§4.1 quater). Comme `gallery`, et pour la même raison : aucune
grille n'affiche de liens. Il est **toujours présent sur la fiche**,
éventuellement vide, et **absent des listes** — l'absence dit « non demandé »,
un tableau vide affirmerait « ce produit n'a pas de liens ».

Chaque entrée est `{ "kind": "link" | "video", "url": "https://…",
"label": "…" }`, dans l'ordre voulu par le vendeur. La liste est **revalidée à
la lecture** : la colonne est un `TEXT`, et le bundle pose ces adresses dans des
`href` et dans une iframe.

**`stats` compte ce que le SITE expose, pas ce que la caisse porte** : produits
`published`, marques et catégories **portant au moins un produit publié**.
Annoncer les 287 marques du catalogue quand le site n'en montre qu'une part
serait le défaut même qui avait fait masquer ce bandeau. Mesuré le 20 août
2026 : 2563 produits, 218 marques, 199 catégories.

**`stats.promotions`** compte les produits publiés dont `sale_state` vaut
`promo` ou `sale` et dont `promo_active` renvoie un prix réduit au jour de Paris.
Le Stock B seul ne suffit pas. À zéro ou en l'absence du
champ, le bandeau n'annonce aucun chiffre.

**`stats.categories` et `action=categories` portent le même périmètre** : une
catégorie n'apparaît que si au moins un produit `published` lui est directement
rattaché. C'est indispensable pour l'accueil : une catégorie mise en avant ne
doit jamais mener vers une page vide parce que ses seuls produits sont des
brouillons.

**`latest` trie sur DEUX dates, et il faut savoir ce que chacune vaut.**

1. **`first_seen_at`** (`server/sql/first-seen.sql`, 20 août 2026) — posée au
   seul `INSERT` de `products-sync.php`, **absente de son
   `ON DUPLICATE KEY UPDATE`**. Cette absence EST le mécanisme : l'y ajouter en
   ferait un second `exported_at`, sans que rien ne le signale. Non nulle, elle
   dit « apparu sur le site ce jour-là ». Elle est `NULL` pour les 2563
   produits antérieurs, **définitivement** — eux passent toujours par la
   branche `UPDATE`.
2. **`exported_at`** — le repli pour ces `NULL`. Réécrite à chaque export
   contenant le produit, et l'export étant incrémental sur une empreinte qui
   couvre `stock` et `price_ttc`, **une vente redate un produit**. C'est « ce
   qui a bougé en dernier », pas une arrivée.

D'où l'ordre : `first_seen_at IS NULL` d'abord, les vraies arrivées en tête, le
fond de catalogue derrière. Second critère obligatoire (`legacy_id`) : un export
pose le même horodatage sur tout son lot, et 2563 produits partagent la seconde
du chargement initial.

Le site affiche cette liste sous « Dernières mises à jour du catalogue », et
**pas encore** « Les derniers arrivés » : tant que `first_seen_at` est peu
garnie, la grille montre surtout des réassorts. Voir
[`13-dates-produits.md`](13-dates-produits.md).

**Deux règles de comptage, qui doivent rester ensemble :**

- **Une catégorie compte les produits de TOUTE SA BRANCHE**, descendance
  comprise — « Guitares folk » porte 15 produits en propre et 83 dans sa
  branche. Un visiteur qui clique une rubrique attend ce qu'elle contient, et
  une catégorie de pur classement afficherait sinon « 0 produit ».
- **Un produit rattaché à deux catégories sœurs ne compte qu'une fois** dans
  leur ancêtre commun. Le total d'une catégorie n'est donc pas l'addition
  arithmétique de ses pastilles d'enfants.

Le total du parent et le décompte de chaque enfant passent par **la même
fonction** : deux comptages écrits séparément finissent toujours par diverger,
et l'écart s'était déjà produit.

Pas de requête récursive — MySQL 5.7 du mutualisé n'a pas de CTE. L'arbre entier
est lu en une fois (463 lignes) et parcouru en PHP, avec un garde-fou sur les
cycles : `parent` est une colonne libre.

**La recherche** porte sur `name`, `sku` et `slug` — pas sur la description,
qui contient du HTML et ferait remonter n'importe quoi sur un mot courant.
Deux caractères minimum, sinon la réponse est vide : en dessous, la requête
ramènerait une part notable des 2562 produits pour rien. Pas de pertinence
pondérée : sans index FULLTEXT, MySQL ne saurait pas la calculer, et une fausse
pertinence est pire qu'un ordre alphabétique assumé.

**`ancestors`** est rendu de la racine au parent direct, la catégorie courante
exclue. Il alimente le fil d'Ariane des pages catégorie du site, jumeau de celui
des pages produit.

## 7. Ce que ce contrat ne couvre pas

- **Les images.** Elles sont des champs fichier PocketBase, servis par un
  serveur local qu'axemusique.shop ne peut pas atteindre. Les transférer est une
  opération distincte — 4665 fichiers, 1,7 Go, à travers un mutualisé.
  **Depuis le 19 août 2026 elle a son propre mécanisme**, le miroir
  ([`16-conception-images.md`](16-conception-images.md)), et **aucun champ image
  ne figure toujours à ce contrat** : ce n'est plus une attente, c'est le
  partage retenu. Les octets et les chemins passent par `images-sync.php`, le
  lot d'entités n'en sait rien.
  **La LECTURE, elle, en rend** : `catalog.php` compose `brand.image`,
  `product.image` et `product.gallery` en URL complètes à partir de la colonne
  `image_paths` et de `media_base_url`. Mesuré le 20 août 2026 : 179 des 218
  marques en ligne portent un logo.

  **Première publication d'une relation — 27 août 2026.** Quand l'envoi d'un
  produit introduit une marque ou une catégorie dont le logo ou la photo est
  absent de l'inventaire d'images distant, la file orchestre les deux mécanismes
  dans leur ordre obligatoire : fiche SQL d'abord, puis logo/photo par
  `images-sync.php`. Cette lecture répare aussi une relation dont la fiche avait
  été envoyée auparavant sans son image. Elle ne joint jamais les octets au lot
  JSON et n'envoie pas automatiquement les images du produit. Une relation dont
  l'image est déjà connue garde le parcours différentiel normal : modale après
  édition ou panneau Images.
- **Le retrait** d'une entité, cf. §2.
- **Les 257 produits** dont l'état de publication bascule
  (`docs/DECISIONS.md`, 11 août 2026) : ils s'exportent comme les autres, la
  question de savoir s'ils le doivent se tranche au moment de l'export.
