/**
 * How good a drawing is, as numbers, computed from the geometry actually drawn
 * (docs/adr/0047-node-placement-and-link-routing.md).
 *
 * Every rule in ADR 0047 that can be checked from boxes and polylines is counted
 * here, so a layout or routing change can be judged by what it does to these
 * counts on the example corpus instead of by eye alone. The snapshot script
 * (app/scripts/snapshot.mjs) reads the geometry out of a live cytoscape instance
 * and hands it to `layoutMetrics`.
 *
 * Pure geometry. A box is `{ x1, y1, x2, y2 }`, as cytoscape's `boundingBox()`
 * gives it. The input is:
 *
 * - `nodes`: `{ id, parent, box }`, `parent` being the id of the containing node
 *   or null;
 * - `edges`: `{ id, source, target, kind, points, bends }`, `points` the drawn
 *   polyline from source to target, and `bends` how many corners the drawing
 *   has (a sampled curve has many points and no corners).
 */

const EPSILON = 1e-6;

/** Kinds whose links are expected to run left to right under a layered layout. */
const FLOW_KINDS = new Set(['data-flow', 'control-flow']);

/**
 * Pixels a link may run into a box before it counts as crossing it, which keeps
 * an endpoint drawn on a border from counting.
 */
const TOUCH_TOLERANCE = 1;

function shrink(box, by) {
  return { x1: box.x1 + by, y1: box.y1 + by, x2: box.x2 - by, y2: box.y2 - by };
}

function boxesOverlap(a, b) {
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
}

/** Whether the segment `p → q` passes through the inside of `box` (slab clip). */
export function segmentHitsBox(p, q, box) {
  if (box.x2 <= box.x1 || box.y2 <= box.y1) return false;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let enter = 0;
  let exit = 1;
  const slab = (delta, start, low, high) => {
    if (Math.abs(delta) < EPSILON) return start > low && start < high;
    const t1 = (low - start) / delta;
    const t2 = (high - start) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
    return true;
  };
  if (!slab(dx, p.x, box.x1, box.x2)) return false;
  if (!slab(dy, p.y, box.y1, box.y2)) return false;
  return exit - enter > EPSILON;
}

/** Whether two segments cross at a point inside both (touching ends do not count). */
export function segmentsCross(a, b, c, d) {
  const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return d1 * d2 < -EPSILON && d3 * d4 < -EPSILON;
}

function legs(points) {
  const out = [];
  for (let i = 0; i + 1 < points.length; i += 1) out.push([points[i], points[i + 1]]);
  return out;
}

/** `id → Set` of the id and every ancestor's id. */
function ancestry(nodes) {
  const parentOf = new Map(nodes.map((n) => [n.id, n.parent ?? null]));
  const memo = new Map();
  const chain = (id) => {
    if (memo.has(id)) return memo.get(id);
    const set = new Set([id]);
    memo.set(id, set);
    const parent = parentOf.get(id);
    if (parent) for (const a of chain(parent)) set.add(a);
    return set;
  };
  for (const n of nodes) chain(n.id);
  return memo;
}

const centre = (box) => ({ x: (box.x1 + box.x2) / 2, y: (box.y1 + box.y2) / 2 });

/**
 * The counts, and the offenders behind each so a bad number can be traced:
 *
 * - `linkThroughNode` — a link entering a node that is not one of its ends, an
 *   ancestor of one, or inside one (ADR 0047 R-D2);
 * - `nodeOverlap` — two nodes overlapping where neither contains the other
 *   (R-B4);
 * - `linkCrossing` — two links crossing, links sharing an end excepted;
 * - `bends` — corners drawn, over all links;
 * - `backwardFlow` — a flow link whose target sits left of its source (R-C4).
 *   Only meaningful under a left-to-right layout with no rotation.
 */
export function layoutMetrics({ nodes, edges }) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const up = ancestry(nodes);
  const contains = (outer, inner) => up.get(inner)?.has(outer) ?? false;

  const linkThroughNode = [];
  for (const edge of edges) {
    const exempt = (id) =>
      contains(id, edge.source) || contains(id, edge.target) || contains(edge.source, id) || contains(edge.target, id);
    for (const node of nodes) {
      if (exempt(node.id)) continue;
      const box = shrink(node.box, TOUCH_TOLERANCE);
      if (legs(edge.points).some(([p, q]) => segmentHitsBox(p, q, box))) {
        linkThroughNode.push({ edge: edge.id, node: node.id });
      }
    }
  }

  const nodeOverlap = [];
  for (let i = 0; i < nodes.length; i += 1) {
    for (let j = i + 1; j < nodes.length; j += 1) {
      const a = nodes[i];
      const b = nodes[j];
      if (contains(a.id, b.id) || contains(b.id, a.id)) continue;
      if (boxesOverlap(shrink(a.box, 0.5), shrink(b.box, 0.5))) nodeOverlap.push({ a: a.id, b: b.id });
    }
  }

  const linkCrossing = [];
  for (let i = 0; i < edges.length; i += 1) {
    for (let j = i + 1; j < edges.length; j += 1) {
      const e = edges[i];
      const f = edges[j];
      const ends = new Set([e.source, e.target]);
      if (ends.has(f.source) || ends.has(f.target)) continue;
      const crosses = legs(e.points).some(([a, b]) => legs(f.points).some(([c, d]) => segmentsCross(a, b, c, d)));
      if (crosses) linkCrossing.push({ a: e.id, b: f.id });
    }
  }

  const backwardFlow = edges
    .filter((edge) => FLOW_KINDS.has(edge.kind))
    .filter((edge) => {
      const s = byId.get(edge.source);
      const t = byId.get(edge.target);
      return s && t && centre(t.box).x < centre(s.box).x - EPSILON;
    })
    .map((edge) => edge.id);

  // A leg that is neither horizontal nor vertical (ADR 0048 D6). Only meaningful
  // for polylines: a sampled curve is all diagonal legs.
  const diagonalLegs = [];
  for (const edge of edges) {
    for (const [p, q] of legs(edge.points)) {
      if (Math.abs(p.x - q.x) > 0.5 && Math.abs(p.y - q.y) > 0.5) {
        diagonalLegs.push(edge.id);
        break;
      }
    }
  }

  // Extent of everything drawn, and how much of it the nodes fill. Containers
  // count once, through their own box, so nesting does not inflate the ratio.
  let area = 0;
  let fill = 0;
  if (nodes.length) {
    const x1 = Math.min(...nodes.map((n) => n.box.x1));
    const y1 = Math.min(...nodes.map((n) => n.box.y1));
    const x2 = Math.max(...nodes.map((n) => n.box.x2));
    const y2 = Math.max(...nodes.map((n) => n.box.y2));
    area = Math.round((x2 - x1) * (y2 - y1));
    const isParent = new Set(nodes.map((n) => n.parent).filter(Boolean));
    fill = nodes
      .filter((n) => !isParent.has(n.id))
      .reduce((sum, n) => sum + (n.box.x2 - n.box.x1) * (n.box.y2 - n.box.y1), 0);
  }

  return {
    counts: {
      linkThroughNode: linkThroughNode.length,
      nodeOverlap: nodeOverlap.length,
      linkCrossing: linkCrossing.length,
      bends: edges.reduce((sum, edge) => sum + (edge.bends ?? 0), 0),
      backwardFlow: backwardFlow.length,
      diagonalLegs: diagonalLegs.length,
      area,
      // Share of the drawing's extent covered by leaf nodes, 0–1.
      fillRatio: area ? Math.round((fill / area) * 1000) / 1000 : 0,
    },
    offenders: { linkThroughNode, nodeOverlap, linkCrossing, backwardFlow, diagonalLegs },
  };
}
