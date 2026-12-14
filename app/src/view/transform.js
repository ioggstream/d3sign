/**
 * Graph model → ViewSpec: what the diagram view draws, before any geometry
 * (docs/adr/0048-diagram-view-rewrite.md D5).
 *
 * The view transforms — filters, fold, collapse artifact paths, location pins,
 * two-way merge, swap — already live, pure and tested, in `toCytoscapeElements`.
 * This module reshapes its output into a tree the layout can read without
 * knowing Cytoscape's element format. When Cytoscape is removed, that function
 * moves here.
 *
 * A ViewSpec is:
 *
 * - `nodes`: `Map<id, ViewNode>`, where a ViewNode is the element data
 *   (`id`, `displayId`, `name`, `rdfType`, `typeName`, `typeNames`,
 *   `coreCategory`, `location`, `offensive`, `folded`, `foldNote`,
 *   `isContainer`, `parent`) plus `children: id[]`;
 * - `roots`: ids of the nodes with no drawn parent, in emission order;
 * - `edges`: the edge element data (`id`, `source`, `target`, `label`, `kind`,
 *   `predicate`, `bidirectional`, `derived`, `collapsed`, `readFlow`,
 *   `sourceEffect`, `targetEffect`, …);
 * - `stats`: shown versus total nodes and links.
 */

import { toCytoscapeElements } from '../viz/toCytoscape.js';

/** Every predicate and link kind visible, nothing folded, every link as written. */
export function defaultFilterState(model) {
  return {
    visiblePredicates: new Set(model.edges.map((e) => e.predicate)),
    visibleKinds: new Set(model.edges.map((e) => e.kind)),
    direction: new Map(),
    foldedNodes: new Set(),
  };
}

export function toViewSpec(model, filterState = defaultFilterState(model), viewOptions = {}) {
  const { elements, stats } = toCytoscapeElements(model, filterState, viewOptions);

  const nodes = new Map();
  const edges = [];
  for (const { data } of elements) {
    if (data.source !== undefined) edges.push(data);
    else nodes.set(data.id, { ...data, children: [] });
  }

  const roots = [];
  for (const node of nodes.values()) {
    const parent = node.parent !== undefined ? nodes.get(node.parent) : undefined;
    if (parent) parent.children.push(node.id);
    else roots.push(node.id);
  }

  return { nodes, roots, edges, stats };
}
