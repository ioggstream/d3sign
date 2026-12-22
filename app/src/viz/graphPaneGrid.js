/**
 * The graph pane as a grid of drawings, one per named graph when the view is split
 * and a single untitled one otherwise (docs/adr/0046-split-view-by-graph.md).
 *
 * Each cell is a whole `createGraphPane` — its own cytoscape instance, menu,
 * tooltips and find bar — because a node keeps its IRI as its id in every cell, and
 * every IRI-keyed feature (folds, path focus, find, go-to-source, the info panel)
 * works unchanged in each. One instance with a frame per graph would have had to
 * suffix every id.
 *
 * The grid answers to the same calls mountGraphView makes on a single pane:
 * - view-wide ones (layout, rotation, preferences, sizing) go to every cell;
 * - node-scoped ones go to the cells that draw the node;
 * - the rest go to the active cell, the one last pointed at.
 * The selection is one element across the grid, so a bare key acts on one thing.
 */
import { createGraphPane } from './graphPane.js';
import { createDiagramPane, isDiagramLayout } from '../view/diagramPane.js';
import { DEFAULT_LAYOUT_ID, gridShape, normalizeSteps } from './layouts.js';

/** The key of the one cell of the merged view, which draws no graph of its own. */
const MERGED_KEY = '';

export function createGraphPaneGrid(
  host,
  { onSelectionChange, prefs, layoutId: initialLayoutId = DEFAULT_LAYOUT_ID, ...paneOptions } = {},
) {
  let layoutId = initialLayoutId;
  let rotationSteps = 0;
  // key → { element, title, pane }, in drawing order.
  const cells = new Map();
  let activeKey = null;
  // The last `update` input, redrawn when a layout change swaps the renderer.
  let lastUpdate = null;
  // Set while the grid itself moves the selection, so the reports that causes are
  // not mistaken for the user's.
  let quiet = false;

  function activePane() {
    return (cells.get(activeKey) ?? cells.values().next().value)?.pane;
  }

  /**
   * A cell's selection report. A user selection in one cell clears the others, so
   * the shell is told about one element; a cell emptying is only news when it is
   * the active one.
   */
  function onCellSelection(key, selection) {
    if (quiet) return;
    if (selection) {
      activeKey = key;
      quiet = true;
      for (const [other, cell] of cells) if (other !== key) cell.pane.clearSelection();
      quiet = false;
    } else if (key !== activeKey) return;
    onSelectionChange?.(selection);
  }

  function createCell(key) {
    const element = document.createElement('section');
    element.className = 'graph-cell';
    const title = document.createElement('div');
    title.className = 'graph-cell-title';
    const canvas = document.createElement('div');
    canvas.className = 'graph-cell-canvas';
    element.append(title, canvas);
    host.appendChild(element);
    // Capture, so the cell is active before cytoscape reports what the press did.
    canvas.addEventListener('mousedown', () => (activeKey = key), true);
    // The diagram view (docs/adr/0048-diagram-view-rewrite.md) answers the same
    // calls, so the grid only has to pick the factory.
    const createPane = isDiagramLayout(layoutId) ? createDiagramPane : createGraphPane;
    const pane = createPane(canvas, {
      ...paneOptions,
      prefs,
      layoutId,
      rotationSteps,
      onSelectionChange: (selection) => onCellSelection(key, selection),
    });
    return { element, title, pane };
  }

  function removeCell(key) {
    const cell = cells.get(key);
    cell.pane.destroy();
    cell.element.remove();
    cells.delete(key);
    if (key === activeKey) {
      activeKey = null;
      onSelectionChange?.(null);
    }
  }

  /** The cells drawing the node with this IRI. */
  function panesDrawing(iri) {
    return [...cells.values()].map((cell) => cell.pane).filter((pane) => pane.hasNode(iri));
  }

  const api = {
    /**
     * Redraws from `entries` (`{ name?, label?, model }[]`, one per cell) and returns
     * the first cell's render stats; the shell counts the split view itself.
     */
    update(entries, filterState, { anchorNode } = {}) {
      lastUpdate = { entries, filterState };
      const keys = entries.map((entry) => entry.name ?? MERGED_KEY);
      for (const key of [...cells.keys()]) if (!keys.includes(key)) removeCell(key);

      const { cols, rows } = gridShape(entries.length);
      host.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      host.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`;
      host.classList.toggle('is-split', keys.some((key) => key !== MERGED_KEY));

      let stats = null;
      entries.forEach((entry, index) => {
        const key = keys[index];
        const cell = cells.get(key) ?? createCell(key);
        cells.set(key, cell);
        // Re-appended in entry order, so the cells follow the document's graphs.
        host.appendChild(cell.element);
        cell.title.textContent = entry.label ?? '';
        cell.title.title = entry.name ?? '';
        cell.title.hidden = key === MERGED_KEY;
      });
      entries.forEach((entry, index) => {
        const { pane } = cells.get(keys[index]);
        // The grid may have just changed shape: measure before laying out, or the
        // layout fits the drawing to the cell's old size.
        pane.resize();
        const cellStats = pane.update(entry.model, filterState, { anchorNode });
        stats ??= cellStats;
      });
      if (!cells.has(activeKey)) activeKey = keys[0] ?? null;
      return stats ?? { nodesShown: 0, nodesTotal: 0, edgesShown: 0, edgesTotal: 0 };
    },
    setLayout(id) {
      const switchesRenderer = isDiagramLayout(id) !== isDiagramLayout(layoutId);
      layoutId = id;
      if (switchesRenderer) {
        // Cytoscape and the diagram view cannot share a cell: rebuild every cell
        // with the other factory and redraw the last input.
        for (const key of [...cells.keys()]) removeCell(key);
        if (lastUpdate) api.update(lastUpdate.entries, lastUpdate.filterState);
        return;
      }
      for (const cell of cells.values()) cell.pane.setLayout(id);
    },
    setPrefs(next) {
      prefs = next;
      for (const cell of cells.values()) cell.pane.setPrefs(next);
    },
    rotate(steps) {
      rotationSteps = normalizeSteps(rotationSteps + steps);
      for (const cell of cells.values()) cell.pane.rotate(steps);
    },
    resize() {
      for (const cell of cells.values()) cell.pane.resize();
    },
    fitView() {
      for (const cell of cells.values()) cell.pane.fitView();
    },
    viewAnchorNode() {
      return activePane()?.viewAnchorNode() ?? null;
    },
    /** False when the layout cannot pin a root, as for a single pane. */
    setFlowRoot(nodeId) {
      return panesDrawing(nodeId)
        .map((pane) => pane.setFlowRoot(nodeId))
        .every(Boolean);
    },
    /**
     * Selects the node in every cell that draws it. The first cell reports it, which
     * makes that cell active and clears the rest; the others then select it quietly.
     */
    selectNode(iri) {
      const [first, ...rest] = panesDrawing(iri);
      if (!first) return false;
      first.selectNode(iri);
      quiet = true;
      for (const pane of rest) pane.selectNode(iri);
      quiet = false;
      return true;
    },
    openSearch() {
      activePane()?.openSearch();
    },
    flashError(message) {
      activePane()?.flashError(message);
    },
    /** A cell without the node drops its old focus rather than keep one about another node. */
    setPathFocus(nodeId, direction, maxDepth) {
      for (const cell of cells.values()) cell.pane.clearPathFocus();
      return panesDrawing(nodeId)
        .map((pane) => pane.setPathFocus(nodeId, direction, maxDepth))
        .some(Boolean);
    },
    clearPathFocus() {
      for (const cell of cells.values()) cell.pane.clearPathFocus();
    },
    hasPathFocus() {
      return [...cells.values()].some((cell) => cell.pane.hasPathFocus());
    },
    /** The active cell's focus, else the first cell that has one. */
    pathFocusReach() {
      const panes = [activePane(), ...[...cells.values()].map((cell) => cell.pane)];
      for (const pane of panes) {
        const reach = pane?.pathFocusReach();
        if (reach) return reach;
      }
      return null;
    },
  };
  return api;
}
