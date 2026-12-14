/**
 * Geometry (view/layout/elkGraph.js) → the input `layoutMetrics` reads
 * (docs/adr/0048-diagram-view-rewrite.md D6).
 */

import { layoutMetrics } from '../../viz/layoutMetrics.js';

export function metricsInput(geometry, spec) {
  const nodes = [...geometry.nodes.values()].map((n) => ({
    id: n.id,
    parent: spec.nodes.get(n.id)?.parent ?? null,
    box: { x1: n.x, y1: n.y, x2: n.x + n.width, y2: n.y + n.height },
  }));
  // A flattened container is drawn as a leaf, so its children have no drawn parent.
  const drawnParent = new Set(nodes.filter((n) => geometry.nodes.get(n.id).isContainer).map((n) => n.id));
  for (const n of nodes) if (n.parent && !drawnParent.has(n.parent)) n.parent = null;

  const kindOf = new Map(spec.edges.map((e) => [e.id, e.kind]));
  const edges = geometry.edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    kind: kindOf.get(e.id),
    points: e.points,
    bends: Math.max(0, e.points.length - 2),
  }));
  return { nodes, edges };
}

export function geometryMetrics(geometry, spec) {
  return layoutMetrics(metricsInput(geometry, spec));
}
