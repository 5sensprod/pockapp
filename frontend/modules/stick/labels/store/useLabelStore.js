// src/features/labels/store/useLabelStore.js
import { create } from 'zustand';
import { quantiteValide } from '../lib/tirage';
import { cadreDuCanvas, fondDe, placerAuCentre } from '../utils/placement';
import { extraireStyle, reordonner, styleApplicable } from '../utils/styleCopie';
import {
  SANS_DELAI,
  cleGeste,
  cleGesteTenu,
  memeOrdre,
  pasDuGesteTenu,
  prolongeGeste,
} from '../utils/gesteHistorique';
import { DRAW_DEFAULTS, elementDessin, redessiner } from '../utils/dessin';
import { formeDepuisDessin } from '../utils/formeLibre';
import { idsEpingles, remplacementProduit } from '../utils/champsProduit';

// Geste en cours de `updateElement` ou de `moveElement` (glisser un calque) —
// `utils/gesteHistorique.js` ; toute autre étape d'historique, et undo/redo,
// le terminent.
let gesteEnCours = null;

const HISTORY_LIMIT = 100;

// 👉 Ce qu'on versionne dans l'historique (léger & suffisant pour Undo/Redo UI)
const snapshotOf = (state) => ({
  elements: state.elements,
  selectedId: state.selectedId,
});

/** La sélection entière, élément principal en tête ; ignore les éléments disparus. */
export const idsSelectionnes = (state) => {
  if (!state.selectedId) return [];
  const existe = new Set(state.elements.map((e) => e.id));
  return [state.selectedId, ...(state.extraIds || [])].filter(
    (id, i, arr) => existe.has(id) && arr.indexOf(id) === i
  );
};

// ── LES PRODUITS AFFICHÉS : DES IDENTIFIANTS, PAS DES COPIES ────────────────
// La source de vérité est `selectedProductIds` (id PocketBase = `_id` de
// `ProduitAffiche`). `produitsParId` n'est qu'un CACHE de la dernière
// projection connue, réécrit par `synchroniserProduits` à chaque relecture
// (`lib/use-synchro-produits-affiche.ts`, invalidée par le temps réel du
// catalogue). `selectedProducts` / `selectedProduct` sont DÉRIVÉS des deux,
// jamais posés directement : ils restent là parce que vingt lecteurs portés
// d'AppPos — et les exports, par `getState()` — les lisent tels quels.
// Voir `PocketStick-docs/02-produits-vivants.md`.

/**
 * CHANGER DE PAGE (de produit affiché) vide la sélection : les nœuds du canvas
 * sont recréés — leur clé porte l'index du produit —, et le cadre de
 * sélection resterait accroché à un nœud disparu, posé n'importe où.
 */
const SANS_SELECTION = { selectedId: null, extraIds: [], cropId: null };

/** Recalcule la forme lue par le canvas à partir des ids et du cache. */
export const deriverProduits = (ids, parId, index) => {
  const selectedProducts = ids.map((id) => parId[id]).filter(Boolean);
  const i = Math.max(0, Math.min(index ?? 0, Math.max(0, ids.length - 1)));
  return {
    selectedProducts,
    selectedProduct: parId[ids[i]] ?? null,
    currentProductIndex: i,
  };
};

/** Pose une sélection à partir d'objets `ProduitAffiche` (sélecteur, template). */
const selectionDepuis = (products) => {
  const liste = (Array.isArray(products) ? products : products ? [products] : []).filter(
    (p) => p && typeof p === 'object' && p._id
  );
  const ids = liste.map((p) => p._id).filter((id, i, arr) => arr.indexOf(id) === i);
  const parId = {};
  for (const p of liste) parId[p._id] = p;
  return {
    selectedProductIds: ids,
    produitsParId: parId,
    produitsDisparus: [],
    quantites: {},
    dataSource: sourceDerivee(ids),
    ...deriverProduits(ids, parId, 0),
  };
};

// `dataSource` n'est plus un choix : il DÉCOULE du tirage (au moins un
// produit → 'data'). Gardé pour les lecteurs portés d'AppPos et pour les
// templates déjà enregistrés. Voir `PocketStick-docs/03-tirage.md`.
function sourceDerivee(ids) {
  return ids?.length ? 'data' : 'blank';
}

// ── LES PRODUITS ÉPINGLÉS (6 octobre 2026, `04-donnees-produit.md`) ─────────
// Un élément peut nommer SON produit (`el.produitId`) : il le suit quelle que
// soit la page, et ce produit n'entre PAS au tirage — donc aucune page en plus.
// Rien n'est rangé à part : la liste se DÉDUIT de `elements` (`idsEpingles`),
// ce qui la met d'office dans l'historique et dans les templates. Ces produits
// vivent dans le même cache `produitsParId`, relus par la même synchro.

/** Tous les ids que le cache doit tenir : le tirage, les épinglés, et le
 *  produit dont parle l'onglet « Infos produit » (`produitCible`). */
export const idsSuivis = (state) => {
  const ids = [...(state.selectedProductIds ?? [])];
  for (const id of idsEpingles(state.elements)) if (!ids.includes(id)) ids.push(id);
  if (state.produitCible && !ids.includes(state.produitCible)) ids.push(state.produitCible);
  return ids;
};

/**
 * Le produit ÉPINGLÉ que porteront les ajouts de l'onglet « Infos produit »,
 * ou `null` (le produit de la page). Un produit du TIRAGE n'est jamais une
 * cible d'épingle : il a déjà sa page, et l'épingler mettait son logo, son
 * prix ou son nom sur TOUTES les autres pages (15 décembre 2026,
 * `04-donnees-produit.md`). Un produit choisi avant d'être mis au tirage
 * retombe donc lui aussi sur « le produit de la page ».
 */
export const cibleEpinglee = (state) => {
  const id = state?.produitCible;
  if (!id || (state.selectedProductIds ?? []).includes(id)) return null;
  return id;
};

/** `parId` (le cache refait pour le tirage) + ce que l'ancien cache savait des
 *  produits épinglés : retirer un produit du tirage ne vide pas un pack. */
const avecEpingles = (state, parId) => {
  const garde = { ...parId };
  for (const id of idsSuivis(state)) {
    if (!garde[id] && state.produitsParId[id]) garde[id] = state.produitsParId[id];
  }
  return garde;
};

const memeProduit = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

const useLabelStore = create((set, get) => ({
  // --- état principal
  elements: [],
  selectedId: null,
  // Sélection MULTIPLE (Maj+clic), comme PocketStick : `selectedId` reste
  // l'élément principal — celui dont la barre montre les options — et
  // `extraIds` les autres. Lire la sélection par `idsSelectionnes`.
  extraIds: [],
  // Image en cours de recadrage (id), comme `cropId` de PocketStick. Changer
  // de sélection termine le recadrage.
  cropId: null,
  dataSource: 'blank', // dérivé — voir `sourceDerivee`
  selectedProductIds: [],
  // TIRAGE (`lib/tirage.js`) : exemplaires par produit (clé absente = 1) et
  // sans produit. `formatTirage` : 'page' (une par page) ou 'planche' (grille
  // de `sheetSettings`). Rien de tout cela n'entre dans un template.
  quantites: {},
  quantiteSansProduit: 1,
  formatTirage: 'page',
  produitsParId: {},
  /** Le produit dont parle l'onglet « Infos produit » : `null` = celui de la
   *  page ; sinon l'id d'un produit ÉPINGLÉ, posé sur chaque élément ajouté
   *  (`utils/ajoutsProduit.js`). Ni historique, ni template. */
  produitCible: null,
  /** Ids que la dernière relecture n'a plus rendus : produits supprimés. Leur
   *  dernière valeur connue reste affichée ; `LabelPage` avertit. */
  produitsDisparus: [],
  // Dérivés — voir `deriverProduits`. Ne jamais les poser à la main.
  selectedProduct: null,
  selectedProducts: [],
  currentProductIndex: 0, // 🆕 Index du produit actuellement affiché
  zoom: 1,
  canvasSize: { width: 800, height: 600 },

  // --- verrou : le canvas suit la taille d'une cellule de planche
  lockCanvasToSheetCell: false,

  // --- réglages de planche (PERSISTENT tant que l'app tourne)
  sheetSettings: {
    selectedSheetId: 'a4-portrait', // 'a4-portrait' | 'a4-landscape'
    rows: 2,
    cols: 2,
    margin: 10, // en pt (affiché en mm si A4)
    spacing: 5, // en pt (affiché en mm si A4)
  },

  // --- méta planche (pour conversions mm & synchronisation UI)
  sheetMeta: {
    id: null,
    widthPt: null,
    heightPt: null,
    rows: null,
    cols: null,
    margin: null,
    spacing: null,
  },
  // taille de cellule en points (utile pour conversion mm)
  cellPt: { width: null, height: null },

  // --- historique
  historyPast: [],
  historyFuture: [],
  canUndo: false,
  canRedo: false,

  // --- helpers historique
  _pushHistory(prev) {
    gesteEnCours = null;
    const past = get().historyPast;
    const nextPast = [...past, prev].slice(-HISTORY_LIMIT);
    set({
      historyPast: nextPast,
      historyFuture: [],
      canUndo: nextPast.length > 0,
      canRedo: false,
    });
  },

  _afterUndoRedo({ elements, selectedId, historyPast, historyFuture }) {
    gesteEnCours = null;
    set({
      elements,
      selectedId,
      historyPast,
      historyFuture,
      canUndo: historyPast.length > 0,
      canRedo: historyFuture.length > 0,
    });
  },

  // --- actions d'historique
  undo() {
    const state = get();
    if (state.historyPast.length === 0) return;

    const prev = state.historyPast[state.historyPast.length - 1];
    const newPast = state.historyPast.slice(0, -1);
    const current = snapshotOf(state);
    const newFuture = [...state.historyFuture, current].slice(-HISTORY_LIMIT);

    state._afterUndoRedo({
      elements: prev.elements,
      selectedId: prev.selectedId,
      historyPast: newPast,
      historyFuture: newFuture,
    });
  },

  redo() {
    const state = get();
    if (state.historyFuture.length === 0) return;

    const next = state.historyFuture[state.historyFuture.length - 1];
    const newFuture = state.historyFuture.slice(0, -1);
    const current = snapshotOf(state);
    const newPast = [...state.historyPast, current].slice(-HISTORY_LIMIT);

    state._afterUndoRedo({
      elements: next.elements,
      selectedId: next.selectedId,
      historyPast: newPast,
      historyFuture: newFuture,
    });
  },

  // --- mutations (poussent dans l'historique)
  // `index` (facultatif) : le rang du nouveau calque, 0 = tout dessous. Sans
  // lui, au-dessus de tout. Un seul pas d'historique dans les deux cas — c'est
  // ce qui pose un décor généré SOUS les textes (`lib/embellir.ts`).
  addElement: (element, { index } = {}) =>
    set((state) => {
      state._pushHistory(snapshotOf(state));

      // 🆕 Générer un ID vraiment unique
      const uniqueId = element.id || `el-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const nouveau = {
        ...element,
        id: uniqueId, // 🆕 Utiliser l'ID unique
        visible: true,
        locked: false,
      };
      const rang = Number.isInteger(index) ? Math.max(0, Math.min(state.elements.length, index)) : state.elements.length;

      return {
        elements: [...state.elements.slice(0, rang), nouveau, ...state.elements.slice(rang)],
      };
    }),

  // AJOUT depuis un panneau : centré dans le canvas ACTUEL (voir
  // `utils/placement.js`). `taille` impose le cadre quand le panneau le
  // connaît mieux (fiche, texte mesuré par Konva — le store n'importe pas
  // Konva, pour rester testable sous Node). La restauration d'un template passe par
  // `addElement`, qui garde les positions enregistrées.
  addElementCentre: (element, taille) => {
    const state = get();
    const pos = placerAuCentre(element, {
      canvas: state.canvasSize,
      elements: state.elements,
      taille,
    });
    state.addElement({ ...element, ...pos });
  },

  updateElement: (id, updates) =>
    set((state) => {
      // Un curseur tenu = une seule étape : l'état d'AVANT le geste
      const cle = cleGeste(id, updates);
      const t = Date.now();
      if (!prolongeGeste(gesteEnCours, cle, t)) state._pushHistory(snapshotOf(state));
      gesteEnCours = { cle, t };
      return {
        elements: state.elements.map((el) => (el.id === id ? { ...el, ...updates } : el)),
      };
    }),

  /**
   * Plusieurs éléments d'un coup, en UN pas d'historique : `parId` =
   * `{ id: mises à jour }` (`utils/majSelection.js`). Même règle de geste que
   * `updateElement` — un curseur tenu sur trois éléments reste un seul pas —,
   * la clé portant tous les ids et tous les champs.
   */
  updateElements: (parId) =>
    set((state) => {
      const ids = Object.keys(parId ?? {}).sort();
      if (!ids.length) return {};
      const champs = {};
      for (const id of ids) for (const cle of Object.keys(parId[id])) champs[cle] = true;
      const cle = cleGeste(ids.join('+'), champs);
      const t = Date.now();
      if (!prolongeGeste(gesteEnCours, cle, t)) state._pushHistory(snapshotOf(state));
      gesteEnCours = { cle, t };
      return { elements: state.elements.map((el) => (parId[el.id] ? { ...el, ...parId[el.id] } : el)) };
    }),

  deleteElement: (id) =>
    set((state) => {
      state._pushHistory(snapshotOf(state));
      return {
        elements: state.elements.filter((el) => el.id !== id),
        selectedId: state.selectedId === id ? null : state.selectedId,
      };
    }),

  // Supprime plusieurs éléments en UNE étape d'historique (un seul Ctrl+Z).
  deleteElements: (ids) =>
    set((state) => {
      const retires = new Set(ids);
      if (!state.elements.some((el) => retires.has(el.id))) return {};
      state._pushHistory(snapshotOf(state));
      return {
        elements: state.elements.filter((el) => !retires.has(el.id)),
        selectedId: null,
        extraIds: [],
        cropId: null,
      };
    }),

  // Remplace la sélection (lasso) : le premier devient l'élément principal.
  setSelection: (ids) =>
    set({ selectedId: ids[0] ?? null, extraIds: ids.slice(1), cropId: null }),

  duplicateElement: (id) =>
    set((state) => {
      const element = state.elements.find((el) => el.id === id);
      if (!element) return state;
      state._pushHistory(snapshotOf(state));

      const newElement = {
        ...element,
        id: `el-${Date.now()}`,
        x: (element.x || 0) + 20,
        y: (element.y || 0) + 20,
      };

      return {
        elements: [...state.elements, newElement],
        selectedId: newElement.id,
      };
    }),

  // --- style copié (utils/styleCopie.js) : en mémoire tant que l'app tourne
  styleCopie: null,
  copierStyle: (id) => {
    const el = get().elements.find((e) => e.id === id);
    if (el) set({ styleCopie: extraireStyle(el) });
  },
  // Colle sur chaque élément de `ids` ce qui lui est applicable, en UNE étape
  // d'historique. Les éléments verrouillés sont épargnés.
  collerStyle: (ids) =>
    set((state) => {
      if (!state.styleCopie) return {};
      const cibles = new Set(ids);
      let change = false;
      const elements = state.elements.map((el) => {
        if (!cibles.has(el.id) || el.locked) return el;
        const maj = styleApplicable(state.styleCopie, el);
        if (!Object.keys(maj).length) return el;
        change = true;
        // Un tracé qui change d'épaisseur ou de contour change de cadre : ses
        // points gardés sont rejoués (`redessiner`), sinon le trait serait coupé
        if (el.type === 'dessin') return { ...el, ...(redessiner(el, maj) ?? maj) };
        return { ...el, ...maj };
      });
      if (!change) return {};
      state._pushHistory(snapshotOf(state));
      return { elements };
    }),

  // Profondeur : 'avant' | 'arriere' | 'devant' | 'derriere', en UNE étape.
  deplacerEnProfondeur: (ids, sens) =>
    set((state) => {
      const elements = reordonner(state.elements, ids, sens);
      if (elements === state.elements) return {};
      state._pushHistory(snapshotOf(state));
      return { elements };
    }),

  // REMPLIR LE CANVAS (`cadreDuCanvas`) : l'élément couvre tout le canvas.
  ajusterAuCanvas: (id) =>
    set((state) => {
      const el = state.elements.find((e) => e.id === id);
      if (!el) return {};
      state._pushHistory(snapshotOf(state));
      const maj = cadreDuCanvas(el, state.canvasSize);
      return { elements: state.elements.map((e) => (e.id === id ? { ...e, ...maj } : e)) };
    }),

  // FOND : un seul par document, `role: 'fond'`, TOUJOURS le premier calque,
  // verrouillé (il ne part pas sous la souris) et à la taille du canvas.
  // `poserFond(props)` crée un rectangle de fond ou met à jour le fond
  // existant ; `mettreEnFond(id)` fait d'un élément (une image, souvent) le
  // fond, l'ancien fond redevenant un élément ordinaire.
  poserFond: (props) =>
    set((state) => {
      state._pushHistory(snapshotOf(state));
      const fond = fondDe(state.elements);
      if (fond) {
        return { elements: state.elements.map((e) => (e.id === fond.id ? { ...e, ...props } : e)) };
      }
      const nouveau = {
        id: `fond-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        type: 'shape',
        shape: 'rectangle',
        name: 'Fond',
        role: 'fond',
        fill: '#ffffff',
        stroke: '',
        strokeWidth: 0,
        cornerRadius: 0,
        ...cadreDuCanvas({ type: 'shape' }, state.canvasSize),
        ...props,
        visible: true,
        locked: true,
      };
      return { elements: [nouveau, ...state.elements] };
    }),

  mettreEnFond: (id) =>
    set((state) => {
      const el = state.elements.find((e) => e.id === id);
      if (!el) return {};
      state._pushHistory(snapshotOf(state));
      const fond = { ...el, ...cadreDuCanvas(el, state.canvasSize), role: 'fond', locked: true };
      const autres = state.elements
        .filter((e) => e.id !== id)
        .map((e) => (e.role === 'fond' ? { ...e, role: undefined, locked: false } : e));
      return { elements: [fond, ...autres], selectedId: null, extraIds: [] };
    }),

  retirerFond: () =>
    set((state) => {
      const fond = fondDe(state.elements);
      if (!fond) return {};
      state._pushHistory(snapshotOf(state));
      return { elements: state.elements.filter((e) => e.id !== fond.id) };
    }),

  /**
   * Déplace un calque. `geste` (`nouveauGeste()`, pris au début d'un glisser)
   * regroupe tous les crans du glisser en UN pas d'historique — l'état d'avant
   * le geste —, et le retire si le calque revient à sa place : ce qu'on
   * pouvait rétablir avant le geste l'est de nouveau. Sans `geste`, un appel
   * est un pas.
   */
  moveElement: (fromIndex, toIndex, { geste } = {}) =>
    set((state) => {
      const newElements = [...state.elements];
      const [moved] = newElements.splice(fromIndex, 1);
      newElements.splice(toIndex, 0, moved);
      if (geste == null) {
        state._pushHistory(snapshotOf(state));
        return { elements: newElements };
      }

      const cle = cleGesteTenu('ordre', geste);
      const t = Date.now();
      const prec = prolongeGeste(gesteEnCours, cle, t, SANS_DELAI) ? gesteEnCours : null;
      const depart = prec ? prec.depart : snapshotOf(state);
      const futur = prec ? prec.futur : state.historyFuture;
      const revenu = memeOrdre(newElements, depart.elements);
      const action = pasDuGesteTenu({ pose: !!prec?.pose, revenu });

      let historique = {};
      if (action === 'poser') state._pushHistory(depart);
      if (action === 'retirer') {
        const historyPast = state.historyPast.slice(0, -1);
        historique = { historyPast, historyFuture: futur, canUndo: historyPast.length > 0, canRedo: futur.length > 0 };
      }
      // Après `_pushHistory`, qui termine tout geste en cours
      gesteEnCours = { cle, t, depart, futur, pose: !revenu };
      return { elements: revenu ? depart.elements : newElements, ...historique };
    }),

  // --- sélection
  selectElement: (id) =>
    set((state) => ({
      selectedId: id,
      extraIds: [],
      cropId: state.cropId === id ? state.cropId : null,
    })),
  // Maj+clic : ajoute l'élément à la sélection, ou l'en retire s'il y est.
  toggleSelection: (id) =>
    set((state) => {
      const ids = idsSelectionnes(state);
      if (!ids.length) return { selectedId: id, extraIds: [], cropId: null };
      if (ids.includes(id)) {
        const reste = ids.filter((x) => x !== id);
        return { selectedId: reste[0] ?? null, extraIds: reste.slice(1), cropId: null };
      }
      return { selectedId: id, extraIds: ids, cropId: null };
    }),
  clearSelection: () => set({ selectedId: null, extraIds: [], cropId: null }),
  // Cadre de sélection masqué : AFFICHAGE seul, la sélection reste en place.
  // `cadreMasque` est l'interrupteur (bouton, touche H) ; `cadreMasqueGeste`
  // dure le temps qu'on tient un curseur de réglage. Ni historique, ni template.
  cadreMasque: false,
  cadreMasqueGeste: false,
  basculerCadreMasque: () => set((state) => ({ cadreMasque: !state.cadreMasque })),
  setCadreMasqueGeste: (v) => set({ cadreMasqueGeste: !!v }),
  // OUTIL DESSIN (`utils/dessin.js`), comme `tool` / `toolOptions` de
  // PocketStick : ni historique, ni template. Activer le dessin quitte le
  // recadrage et vide la sélection.
  outilDessin: false,
  reglagesDessin: { ...DRAW_DEFAULTS },
  setOutilDessin: (actif) =>
    set(actif ? { outilDessin: true, selectedId: null, extraIds: [], cropId: null } : { outilDessin: false }),
  setReglagesDessin: (reglages) => set((state) => ({ reglagesDessin: { ...state.reglagesDessin, ...reglages } })),
  // Fin d'un tracé : un élément `dessin`, une entrée d'historique, sélection inchangée.
  // `pression` : le calque a relevé la pression réelle du stylet (`pressionReelle`).
  ajouterDessin: (points, { pression = false } = {}) => {
    const el = elementDessin(points, { ...get().reglagesDessin, pression });
    if (el) get().addElement(el);
    return el;
  },
  // Lot 2 « Améliorer les dessins » : le tracé devient une forme libre, en
  // un seul pas d'historique, même id (`utils/formeLibre.js`)
  fermerDessin: (id) => {
    const maj = formeDepuisDessin(get().elements.find((e) => e.id === id));
    if (maj) get().updateElement(id, maj);
    return !!maj;
  },
  startCrop: (id) =>
    set((state) => {
      const el = state.elements.find((e) => e.id === id);
      // Contenir : l'image est entière, il n'y a rien à recadrer
      return el?.type === 'image' && !el.locked && el.fit !== 'contain' ? { selectedId: id, cropId: id } : {};
    }),
  stopCrop: () => set({ cropId: null }),

  // --- data (ne pollue pas l'historique des éléments)
  // `source` est ignoré : la source découle des produits (`sourceDerivee`).
  setDataSource: (_source, product = null) =>
    set((state) => {
      const suite = selectionDepuis(product);
      return { ...suite, produitsParId: avecEpingles(state, suite.produitsParId) };
    }),

  setSelectedProducts: (products) =>
    set((state) => {
      const suite = selectionDepuis(products);
      return { ...suite, produitsParId: avecEpingles(state, suite.produitsParId) };
    }),

  // --- produits épinglés
  /** Choisit le produit dont parle l'onglet « Infos produit ». `null` : celui
   *  de la page. Un objet `ProduitAffiche` : il entre dans le cache — PAS au
   *  tirage — et devient la cible. Un id : un produit déjà connu du cache. */
  choisirProduitCible: (product) =>
    set((state) => {
      if (!product) return { produitCible: null };
      const id = typeof product === 'string' ? product : product._id;
      if (!id) return {};
      // Un produit du tirage : c'est le produit de la page, pas une épingle
      if (state.selectedProductIds.includes(id)) return { produitCible: null };
      if (typeof product === 'string') return { produitCible: id };
      return { produitCible: id, produitsParId: { ...state.produitsParId, [id]: product } };
    }),

  /** Met un produit dans le cache sans toucher ni au tirage ni à la cible
   *  (épingler un élément existant à un produit qu'on vient de chercher). */
  memoriserProduit: (product) =>
    set((state) =>
      product?._id ? { produitsParId: { ...state.produitsParId, [product._id]: product } } : {}
    ),

  /** Tous les éléments épinglés à `ancienId` parlent de `product`, en UN pas
   *  d'historique. Refaire un pack avec d'autres produits, ou réparer une
   *  affiche dont un produit n'existe plus. */
  remplacerProduitEpingle: (ancienId, product) => {
    const id = product?._id;
    if (!id || !ancienId || id === ancienId) return;
    const state = get();
    const maj = remplacementProduit(state.elements, ancienId, id);
    set({
      produitsParId: { ...state.produitsParId, [id]: product },
      ...(state.produitCible === ancienId ? { produitCible: id } : {}),
    });
    if (Object.keys(maj).length) get().updateElements(maj);
  },

  // --- tirage
  /** AJOUTE au tirage ; un produit déjà présent gagne un exemplaire. */
  ajouterAuTirage: (products) =>
    set((state) => {
      const liste = (Array.isArray(products) ? products : products ? [products] : []).filter(
        (p) => p && typeof p === 'object' && p._id
      );
      if (!liste.length) return {};
      const ids = [...state.selectedProductIds];
      const parId = { ...state.produitsParId };
      const quantites = { ...state.quantites };
      for (const p of liste) {
        if (ids.includes(p._id)) quantites[p._id] = quantiteValide((quantites[p._id] ?? 1) + 1);
        else ids.push(p._id);
        parId[p._id] = p;
      }
      return {
        selectedProductIds: ids,
        produitsParId: parId,
        quantites,
        dataSource: sourceDerivee(ids),
        ...deriverProduits(ids, parId, state.currentProductIndex),
      };
    }),

  /** `id` null : la quantité « sans produit ». */
  setQuantite: (id, n) =>
    set((state) => {
      if (id == null) return { quantiteSansProduit: quantiteValide(n) };
      if (!state.selectedProductIds.includes(id)) return {};
      return { quantites: { ...state.quantites, [id]: quantiteValide(n) } };
    }),

  retirerDuTirage: (id) =>
    set((state) => {
      if (!state.selectedProductIds.includes(id)) return {};
      const courant = state.selectedProductIds[state.currentProductIndex];
      const ids = state.selectedProductIds.filter((x) => x !== id);
      const { [id]: _p, ...reste } = state.produitsParId;
      const { [id]: _q, ...quantites } = state.quantites;
      // Épinglé sur l'affiche, il reste dans le cache — et signalé s'il a disparu
      const suite = { ...state, selectedProductIds: ids };
      const parId = avecEpingles(suite, reste);
      const encoreSuivi = idsSuivis(suite).includes(id);
      return {
        selectedProductIds: ids,
        produitsParId: parId,
        quantites,
        produitsDisparus: state.produitsDisparus.filter((x) => x !== id || encoreSuivi),
        dataSource: sourceDerivee(ids),
        ...deriverProduits(ids, parId, Math.max(0, ids.indexOf(courant))),
      };
    }),

  setFormatTirage: (format) => set({ formatTirage: format === 'planche' ? 'planche' : 'page' }),

  /**
   * Relecture des produits affichés (temps réel, retour sur la page). Remplace
   * la projection des ids encore présents ; les `disparus` gardent leur
   * dernière valeur. Un produit inchangé garde SA référence : le canvas ne
   * rerend pas pour rien, et rien n'est remonté — les clés Konva ne dépendent
   * que de l'élément et de l'index (`KonvaCanvas.jsx`).
   */
  synchroniserProduits: (produits, disparus = []) =>
    set((state) => {
      const ids = state.selectedProductIds;
      // Le tirage ET les produits épinglés sur l'affiche (`idsSuivis`)
      const suivis = idsSuivis(state);
      const parId = { ...state.produitsParId };
      let change = false;
      for (const p of produits ?? []) {
        if (!p?._id || !suivis.includes(p._id)) continue;
        if (!memeProduit(parId[p._id], p)) {
          parId[p._id] = p;
          change = true;
        }
      }
      const perdus = (disparus ?? []).filter((id) => suivis.includes(id));
      const disparusChange =
        perdus.length !== state.produitsDisparus.length ||
        perdus.some((id, i) => state.produitsDisparus[i] !== id);
      if (!change && !disparusChange) return {};
      return {
        produitsParId: parId,
        produitsDisparus: perdus,
        ...(change ? deriverProduits(ids, parId, state.currentProductIndex) : {}),
      };
    }),

  /** Retire du TIRAGE les produits qui n'existent plus. Un produit disparu
   *  encore épinglé sur l'affiche reste signalé : il se remplace ou se supprime
   *  depuis « Infos produit », pas ici — on ne touche pas au dessin. */
  retirerProduitsDisparus: () =>
    set((state) => {
      if (!state.produitsDisparus.length) return {};
      const retires = new Set(state.produitsDisparus);
      const courant = state.selectedProductIds[state.currentProductIndex];
      const ids = state.selectedProductIds.filter((id) => !retires.has(id));
      const tirage = {};
      for (const id of ids) if (state.produitsParId[id]) tirage[id] = state.produitsParId[id];
      const suite = { ...state, selectedProductIds: ids };
      const parId = avecEpingles(suite, tirage);
      const encoreSuivis = idsSuivis(suite);
      const index = Math.max(0, ids.indexOf(courant));
      const quantites = {};
      for (const id of ids) if (state.quantites[id] != null) quantites[id] = state.quantites[id];
      return {
        selectedProductIds: ids,
        produitsParId: parId,
        produitsDisparus: state.produitsDisparus.filter((id) => encoreSuivis.includes(id)),
        quantites,
        dataSource: sourceDerivee(ids),
        ...deriverProduits(ids, parId, index),
      };
    }),

  // 🆕 Navigation entre produits
  goToNextProduct: () =>
    set((state) => {
      const n = state.selectedProductIds.length;
      if (n <= 1) return {};
      return {
        ...SANS_SELECTION,
        ...deriverProduits(state.selectedProductIds, state.produitsParId, (state.currentProductIndex + 1) % n),
      };
    }),

  goToPreviousProduct: () =>
    set((state) => {
      const n = state.selectedProductIds.length;
      if (n <= 1) return {};
      return {
        ...SANS_SELECTION,
        ...deriverProduits(state.selectedProductIds, state.produitsParId, (state.currentProductIndex - 1 + n) % n),
      };
    }),

  goToProductIndex: (index) =>
    set((state) => {
      if (state.selectedProductIds.length === 0) return {};
      const suite = deriverProduits(state.selectedProductIds, state.produitsParId, index);
      // Recliquer la page affichée ne désélectionne pas
      return suite.currentProductIndex === state.currentProductIndex ? suite : { ...SANS_SELECTION, ...suite };
    }),

  /** Nouveau document. `garderProduits` : le tirage survit (quantités
   *  comprises) ; sinon il est vidé. La question est posée par `LabelPage`. */
  startNewDocument: ({ garderProduits = false } = {}) =>
    set((state) => {
      state._pushHistory(snapshotOf(state));
      return {
        elements: [],
        selectedId: null,
        extraIds: [],
        cropId: null,
        ...(garderProduits ? {} : { ...selectionDepuis(null), quantiteSansProduit: 1 }),
        produitCible: null,
        currentTemplateName: 'Nouveau',
        currentTemplateId: null,
        historyPast: [],
        historyFuture: [],
        canUndo: false,
        canRedo: false,
      };
    }),

  currentTemplateName: null,
  currentTemplateId: null, // 💾 ID du template chargé

  setCurrentTemplateName: (name) => set({ currentTemplateName: name }),
  setCurrentTemplateId: (id) => set({ currentTemplateId: id }),

  // Vide le DESSIN seulement : charger un template ne touche pas au tirage
  // (le template est un modèle, le tirage dit qui l'imprime).
  clearCanvas: () =>
    set((state) => {
      state._pushHistory(snapshotOf(state));
      return {
        elements: [],
        selectedId: null,
        extraIds: [],
        cropId: null,
      };
    }),

  // 🔄 Réinitialise l'historique (pour chargement de template)
  resetHistory: () =>
    set({
      historyPast: [],
      historyFuture: [],
      canUndo: false,
      canRedo: false,
    }),

  // --- zoom & canvas
  setZoom: (zoom) => set({ zoom: Math.max(0.1, Math.min(3, zoom)) }),
  zoomIn: () => set((state) => ({ zoom: Math.min(3, state.zoom + 0.1) })),
  zoomOut: () => set((state) => ({ zoom: Math.max(0.1, state.zoom - 0.1) })),
  resetZoom: () => set({ zoom: 1 }),

  // NB: changer la taille du canvas ne touche pas l'historique des éléments
  setCanvasSize: (width, height) => set({ canvasSize: { width, height } }),

  // --- verrou “canvas = taille de cellule”
  setLockCanvasToSheetCell: (lock) => set({ lockCanvasToSheetCell: !!lock }),

  // --- méta planche & taille de cellule (pour unités mm dans les panneaux)
  setSheetMeta: (meta) =>
    set({
      sheetMeta: {
        id: meta?.id ?? null,
        widthPt: meta?.widthPt ?? null,
        heightPt: meta?.heightPt ?? null,
        rows: meta?.rows ?? null,
        cols: meta?.cols ?? null,
        margin: meta?.margin ?? null,
        spacing: meta?.spacing ?? null,
      },
    }),

  setCellPt: (w, h) => set({ cellPt: { width: w ?? null, height: h ?? null } }),

  // --- setters pour sheetSettings (persistants)
  setSheetSettings(partial) {
    const prev = get().sheetSettings;
    set({ sheetSettings: { ...prev, ...(partial || {}) } });
  },
  setSelectedSheetId(id) {
    const prev = get().sheetSettings;
    set({ sheetSettings: { ...prev, selectedSheetId: id } });
  },
}));

export default useLabelStore;
