/**
 * One drawing of the diagram view, answering the calls viz/graphPaneGrid.js makes
 * on a Cytoscape pane (docs/adr/0048-diagram-view-rewrite.md).
 *
 * Same API as `createGraphPane`, so the grid, the header chips, the panels, the
 * keyboard and split view keep working unchanged while the two renderers coexist.
 * The pipeline per update: graph model → `toViewSpec` → `layoutView` (elkjs) →
 * `createDiagramView` (SVG).
 *
 * Not supported here, by decision (ADR 0048 "Dropped"): dragging nodes, the
 * flow-root pin (`setFlowRoot` answers false, and the shell says so).
 */

import ELK from 'elkjs/lib/elk.bundled.js';
import { toViewSpec } from './transform.js';
import { layoutView, DIRECTIONS } from './layout/elkGraph.js';
import { canvasMeasure } from './layout/measure.js';
import { PRODUCT_CATALOG } from './productLogos.js';
import { createDiagramView } from './render/svgView.js';
import { createContextMenu, createSearchBar, flashEdgeError } from '../viz/graphPane.js';
import { edgeMenuItems, nodeMenuItems } from '../viz/nodeMenu.js';
import { matchNodes } from '../viz/nodeSearch.js';
import { directionalFlow } from '../viz/pathFocus.js';
import { loadIconSet } from '../viz/icons.js';
import { timed, timedAsync } from '../profile.js';

/** Layout ids the grid hands to this pane rather than to Cytoscape. */
export const DIAGRAM_LAYOUTS = [
  { id: 'diagram:architecture', label: 'Architecture', style: 'architecture' },
  { id: 'diagram:dataflow', label: 'Data flow', style: 'dataflow' },
];

export const isDiagramLayout = (id) => DIAGRAM_LAYOUTS.some((layout) => layout.id === id);

const PATH_FOCUS_DIRECTIONS = new Set(['outgoing', 'incoming']);

let sharedElk = null;
const elkInstance = () => (sharedElk ??= new ELK());

/** What the shell is told about a selection — the shape graphPane.js reports. */
function selectionOf(type, data) {
  if (!data) return null;
  if (type === 'edge') {
    return {
      kind: 'edge',
      id: data.id,
      predicate: data.predicate,
      label: data.label,
      source: data.source,
      target: data.target,
      invertible: Boolean(data.invertible),
      data,
    };
  }
  return { kind: 'node', id: data.id, foldable: Boolean(data.foldable), folded: Boolean(data.folded) };
}

/** Same relation after a rebuild: written predicate and the unordered endpoint pair. */
function sameRelation(a, b) {
  if (a.predicate !== b.predicate) return false;
  return [a.source, a.target].sort().join('\u0001') === [b.source, b.target].sort().join('\u0001');
}

export function createDiagramPane(host, options = {}) {
  const {
    prefs: initialPrefs,
    layoutId = DIAGRAM_LAYOUTS[0].id,
    rotationSteps = 0,
    onSelectionChange,
    onShowInfo,
    onShowEdgeInfo,
    onShowOutgoingFlow,
    onShowIncomingFlow,
    onStepOutgoingFlow,
    onStepIncomingFlow,
    onFoldToggle,
    onGoToSource,
    canGoToSource,
    onGoToEdgeSource,
    canGoToEdgeSource,
    onSwapDirection,
    onQuery,
  } = options;

  let prefs = initialPrefs ?? {};
  let style = DIAGRAM_LAYOUTS.find((l) => l.id === layoutId)?.style ?? 'architecture';
  let directionIndex = ((rotationSteps % 4) + 4) % 4;
  let lastInput = null; // { model, filterState }
  let spec = null;
  let selected = null; // { type, data }
  let pathFocus = null;
  let search = null;
  let iconSet = null;
  let runToken = 0;
  const measure = canvasMeasure();

  const view = createDiagramView(host, { onEvent: handleEvent });
  const contextMenu = createContextMenu(host);
  const searchBar = createSearchBar(host, {
    onInput: runSearch,
    onStep: stepSearch,
    onCommit: commitSearch,
    onClose: closeSearch,
  });

  loadIconSet().then((set) => {
    iconSet = set;
    if (set && spec) relayout();
  });

  const closeMenuOnEscape = (event) => {
    if (event.key === 'Escape') contextMenu.close();
  };
  document.addEventListener('keydown', closeMenuOnEscape);

  // ---- selection --------------------------------------------------------------

  function setSelection(type, data, { report = true } = {}) {
    selected = data ? { type, data } : null;
    view.select(type, data?.id ?? null);
    if (report) onSelectionChange?.(selectionOf(type, data));
  }

  function nodeData(id) {
    return spec?.nodes.get(id) ?? null;
  }

  function edgeData(id) {
    return spec?.edges.find((e) => e.id === id) ?? null;
  }

  function handleEvent({ action, type, id, event }) {
    if (action === 'select') {
      contextMenu.close();
      if (type === 'background') setSelection(null, null);
      else setSelection(type, type === 'node' ? nodeData(id) : edgeData(id));
      return;
    }
    if (action === 'open') {
      if (type === 'node') onShowInfo?.(nodeData(id));
      else if (type === 'edge') onShowEdgeInfo?.(edgeData(id));
      return;
    }
    if (action === 'menu') {
      const items =
        type === 'node'
          ? nodeMenuItems(nodeData(id), {
              onFoldToggle,
              onGoToSource,
              canGoToSource,
              onShowInfo,
              onShowOutgoingFlow,
              onShowIncomingFlow,
              onStepOutgoingFlow,
              onStepIncomingFlow,
              onQuery,
            })
          : type === 'edge'
            ? edgeMenuItems(edgeData(id), { onSwapDirection, onGoToEdgeSource, canGoToEdgeSource, onShowEdgeInfo })
            : [];
      if (!items.length) {
        contextMenu.close();
        return;
      }
      const rect = host.getBoundingClientRect();
      contextMenu.open({ x: event.clientX - rect.left, y: event.clientY - rect.top }, items);
    }
  }

  // ---- layout -----------------------------------------------------------------

  function layoutPrefs() {
    return {
      style,
      direction: DIRECTIONS[directionIndex],
      spacing: prefs.nodeSpacing ?? 30,
      edgeLabels: prefs.edgeLabels ?? true,
      flattenContainers: Boolean(prefs.flattenContainers),
      nameOnly: prefs.labelDetail === 'name',
      productCatalog: prefs.productLogos ? PRODUCT_CATALOG : null,
      measure,
    };
  }

  /** Lays out the current spec; a newer call makes an older result stale. */
  async function relayout({ anchor = null } = {}) {
    if (!spec) return;
    const token = ++runToken;
    const current = spec;
    let geometry;
    try {
      geometry = await timedAsync(`layoutView ${style}`, () => layoutView(elkInstance(), current, layoutPrefs()));
    } catch (error) {
      if (token === runToken) flashEdgeError(host, `Layout failed: ${error.message ?? error}`);
      return;
    }
    if (token !== runToken) return;
    timed('svg render', () =>
      view.render(current, geometry, { iconSet: prefs.nodeStyle === 'dot' ? null : iconSet, anchor }),
    );
    host.dataset.layouts = String(Number(host.dataset.layouts ?? 0) + 1);
    applyPathFocus();
    if (search) runSearch(search.query);
  }

  function rebuild({ anchorNode = null } = {}) {
    if (!lastInput) return null;
    spec = timed('toViewSpec', () =>
      toViewSpec(lastInput.model, lastInput.filterState, {
        collapseArtifactPaths: prefs.collapseArtifactPaths,
        orientByFlow: prefs.orientByFlow,
        readsAsDataFlow: prefs.readsAsDataFlow,
        locationView: prefs.locationView,
      }),
    );

    // Keep the selection on what it was, if it is still drawn.
    if (selected?.type === 'node') {
      const data = spec.nodes.get(selected.data.id);
      selected = data ? { type: 'node', data } : null;
    } else if (selected?.type === 'edge') {
      const data = spec.edges.find((e) => sameRelation(e, selected.data));
      selected = data ? { type: 'edge', data } : null;
    }
    onSelectionChange?.(selected ? selectionOf(selected.type, selected.data) : null);

    relayout({ anchor: anchorNode }).then(() => {
      if (selected) view.select(selected.type, selected.data.id);
    });
    return spec.stats;
  }

  // ---- search -----------------------------------------------------------------

  function records() {
    return spec ? [...spec.nodes.values()].map(({ id, displayId, name }) => ({ id, displayId, name })) : [];
  }

  function runSearch(query) {
    search = { query, matches: matchNodes(records(), query), index: 0 };
    view.highlight(query.trim() ? new Set(search.matches) : null);
    searchBar.setCount(search.matches.length, 0);
  }

  function stepSearch(delta) {
    if (!search?.matches.length) return;
    const total = search.matches.length;
    // 1-based; 0 means "not landed yet", so the first step lands on the first or last hit.
    if (search.index === 0) search.index = delta > 0 ? 1 : total;
    else search.index = ((((search.index - 1 + delta) % total) + total) % total) + 1;
    view.focus(search.matches[search.index - 1]);
    searchBar.setCount(total, search.index);
  }

  function commitSearch() {
    const id = search?.matches[(search.index || 1) - 1];
    closeSearch();
    if (!id) return;
    setSelection('node', nodeData(id));
    view.focus(id);
  }

  function closeSearch() {
    search = null;
    searchBar.close();
    view.highlight(null);
  }

  // ---- path focus -------------------------------------------------------------

  function applyPathFocus() {
    if (!pathFocus || !spec) return;
    const { nodeId, direction, maxDepth } = pathFocus;
    if (!spec.nodes.has(nodeId)) {
      pathFocus = null;
      view.highlight(null);
      return;
    }
    const focused = directionalFlow([...spec.nodes.keys()], spec.edges, nodeId, direction, { maxDepth });
    pathFocus.truncated = focused.truncated;
    view.highlight(focused.nodeIds, focused.edgeIds);
  }

  // ---- API (mirrors viz/graphPane.js) -----------------------------------------

  return {
    update(model, filterState, { anchorNode } = {}) {
      lastInput = { model, filterState };
      return rebuild({ anchorNode });
    },
    setLayout(id) {
      const next = DIAGRAM_LAYOUTS.find((l) => l.id === id);
      if (!next || next.style === style) return;
      style = next.style;
      relayout();
    },
    setPrefs(next) {
      const transformChanged = ['collapseArtifactPaths', 'orientByFlow', 'readsAsDataFlow', 'locationView'].some(
        (key) => next[key] !== prefs[key],
      );
      prefs = next;
      if (transformChanged) rebuild();
      else relayout({ anchor: selected?.type === 'node' ? selected.data.id : null });
    },
    viewAnchorNode() {
      return selected?.type === 'node' ? selected.data.id : null;
    },
    setFlowRoot() {
      return false;
    },
    flowRoot() {
      return null;
    },
    rotate(steps) {
      directionIndex = (((directionIndex + steps) % 4) + 4) % 4;
      relayout();
    },
    resize() {},
    fitView() {
      view.fit();
    },
    destroy() {
      runToken += 1;
      document.removeEventListener('keydown', closeMenuOnEscape);
      view.destroy();
    },
    hasNode(iri) {
      return Boolean(spec?.nodes.has(iri));
    },
    clearSelection() {
      setSelection(null, null, { report: false });
    },
    selectNode(iri) {
      const data = nodeData(iri);
      if (!data) return false;
      setSelection('node', data);
      view.focus(iri);
      return true;
    },
    openSearch() {
      pathFocus = null;
      search = { query: '', matches: [], index: 0 };
      view.highlight(null);
      searchBar.open();
    },
    flashError(message) {
      flashEdgeError(host, message);
    },
    setPathFocus(nodeId, direction, maxDepth = Infinity) {
      if (!PATH_FOCUS_DIRECTIONS.has(direction)) return false;
      if (search) closeSearch();
      pathFocus = { nodeId, direction, maxDepth, truncated: false };
      applyPathFocus();
      return Boolean(pathFocus);
    },
    clearPathFocus() {
      pathFocus = null;
      view.highlight(null);
    },
    hasPathFocus() {
      return Boolean(pathFocus);
    },
    pathFocusReach() {
      if (!pathFocus) return null;
      const { nodeId, direction, maxDepth, truncated } = pathFocus;
      return { nodeId, direction, maxDepth, truncated };
    },
  };
}
