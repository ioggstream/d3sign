/**
 * ViewSpec → ELK graph → Geometry (docs/adr/0048-diagram-view-rewrite.md D1–D3).
 *
 * Pure apart from the ELK call itself: `toElk` and `fromElk` are plain data
 * transforms, and `layoutView` runs them around an injected ELK instance so a
 * test can pass the bundled build and the app a worker.
 *
 * ELK owns all geometry. Nodes go in with their final size (D2), containers as
 * ELK hierarchy, each edge declared in the lowest container holding both ends,
 * and the Geometry is ELK's output made absolute — nothing is moved afterwards.
 *
 * Geometry:
 *
 * - `width`, `height`: the drawing's extent;
 * - `nodes`: `Map<id, { id, x, y, width, height, isContainer, depth, lines,
 *   title }>`, absolute, `depth` 0 for a root;
 * - `edges`: `{ id, source, target, points: {x,y}[], junctions: {x,y}[],
 *   label: { text, x, y, width, height } | null }[]`, absolute, `points` the
 *   polyline from source to target.
 */

import { nodeBox, containerTitle, measureText, LINE_HEIGHT, LABEL_FONT_SIZE } from './measure.js';
import { matchProducts } from '../productLogos.js';

export const STYLES = ['architecture', 'dataflow'];
export const DIRECTIONS = ['RIGHT', 'DOWN', 'LEFT', 'UP'];

/** Link kinds that set the layers in the data-flow style. */
export const FLOW_KINDS = new Set(['data-flow', 'control-flow']);

export const DEFAULT_LAYOUT_PREFS = {
  style: 'architecture',
  direction: 'RIGHT',
  spacing: 30,
  edgeLabels: true,
  // Data-flow only: draw containers as plain nodes so the ranks run uninterrupted.
  flattenContainers: false,
  // Label detail "Name only" (ADR 0015): no class line; the icon conveys it.
  nameOnly: false,
  // Product logos (ADR 0052): the catalog to match labels against, or null for none.
  productCatalog: null,
  measure: measureText,
};

/** Options for `nodeBox` / `containerTitle`: label detail and matched products. */
function labelOptions(node, prefs) {
  return { nameOnly: prefs.nameOnly, products: matchProducts(node, prefs.productCatalog) };
}

/** Layout options for the root graph, per style. */
export function rootOptions(prefs) {
  const spacing = prefs.spacing;
  const common = {
    'elk.algorithm': 'layered',
    'elk.direction': prefs.direction,
    'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
    'elk.edgeRouting': 'ORTHOGONAL',
    'elk.spacing.nodeNode': String(spacing),
    'elk.layered.spacing.nodeNodeBetweenLayers': String(Math.round(spacing * 1.5)),
    'elk.spacing.edgeNode': String(Math.round(spacing / 2)),
    'elk.spacing.edgeEdge': String(Math.round(spacing / 3)),
    'elk.layered.spacing.edgeNodeBetweenLayers': String(Math.round(spacing / 2)),
    'elk.layered.spacing.edgeEdgeBetweenLayers': String(Math.round(spacing / 3)),
    'elk.spacing.edgeLabel': '4',
    'elk.spacing.componentComponent': String(spacing),
    'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
    'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
    'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    'elk.layered.mergeEdges': 'false',
    'elk.separateConnectedComponents': 'true',
    'elk.padding': '[top=12,left=12,bottom=12,right=12]',
  };
  if (prefs.style === 'dataflow') {
    // Flow links decide the layers; the cycle breaker reverses a non-flow link
    // before a flow link (see edgeOptions).
    common['elk.layered.layering.strategy'] = 'NETWORK_SIMPLEX';
    common['elk.layered.cycleBreaking.strategy'] = 'GREEDY';
  }
  return common;
}

/** Per-edge options. Only the data-flow style ranks links. */
function edgeOptions(edge, prefs) {
  if (prefs.style !== 'dataflow') return undefined;
  const flow = FLOW_KINDS.has(edge.kind);
  return {
    'elk.layered.priority.direction': flow ? '10' : '0',
    'elk.layered.priority.shortness': flow ? '10' : '0',
    'elk.layered.priority.straightness': flow ? '10' : '0',
  };
}

/** `id → [id, parent, grandparent, …]` over the drawn tree. */
function ancestorChains(spec, isParent) {
  const chains = new Map();
  const walk = (id, above) => {
    const chain = [id, ...above];
    chains.set(id, chain);
    if (!isParent(id)) return;
    for (const child of spec.nodes.get(id).children) walk(child, chain);
  };
  for (const id of spec.roots) walk(id, []);
  // A node reached by no root walk is a child of a flattened container.
  for (const id of spec.nodes.keys()) if (!chains.has(id)) chains.set(id, [id]);
  return chains;
}

/**
 * The container an edge is declared in: the lowest node that is an ancestor of
 * both ends, an end itself when one end contains the other, `null` for the root.
 * This is ELK's own containment rule, so its edge coordinates are relative to
 * the same node (fromElk).
 */
function edgeContainer(chains, source, target) {
  const up = chains.get(source);
  const targetChain = new Set(chains.get(target));
  if (targetChain.has(source)) return source;
  if (new Set(up).has(target)) return target;
  for (const id of up.slice(1)) if (targetChain.has(id)) return id;
  return null;
}

export function toElk(spec, prefs = DEFAULT_LAYOUT_PREFS) {
  prefs = { ...DEFAULT_LAYOUT_PREFS, ...prefs };
  const flatten = prefs.style === 'dataflow' && prefs.flattenContainers;
  const isParent = (id) => !flatten && spec.nodes.get(id).children.length > 0;
  const chains = ancestorChains(spec, isParent);

  const elkNodes = new Map();
  const build = (id) => {
    const node = spec.nodes.get(id);
    if (isParent(id)) {
      const title = containerTitle(node, prefs.measure, labelOptions(node, prefs));
      const elk = {
        id,
        layoutOptions: {
          'elk.padding': `[top=${title.height + 10},left=12,bottom=12,right=12]`,
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': `(${title.width + 24}, ${title.height + 30})`,
        },
        children: node.children.map(build),
        edges: [],
      };
      elkNodes.set(id, elk);
      return elk;
    }
    const box = nodeBox(node, prefs.measure, labelOptions(node, prefs));
    const elk = { id, width: box.width, height: box.height };
    elkNodes.set(id, elk);
    return elk;
  };

  const roots = flatten ? [...spec.nodes.keys()] : spec.roots;
  const root = {
    id: '__root__',
    layoutOptions: rootOptions(prefs),
    children: roots.map(build),
    edges: [],
  };

  for (const edge of spec.edges) {
    if (!elkNodes.has(edge.source) || !elkNodes.has(edge.target)) continue;
    const container = edgeContainer(chains, edge.source, edge.target);
    const elkEdge = { id: edge.id, sources: [edge.source], targets: [edge.target] };
    const options = edgeOptions(edge, prefs);
    if (options) elkEdge.layoutOptions = options;
    if (prefs.edgeLabels && edge.label) {
      elkEdge.labels = [
        {
          text: edge.label,
          width: prefs.measure(edge.label, LABEL_FONT_SIZE) + 6,
          height: LINE_HEIGHT,
          layoutOptions: { 'elk.edgeLabels.placement': 'CENTER' },
        },
      ];
    }
    (container === null ? root : elkNodes.get(container)).edges.push(elkEdge);
  }
  return root;
}

/** ELK output → absolute Geometry. */
export function fromElk(result, spec, prefs = DEFAULT_LAYOUT_PREFS) {
  prefs = { ...DEFAULT_LAYOUT_PREFS, ...prefs };
  const nodes = new Map();
  const edges = [];
  const edgeById = new Map(spec.edges.map((e) => [e.id, e]));
  const at = (point, dx, dy) => ({ x: point.x + dx, y: point.y + dy });

  const visit = (elkNode, ox, oy, depth) => {
    for (const elkEdge of elkNode.edges ?? []) {
      const section = elkEdge.sections?.[0];
      if (!section) continue;
      const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint].map((p) =>
        at(p, ox, oy),
      );
      const label = elkEdge.labels?.[0];
      const source = edgeById.get(elkEdge.id);
      edges.push({
        id: elkEdge.id,
        source: source?.source ?? elkEdge.sources[0],
        target: source?.target ?? elkEdge.targets[0],
        points,
        junctions: (elkEdge.junctionPoints ?? []).map((p) => at(p, ox, oy)),
        label: label
          ? { text: label.text, x: label.x + ox, y: label.y + oy, width: label.width, height: label.height }
          : null,
      });
    }
    for (const child of elkNode.children ?? []) {
      const x = ox + child.x;
      const y = oy + child.y;
      const node = spec.nodes.get(child.id);
      const isContainer = Boolean(child.children?.length);
      nodes.set(child.id, {
        id: child.id,
        x,
        y,
        width: child.width,
        height: child.height,
        isContainer,
        depth,
        ...(isContainer
          ? { title: containerTitle(node, prefs.measure, labelOptions(node, prefs)) }
          : { box: nodeBox(node, prefs.measure, labelOptions(node, prefs)) }),
      });
      visit(child, x, y, depth + 1);
    }
  };
  visit(result, 0, 0, 0);
  return { width: result.width, height: result.height, nodes, edges };
}

/** Runs the whole step with an injected ELK instance (`new ELK()`). */
export async function layoutView(elk, spec, prefs = DEFAULT_LAYOUT_PREFS) {
  const graph = toElk(spec, prefs);
  const result = await elk.layout(graph);
  return fromElk(result, spec, prefs);
}
