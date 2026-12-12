# Cartes cadeaux — conception (8 décembre 2026)

**Statut : codé le 8 décembre 2026, Z v9 compris** (§11 à §13). Les décisions
du §9 sont appliquées telles que proposées, sauf D6 (retirée) ; D1 et D2 ont
été **tranchées par le propriétaire** (« ce qui semble logique et facile »),
sans avis du comptable à cette date — à lui faire relire un Z d'essai. Ce qui
est **lu dans le code** porte son chemin et sa ligne ; ce qui relève du droit
est **rapporté** (connaissance générale, non vérifiée sur un texte) et annoncé
comme tel.

---

## 1. L'état réel, lu dans le code

- « Carte cadeau » n'existe que comme **libellé d'un moyen de paiement
  personnalisé** : collection `payment_methods`
  (`backend/migrations/payment_methods_migration.go:6`, code d'exemple
  `gift_card` à `:55`), catégorie comptable prise dans
  `cash | card | check | transfer | other` (`:89-95`). L'écran de réglage le
  cite en exemple (`PaymentMethodsManager.tsx:430`), le dialogue de paiement en
  a l'icône (`PaymentDialog.tsx:23`).
- **Aucun code, aucun solde, aucun contrôle.** Un ticket peut être payé « carte
  cadeau » sans qu'aucune carte n'existe : le moyen est recopié tel quel dans
  `payments[]` du ticket (`backend/routes/pos_routes.go:369-385`).
- Le ticket est écrit par `POST /api/pos/ticket` par un `dao.SaveRecord` simple
  (`pos_routes.go:430`), **hors transaction** ; les mouvements espèces suivent,
  et une erreur sur eux est seulement journalisée (`:480-482`).
- Le Z ventile l'encaissé par **libellé** de moyen (`libelleMoyenPaiement`,
  `backend/reports/cash_reports.go:2184-2195`) : un paiement « Carte cadeau »
  entre donc aujourd'hui dans `collected_ttc` et dans `collected_by_method`
  comme de l'argent reçu ce jour-là. Voir §5.3 : ce n'en est pas.
- `invoices.invoice_type` vaut `invoice`, `credit_note` à la création du schéma
  (`backend/migrations/invoices.go:66-69`) ; `deposit` a été ajouté depuis.

---

## 2. Le cadre — RAPPORTÉ, à faire confirmer par le comptable

Directive TVA « bons » (UE 2016/1065), appliquée en France depuis le
1er janvier 2019 (CGI, art. 256 ter et suivants) :

| | Bon à usage unique (BUU) | Bon à usages multiples (BUM) |
|---|---|---|
| Critère | Lieu et taux de TVA connus à l'émission | L'un des deux ne l'est pas |
| TVA exigible | À la **vente** de la carte | À **l'utilisation** |
| Vente de la carte | Chiffre d'affaires | **Pas du CA** : une dette envers le porteur |
| Solde jamais utilisé | — | Profit à l'expiration, **sans TVA** |

**Le magasin émet des BUM.** Partitions (livres, 5,5 %) et instruments (20 %)
coexistent : la carte ne peut pas connaître son taux. Conséquences, toutes
reprises dans la conception :

1. vendre une carte n'est **pas** une vente — ni HT, ni TVA, jamais en ligne 1 ;
2. l'utiliser est la vraie vente, au taux des articles achetés ;
3. le reste d'une carte expirée est un produit comptable, hors TVA, hors Z.

Autres points rapportés :

- **Durée de validité** : pas de minimum légal à ma connaissance ; la date de
  fin et les conditions doivent être portées à la connaissance de l'acheteur.
  Un an est l'usage. À revérifier avant mise en service.
- **Pas de monnaie électronique** : une carte utilisable dans le seul magasin
  relève de l'exclusion « réseau limité », aucun agrément.
- **E-mails** : relevé de solde et rappel d'échéance sont des messages liés au
  service rendu, envoyables sans consentement marketing. L'adresse est demandée
  pour cela et ne sert à rien d'autre.

---

## 3. Le modèle

Une carte n'est **pas un produit** : `products` l'enverrait dans le stock, dans
la TVA de la fiche et dans la ligne 1 du Z — exactement ce que le §2 interdit.

### 3.1 `gift_cards`

| Champ | Type | Note |
|---|---|---|
| `owner_company` | relation | comme tout document |
| `code` | texte, **unique** | voir §3.3 |
| `initial_amount` | nombre | TTC, figé à l'émission |
| `balance` | nombre | **jamais écrit par le client** (§4) |
| `issued_at` | date | jour du serveur, Paris (`backend/promo/jour.go`) |
| `expires_on` | texte `AAAA-MM-JJ` | inclus ; défaut émission + 1 an − 1 jour |
| `status` | select | `active`, `epuisee`, `expiree`, `annulee` |
| `customer` | relation `customers` | facultatif — le bénéficiaire n'est pas toujours connu |
| `buyer_email` | email | facultatif ; sans lui, aucun e-mail ne part |
| `sale_document` | relation `invoices` | le document qui a encaissé la vente (§5.1) |
| `reminder_sent_at` | date | rappel d'échéance envoyé (§7) |
| `note` | texte | libre |

`epuisee` se dérive de `balance = 0` et `expiree` de la date, mais ils sont
**écrits** pour que la liste filtre sans recalcul — par la route et par la
tâche d'expiration, jamais par l'écran.

### 3.2 `gift_card_movements` — le journal, et la seule vérité

| Champ | Note |
|---|---|
| `gift_card` | relation |
| `kind` | `emission`, `utilisation`, `recredit` (avoir), `expiration`, `annulation`, `ajustement` (admin) |
| `amount` | signé : `+` crédite, `−` débite |
| `balance_after` | solde après le mouvement |
| `invoice` | le ticket ou l'avoir concerné, s'il y en a un |
| `created_by` | vendeur |

Invariant gardé par un test : `balance` = somme des `amount` de la carte, et
`balance_after` du dernier mouvement = `balance`. Un mouvement ne s'efface ni
ne se modifie.

### 3.3 Le code

- **Aléatoire, jamais séquentiel** : un numéro qui se suit fait deviner les
  cartes voisines, et une carte est au porteur.
- 12 caractères en base 32 de Crockford (sans `I L O U`, 60 bits) plus un
  caractère de contrôle, affiché `AXE-XXXX-XXXX-XXXX-C` ; la saisie ignore
  tirets, espaces et casse, et corrige `O→0`, `I/L→1`.
- Tiré par `crypto/rand` en Go, unicité vérifiée par l'index ; un code
  ressaisi faux échoue au contrôle **avant** toute lecture de base.
- QR code et code-barres (Code 128) portent la même chaîne, sans tirets.

---

## 4. Le chemin d'écriture — un seul, en Go

Le solde suit la règle du stock (`CLAUDE.md`, « Le stock ne se lit ni ne
s'écrit depuis le client ») et pour la même raison : deux postes débitant la
même carte s'écraseraient.

- **Aucune règle d'API ne permet d'écrire `gift_cards` ou
  `gift_card_movements`** depuis le renderer : création, liste et lecture
  restent ouvertes en lecture à une session, l'écriture passe par les routes.
- `backend/giftcards/` porte la logique (`Emettre`, `Debiter`, `Recrediter`,
  `Annuler`, `Expirer`), chaque fonction prenant un `dao` **déjà en
  transaction** : c'est l'appelant qui tient la transaction.
- Un débit relit la carte DANS la transaction et refuse, avec un code nommé :
  `carte_inconnue`, `carte_expiree` (jour du serveur), `carte_annulee`,
  `solde_insuffisant` (avec le solde dans la réponse).

Routes locales (session) :

| Route | Rôle |
|---|---|
| `GET /api/gift-cards/lookup?code=` | solde, échéance, statut — pour le dialogue de paiement. N'écrit rien |
| `POST /api/gift-cards/sell` | vente d'une carte (§5.1) |
| `POST /api/gift-cards/:id/cancel` | annulation (**admin**) — rend le solde à zéro par un mouvement |
| `POST /api/gift-cards/:id/adjust` | ajustement signé avec motif obligatoire (**admin**) |
| `POST /api/gift-cards/:id/extend` | prolongation de l'échéance (**admin**, décision D5) |

---

## 5. La caisse et le Z

### 5.1 Vendre une carte

Bouton « Vendre une carte cadeau » sur le terminal. Montant, moyen de paiement
(espèces, CB, chèque — **jamais une autre carte cadeau**), e-mail et client
facultatifs.

`POST /api/gift-cards/sell` écrit, **dans une seule transaction** :

1. un document `invoices` de type **`gift_card_sale`** (nouvelle valeur du
   select, par une nouvelle migration), `is_pos_ticket = true`, rattaché à la
   session du jour, **dans la chaîne de hachage** comme tout encaissement ;
   une ligne unique « Carte cadeau AXE-…-C », `total_ht = 0`,
   `total_tva = 0`, `total_ttc = montant` ;
2. la carte (`status = active`, `balance = montant`) et son mouvement
   `emission` ;
3. le mouvement espèces s'il y a lieu (`CreateCashMovementIfEspeces`).

Une carte ne se vend **pas dans le même ticket** qu'un article : le panier
porterait du CA et une dette dans un seul document, et le classificateur du Z
devrait couper un ticket en deux. Deux encaissements, deux documents.

### 5.2 Payer avec une carte

- Dans `PaymentDialog`, le moyen « Carte cadeau » ouvre un champ de code
  (scanette ou clavier), appelle `lookup`, affiche solde et échéance, et
  propose `min(solde, reste à payer)`. Le reste se règle par un autre moyen :
  c'est le multipaiement existant (`payments[]`).
- `PosPaymentEntry` gagne `gift_card_code` ; la catégorie comptable du moyen
  devient **`gift_card`** (nouvelle valeur du select de
  `payment_methods.accounting_category`). C'est la catégorie, pas le libellé,
  qui déclenche le débit : un moyen renommé « Bon d'achat » reste une carte.
- **`POST /api/pos/ticket` passe en transaction** : le ticket et le débit de
  chaque ligne `gift_card` sont écrits ensemble — une carte refusée annule le
  ticket, comme un journal refusé annule un mouvement de stock. C'est le
  changement le plus sensible du chantier : la route est aujourd'hui sans
  transaction (`pos_routes.go:430`), et elle écrit un document fiscal.
- L'avoir d'un ticket payé par carte **recrédite la carte** (mouvement
  `recredit`) pour la part payée par elle, même expirée entre-temps ; la
  prolongation éventuelle est la décision D5.

### 5.3 Le Z — nouveau contrat, `schema_version` 9

Deux choses changent, et seulement deux :

1. **Une cinquième ligne, « Cartes cadeaux vendues », en TTC seul**, comme les
   lignes 2 à 4 et pour la même raison : sans HT, elle ne peut pas s'additionner
   au chiffre d'affaires. `z_lignes.go` gagne `LigneCartesCadeaux` ; les
   `gift_card_sale` y vont, et nulle part ailleurs. Leur annulation éventuelle
   (avoir) y entre en déduction.
2. **Un paiement par carte n'est pas un encaissement.** Le ticket reste
   entièrement en ligne 1 (c'est du CA, au taux de ses articles), mais la part
   réglée par carte sort de `collected_ttc` et de `collected_by_method`, et
   s'affiche à part : **« Réglé par cartes cadeaux (encaissé lors de leur
   vente) »**. Sans cela, l'argent d'une carte compterait deux fois dans
   l'encaissé — le jour de la vente et le jour de l'utilisation.

L'invariant de vérification devient : `ventilation de l'encaissé` +
`réglé par cartes` = ce que les lignes 1 à 5 portent. Ce point se règle avec le
comptable avant le code (D2).

Le reste ne bouge pas : un seul chemin d'agrégation (`aggregateZ`, le
classificateur partagé par X, Z, `z-repair` et le journal). **Les Z antérieurs
ne sont pas rejoués** : aucun ne porte de `gift_card_sale`, et les paiements
« Carte cadeau » déjà scellés se relisent sous leur version (même arbitrage que
le contrat 8).

### 5.4 Les cartes qui circulent déjà — retiré le 8 décembre 2026 — ABANDONNÉ

Le magasin a peut-être vendu des cartes papier, encaissées par un moyen
quelconque. Elles ne sont dans aucune base. Une **reprise manuelle** (admin) :
code imprimé neuf, montant restant, échéance d'origine, mouvement `emission`
marqué « reprise » et **sans document d'encaissement** — l'argent a été reçu
avant, il n'entre dans aucun Z. Décision D6.

---

## 6. La page `/connect/cartes-cadeaux`

Dans le module `connect`, à côté de clients, factures, devis, commandes.

- **Liste** : code, montant initial, solde, échéance, statut, client, date
  d'émission ; filtres par statut et « expire dans 30 jours » ; recherche par
  code (pliée comme la saisie) et par client.
- **En tête** : encours total (somme des soldes actives) — c'est la dette du
  magasin, le chiffre que le comptable demandera au bilan. Calculé **en Go**
  (`GET /api/gift-cards/summary`), pas sommé côté React.
- **Fiche** : mouvements avec leurs tickets cliquables, renvoi du relevé par
  e-mail, impression, actions admin (annuler, ajuster, prolonger).
- Temps réel : `gift_cards` s'ajoute à l'abonnement PocketBase pour qu'un
  débit d'un autre poste se voie.

---

## 7. Impression

La carte se tire depuis sa fiche et à la fin de la vente. Deux voies,
décision D4 :

- **A (recommandée pour le lot 2)** — un PDF au format de l'étiquette par
  `@react-pdf/renderer`, comme le Z et le répertoire fournisseurs : QR,
  Code 128, code lisible, montant, « valable jusqu'au … », conditions en une
  ligne. Simple, ne touche pas PocketStick.
- **B** — une source de données « carte » dans PocketStick, pour mettre en page
  la carte avec l'éditeur. Plus riche, mais `stick` ne lie aujourd'hui que des
  **produits** (`labels/utils/champsProduit.js`, résolution unique
  `getProductField`) : ajouter une seconde nature d'objet lié est un chantier
  de PocketStick à part entière.

---

**Fait le 8 décembre 2026 — ni voie A ni voie B : l'ÉTIQUETEUSE.** Le dépôt
avait déjà la chaîne d'impression d'étiquettes produit (`render-product-label.ts`
→ `POST /api/labels/print`, QL-600) : la carte l'emprunte telle quelle.
`frontend/lib/labels/render-gift-card-label.ts` dessine **le code seul** —
Code 128 (`AXE` + code) et code lisible — à coller sur une carte physique déjà
imprimée (décision du propriétaire, même jour : ni valeur, ni date, ni QR) ;
le code court dans la LONGUEUR du rouleau (45 mm), barres en travers de la
largeur, et le serveur pose l'image à sa taille réelle
(`backend/pos/gdi_image.go`) ; largeur du rouleau et marge
d'entraînement demandées au pilote. Dialogue `ImprimerCarteDialog.tsx`, ouvert
à la fin de la vente et depuis la fiche
(« Réimprimer l'étiquette », carte active seulement). Pas de PocketStick.

## 8. Les e-mails — par le SMTP déjà en place

Le dépôt envoie déjà des e-mails, lu dans le code : factures et avoirs
(`backend/routes/invoices_email_routes.go:97-130`), devis, bons de commande et
dépôts (`quotes_`, `orders_`, `consignment_email_routes.go`), tous par
`pb.NewMailClient().Send(...)` — le SMTP de PocketBase, réglé par
`GET/POST /api/settings/smtp` (`smtp_settings_routes.go`), expéditeur
`Settings().Meta.SenderAddress`. **Les cartes passent par le même client**,
sans nouveau service ni nouvelle clé. Ce serveur SMTP est une sortie réseau
qui ne figure pas dans la liste de `CLAUDE.md` : l'y inscrire en même temps
(point 14), en notant que les cartes y ajoutent un envoi **automatique**,
déclenché sans geste du vendeur — les envois actuels sont tous manuels.

- **Ce qui sort** : l'adresse de l'acheteur, le code **masqué**
  (`AXE-••••-••••-1234-C` : un e-mail intercepté ne doit pas suffire à
  dépenser la carte), le solde, l'échéance, le dernier mouvement, le nom du
  magasin. Aucun article, aucun prix d'article.
- **Quand** :
  1. à la vente (récapitulatif) ;
  2. après chaque utilisation ou recrédit (« décompte ») — **après** la
     transaction, jamais dedans : un e-mail en échec n'annule pas une vente ;
  3. un rappel quand l'échéance est à 30 jours et le solde > 0 — tâche Go
     planifiée sur le modèle de `backend/promo/expiration.go`,
     `reminder_sent_at` empêchant le doublon.
- **La même tâche expire les cartes** : `status = expiree`, mouvement
  `expiration` du solde restant (pour le comptable : le produit du §2).
- Échec d'envoi (SMTP non configuré compris) : rejeu borné, état visible sur
  la fiche, jamais bloquant.
- Le gabarit HTML reprend celui des factures ; le relevé peut joindre la carte
  en PDF (lot 2) comme la facture joint le sien.

---

**Fait le 8 décembre 2026** (`backend/giftcards/emails.go`, `tache.go`) :

- trois e-mails — **vente**, **relevé** (après un achat payé par la carte ou un
  recrédit, et à la demande depuis la fiche), **rappel** à 30 jours de la fin
  quand il reste un solde ;
- ⚠️ **le code COMPLET part dans l'e-mail de vente, et là seulement**
  (décision du propriétaire, même jour) : l'acheteur retrouve sa carte s'il
  perd l'étiquette. Relevé et rappel le masquent ;
- envoi APRÈS la transaction et sans la faire attendre (`envoyerPlusTard`) ;
  l'issue s'écrit sur une carte RELUE (`last_email_at`, `last_email_error`) —
  un débit passé pendant l'envoi n'est pas écrasé (gardien
  `TestEnvoiNEcrasePasUnDebitConcurrent`) ;
- la tâche, toutes les heures : expire les cartes dont la fin est passée
  (mouvement `expiration` du solde restant), puis envoie les rappels ; un
  rappel en échec n'est retenté qu'après 20 h ;
- sans SMTP configuré, rien ne part et l'erreur se lit sur la fiche ;
- la fiche permet de saisir ou corriger l'adresse et d'« Envoyer le relevé ».

## 9. Décisions à rendre

| # | Question | Proposition |
|---|---|---|
| D1 | BUM pour toutes les cartes ? | **Oui** (§2) — à confirmer par le comptable |
| D2 | Le Z v9 : ligne 5 + « réglé par cartes » hors encaissé (§5.3) | **Oui** — à confirmer par le comptable, qui doit relire un X d'essai |
| D3 | Durée par défaut | 1 an, réglable par entreprise ; chaque carte garde la sienne |
| D4 | Impression | Voie A au lot 2, B plus tard si besoin |
| D5 | Prolonger une carte expirée | Admin seulement, motif obligatoire, mouvement journalisé |
| D6 | Reprendre les cartes papier existantes | **Non** — retiré le 8 décembre 2026, non demandé par le propriétaire |
| D7 | Montants | Libres, minimum 5 €, maximum à fixer (proposition 500 €) |
| D8 | Carte perdue | Annulation + réémission du solde sur un nouveau code, admin, si l'acheteur est identifié |
| D9 | Rembourser une carte en argent | **Non**, sauf annulation le jour même par avoir du `gift_card_sale` |

---

## 10. Découpage

| Lot | Contenu | Gardiens |
|---|---|---|
| **1** | Migrations (`gift_cards`, `gift_card_movements`, `gift_card_sale`, catégorie `gift_card`), `backend/giftcards/`, routes, vente et paiement en caisse, `/api/pos/ticket` en transaction, Z v9 | tests Go : débit concurrent, solde insuffisant, carte expirée au jour du serveur, ticket annulé si la carte refuse, invariant du journal ; `cash_reports_test.go` pour la ligne 5 et l'encaissé |
| **2** | Page `/connect/cartes-cadeaux`, encours, fiche, impression PDF | test du résumé côté Go |
| **3** | E-mails par le SMTP de PocketBase, rappel, expiration planifiée, point 14 de `CLAUDE.md` | test de la tâche (pas de doublon de rappel, carte expirée au bon jour) ; test du contenu (code masqué) |

Le lot 1 ferme à lui seul le trou du §1 : aujourd'hui, un paiement « Carte
cadeau » n'est contrôlé par rien.

---

## 11. État du lot 1 (8 décembre 2026)

**Fait, en local :**

| Pièce | Où |
|---|---|
| Collections, `gift_card_sale`, catégorie `gift_card` | `backend/migrations/gift_cards.go` (rang 30 de `RunMigrations`) |
| Code, solde, refus nommés | `backend/giftcards/` — `code.go`, `cartes.go` |
| Routes `lookup`, `sell`, `import`, `cancel`, `adjust`, `extend` | `backend/routes/gift_cards_routes.go` |
| Débit dans la transaction du ticket | `backend/routes/pos_routes.go`, étapes 6 bis et 9 bis |
| Code et solde dans le dialogue de paiement | `PaymentDialog.tsx` (terminal seulement) |
| Bouton « Carte cadeau » et vente | `terminal/gift-card/VendreCarteCadeauDialog.tsx` |
| Catégorie « Carte cadeau » d'un moyen | `PaymentMethodsManager.tsx` |

Gardiens : `backend/giftcards/cartes_test.go` (code, bornes, refus, 20 débits
concurrents sur une carte), `backend/routes/gift_cards_routes_test.go` (vente,
ticket payé par carte, **ticket refusé non écrit**, code faux, carte sans
monnaie, carte payée par carte) — ce dernier joue TOUTES les migrations du
dépôt.

**Écarts au texte du §5 :**

1. **Le document `gift_card_sale` porte `is_pos_ticket = false`** en attendant
   le Z v9. Le Z range tout ticket de session en ligne 1 sans condition
   (`cash_reports.go`, boucle des sessions) : en `true`, une carte vendue y
   serait comptée comme du chiffre d'affaires. En `false`, toutes les requêtes
   du Z, du X et du journal l'ignorent (elles filtrent `invoice_type`).
   Depuis le Z v9 (§13), le Z et le X la lisent par la session, en ligne 5.
2. **Aucun moyen existant n'est requalifié.** Le moyen « Carte cadeau » d'une
   entreprise reste en `other` jusqu'à ce qu'un administrateur choisisse la
   catégorie « Carte cadeau » — ce qui rend le code obligatoire.
3. Le règlement d'une facture hors caisse ne propose pas les moyens
   `gift_card` (`PaymentDialogContent`) : il ne sait pas débiter une carte.
4. ~~Pas de recrédit sur avoir~~ — fait le même jour, voir §12.

## 12. Suite du 8 décembre 2026 — recrédit et page Connect

- **Recrédit sur avoir** : le dialogue d'avoir propose « Recréditer la carte
  cadeau » quand des cartes ont payé le ticket. `POST /api/pos/refund` reçoit
  `recredit_gift_card` ; l'avoir (`refund_method = autre`, libellé « Carte
  cadeau ») et le recrédit s'écrivent dans UNE transaction
  (`giftcards.RecrediterTicket`). Jamais plus que la part payée par cartes,
  moins ce que les avoirs antérieurs du ticket ont déjà rendu
  (`recredit_depasse`).
- **Ce que chaque carte a payé se lit dans son JOURNAL**, pas dans le ticket :
  ⚠️ `invoices` n'a **pas de champ `payments`**. Ce que `POST /api/pos/ticket`
  y écrit (le détail d'un paiement fractionné) est ignoré par PocketBase, sans
  erreur — un ticket « CB + Espèces » ne garde que ce libellé et son total.
  Défaut antérieur aux cartes, constaté le 8 décembre 2026 ; il pèse sur le
  Z v9, qui doit retirer de l'encaissé la seule PART payée par carte.
  **Corrigé le même jour** : `AddPaymentsToInvoices`
  (`backend/migrations/invoices_payments.go`, rang 31) crée le champ ; les
  tickets NOUVEAUX gardent leur détail, les anciens ne le retrouvent pas (il
  n'a jamais été écrit). Le champ n'entre pas dans le hachage. Aucun lecteur
  encore : le Z ventile toujours par libellé jusqu'au contrat 9. Gardien :
  étape 2 bis de `gift_cards_routes_test.go`.
- **Page `/connect/gift-cards`** (« Cartes cadeaux » dans le menu Connect) :
  encours, cartes actives, échéances à 30 jours (`GET /api/gift-cards/summary`,
  calculé en Go), liste filtrable et cherchable (code, client, e-mail, note),
  fiche avec le journal, et pour un administrateur : ajuster, prolonger,
  annuler.

**Reste :** le Z v9 (§5.3, attend D2 — et le champ `payments` ci-dessus),
l'impression de la carte (§7), les e-mails (§8, lot 3).

## 13. Le Z v9 — fait le 8 décembre 2026

`backend/reports/z_cartes.go`, branché dans `aggregateZ` et `GenerateRapportX`
(le X est l'aperçu du Z : même règle).

- **Ligne 5 « Cartes cadeaux vendues »**, TTC seul : les `gift_card_sale` de
  chaque session. Entre dans l'encaissé et sa ventilation par moyen, jamais
  dans `total_ht` / `total_tva` / `total_ttc`.
- **Réglé par cartes** (`gift_cards_redeemed_ttc`) : la part des tickets de
  la session payée par carte, lue dans le journal (`utilisation`, par
  `invoice.session`). Le ticket reste entier en ligne 1 ; la part sort de
  l'encaissé, sous le libellé du ticket.
- **Remboursé sur cartes** (`gift_cards_recredited_ttc`) : la part d'un avoir
  recréditée (`recredit`) revient dans l'encaissé — l'avoir reste un avoir et
  diminue le CA net.
- Encaissé = 1 + 2 + 3 − 4 + 5 − réglé + recrédité ; la ventilation de
  l'encaissé égale toujours l'encaissé.
- **Hachage** : les trois montants entrent dans l'empreinte **à partir de la
  version 9 seulement** — un Z antérieur garde la sienne. Pas de colonne ni de
  migration : comme `deposits_vat`, ils vivent dans `full_report`.
- **Les Z antérieurs ne sont pas rejoués.** Affichage : `cartesDuRapport` /
  `estZAvecCartesCadeaux` (`cash.types.ts`), `QuatreLignesCard`, `ZReportPDF`.
- **Journal des ventes** (`/api/reports/journal`, même jour) : mêmes trois
  règles, par JOUR et non par session — ventes de cartes par leur `paid_at`,
  parts réglées et recréditées par la date du ticket ou de l'avoir
  (`partsCartesDeLaPeriode`). Le cumul par vendeur (`vendeurs.go`, partagé
  avec le X) porte les cartes aussi : ses encaissés égalent toujours le total.

Gardien : `backend/reports/z_cartes_test.go` — une journée complète au
centime (vente de 50 € en espèces, ticket de 30 € payé par carte, ticket de
40 € dont 15 € par carte, avoir de 30 € recrédité) : encaissé 75 €, soit 50 €
d'espèces et 25 € de CB, au Z comme au X.

## 14. Options du 11 décembre 2026

- **Non sécable** (`single_use`) : la carte ne sert qu'une fois. `Debiter`
  écrit l'achat, puis un mouvement **`abandon`** du reste : la carte passe à
  zéro (`epuisee`). Aucun argent ne bouge — il a été encaissé à la vente —, le
  Z n'a donc rien à dire (le journal ne lit que `utilisation` et `recredit`).
  La caisse annonce la perte avant de confirmer.
- **Carte déjà imprimée** (`code_source = saisi`) : la vente garde SON numéro
  (`NormaliserSaisi` : 4 à 32 lettres ou chiffres, sans espaces ni tirets).
  `Trouver` cherche d'abord un code PocketApp, puis un numéro saisi. Refus :
  `numero_invalide`, `numero_deja_utilise`, et `numero_ambigu` pour un numéro
  qui aurait la forme d'un code PocketApp. Un code PocketApp mal tapé peut donc
  revenir `carte_inconnue` plutôt que `code_invalide`.
- **Client associé** (`card_customer_id`) : choisi ou créé à la vente
  (`ChoixClientCarte.tsx`) ; le document d'encaissement porte alors ce client
  au lieu du client de passage, qui n'est plus jamais associé à une carte. Un
  client sans e-mail : l'adresse saisie est enregistrée sur sa fiche. Un simple
  e-mail sans client reste possible.
- **Fiche client** : onglet « Cartes cadeaux » (`CartesCadeauxTab.tsx`), et la
  fiche d'une carte associée mène à son client (`?tab=gift-cards`).

Gardiens : `backend/giftcards/options_test.go`, étape 11 de
`gift_cards_routes_test.go`.

## 15. Points d'entrée et recherche (12 décembre 2026)

- **Vendre** : bouton de la page Cartes, entrée « Carte cadeau » du menu
  « Créer » de la barre du haut (`/connect/gift-cards?vendre=1`, paramètre
  retiré dès l'ouverture) et du menu « + » de la fiche client — la carte y
  est associée d'office au client (`clientInitial`), qu'on peut retirer.
- **Clients** : profil « Carte cadeau » (au moins une carte associée, quel
  que soit son statut : `gift_cards_via_customer.initial_amount ?> 0`) et
  recherche par numéro de carte, normalisé par `morceauDeCodeCarte`
  (`customer-filters.ts`) — sans tirets ni préfixe « AXE », 4 caractères au
  moins.
- **Ticket** : l'aperçu et l'impression de fin de vente reçoivent les moyens
  réellement encaissés (`entries` de `buildReceiptPayload`) ; ils
  affichaient « Autre ». La facture issue d'un ticket recopie son
  `payment_method_label`.
