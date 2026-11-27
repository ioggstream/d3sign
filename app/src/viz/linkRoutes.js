/**
 * Where a link goes when a node is in its way, computed from the boxes actually
 * drawn (docs/adr/0047-node-placement-and-link-routing.md).
 *
 * A link drawn across a node makes the reader guess whether the node is one of its
 * ends. So every node is an obstacle — leaf or container — except the link's own two
 * ends, the containers holding them, and whatever the ends themselves contain. This
 * is the "layout, then route" split every connector tool makes (yEd, draw.io,
 * libavoid): the layout places boxes, and the route is computed afterwards from the
 * boxes as drawn, so it is the same feature under every layout and is recomputed
 * whenever the geometry changes.
 *
 * A link whose drawn path is already clear gets no route at all, and keeps the
 * reader's edge-style preference. Only a blocked one is bent, along a right-angled
 * path found by A* over the orthogonal visibility grid: the lines through every
 * obstacle's edges, held off each box by a clearance. Each bend costs extra, so the
 * search prefers a path with few corners over a marginally shorter one.
 *
 * A route is attached to a point on a side of each end's body, not to its centre,
 * and handed to cytoscape as that point (`source-endpoint`, `target-endpoint`) plus
 * the bends as a weight along the line between the two points and a distance off it
 * (`edge-distances: endpoints`). Attaching on a side is what keeps the first and last
 * legs at right angles: a leg drawn from the centre could only be square while it
 * left exactly level with it, and links sharing a pair need to leave side by side.
 *
 * Pure geometry: no cytoscape, nothing but points and boxes as
 * `{ x, y, width, height }`, centre first. An endpoint is `{ x, y, body, box }`: its
 * position; its body, centred on the position, which is where a link attaches; and
 * the box it occupies, which for a leaf includes the label hanging below the body.
 */

const EPSILON = 1e-6;

/** Right, down, left, up — y grows downwards, as on screen. */
const DIRECTIONS = [
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const left = (box) => box.x - box.width / 2;
const right = (box) => box.x + box.width / 2;
const top = (box) => box.y - box.height / 2;
const bottom = (box) => box.y + box.height / 2;

/** The same box with `margin` added on every side. */
export function inflate(box, margin) {
  return { x: box.x, y: box.y, width: box.width + margin * 2, height: box.height + margin * 2 };
}

function inside(point, box) {
  return Math.abs(point.x - box.x) <= box.width / 2 && Math.abs(point.y - box.y) <= box.height / 2;
}

/** Inside and not on the border: a route may run along a box's edge, never through it. */
function strictlyInside(point, box) {
  return (
    Math.abs(point.x - box.x) < box.width / 2 - EPSILON &&
    Math.abs(point.y - box.y) < box.height / 2 - EPSILON
  );
}

/**
 * Where the segment `from → to` enters and leaves `box`, as the two parameters
 * along it, or null when it never does. The slab clip every renderer uses.
 */
export function clipSegment(from, to, box) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  let enter = 0;
  let exit = 1;
  const slab = (delta, start, low, high) => {
    if (Math.abs(delta) < EPSILON) return start >= low && start <= high;
    const t1 = (low - start) / delta;
    const t2 = (high - start) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
    return true;
  };
  if (!slab(dx, from.x, left(box), right(box))) return null;
  if (!slab(dy, from.y, top(box), bottom(box))) return null;
  return enter <= exit ? { enter, exit } : null;
}

/** True when any leg of `points` passes through any of `boxes`. */
export function polylineHits(points, boxes) {
  for (let i = 0; i + 1 < points.length; i += 1) {
    for (const box of boxes) {
      if (clipSegment(points[i], points[i + 1], box)) return true;
    }
  }
  return false;
}

/**
 * The path cytoscape draws for a link with no route, as a polyline between the two
 * positions.
 *
 * `bezier` is the straight line: a lone bezier link is drawn straight, and the curve
 * cytoscape gives parallel ones bows by a few pixels, which the clearance covers.
 * `round-taxi` mirrors `findTaxiPoints` in cytoscape's
 * renderer/base/coord-ele-math/edge-control-points.mjs with `taxi-direction: auto`
 * and `taxi-turn: 50%`: the axis is the one with the larger gap between the two
 * bodies, and the turn falls halfway across that gap.
 */
export function naturalPath(source, target, edgeStyle) {
  if (edgeStyle !== 'round-taxi' && edgeStyle !== 'taxi') return [source, target];
  const gap = (delta, extent) =>
    delta > 0 ? Math.max(delta - extent, 0) : Math.min(delta + extent, 0);
  const pdx = target.x - source.x;
  const pdy = target.y - source.y;
  const dx = gap(pdx, (source.body.width + target.body.width) / 2);
  const dy = gap(pdy, (source.body.height + target.body.height) / 2);
  if (Math.abs(dx) > Math.abs(dy)) {
    const turn = source.x + Math.sign(pdx) * (source.body.width / 2) + dx / 2;
    return [source, { x: turn, y: source.y }, { x: turn, y: target.y }, target];
  }
  const turn = source.y + Math.sign(pdy) * (source.body.height / 2) + dy / 2;
  return [source, { x: source.x, y: turn }, { x: target.x, y: turn }, target];
}

/** Sorted, de-duplicated coordinates. */
function axis(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.filter((value, i) => i === 0 || value !== sorted[i - 1]);
}

/**
 * A box's sides on whole pixels, rounded away from its middle — so no route jogs by
 * a fraction of a pixel, and a line along a side never ends up a fraction inside it.
 */
const outerLeft = (box) => Math.floor(left(box));
const outerRight = (box) => Math.ceil(right(box));
const outerTop = (box) => Math.floor(top(box));
const outerBottom = (box) => Math.ceil(bottom(box));

/**
 * Where a route may leave `end`, one per side: the point on the body's side where
 * the link attaches, and the point a clearance outside the occupied box where it
 * joins the grid. The two are on one axis-aligned line through the position.
 *
 * Leaving downwards runs across a leaf's own label, so that side costs `labelCost`
 * when the occupied box reaches below the body.
 */
function ports(end, clearance, labelCost) {
  const { body, box } = end;
  const x = Math.round(end.x);
  const y = Math.round(end.y);
  const labelBelow = bottom(box) > bottom(body) + 1;
  const outer = inflate(box, clearance);
  return [
    { dir: 0, attach: { x: right(body), y }, exit: { x: outerRight(outer), y }, cost: 0 },
    {
      dir: 1,
      attach: { x, y: bottom(body) },
      exit: { x, y: outerBottom(outer) },
      cost: labelBelow ? labelCost : 0,
    },
    { dir: 2, attach: { x: left(body), y }, exit: { x: outerLeft(outer), y }, cost: 0 },
    { dir: 3, attach: { x, y: top(body) }, exit: { x, y: outerTop(outer) }, cost: 0 },
  ];
}

/** A binary min-heap of `[priority, value]`, which is all A* needs. */
class Heap {
  constructor() {
    this.items = [];
  }

  get size() {
    return this.items.length;
  }

  push(priority, value) {
    const items = this.items;
    items.push([priority, value]);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent][0] <= items[i][0]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop() {
    const items = this.items;
    const head = items[0];
    const last = items.pop();
    if (items.length) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < items.length && items[l][0] < items[smallest][0]) smallest = l;
        if (r < items.length && items[r][0] < items[smallest][0]) smallest = r;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return head[1];
  }
}

/** Drops every point that turns by nothing, keeping the two ends. */
export function simplify(points) {
  const out = [points[0]];
  for (let i = 1; i + 1 < points.length; i += 1) {
    const a = out[out.length - 1];
    const b = points[i];
    const c = points[i + 1];
    if (Math.abs(a.x - b.x) < EPSILON && Math.abs(a.y - b.y) < EPSILON) continue;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) > EPSILON) out.push(b);
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * The shortest right-angled path from a side of `source` to a side of `target` that
 * keeps `clearance` off every obstacle, as `{ points, startDir, endDir }` — the
 * polyline from the source attachment to the target attachment, and the side each
 * end was left by — or null when there is none.
 *
 * `bounds`, when given, is the container holding both ends: a link between two nodes
 * in one box must not leave the box to get there, so the grid stops at its border.
 *
 * `prefer`, when given, is the `{ startDir, endDir }` the link was last routed
 * through. Every other side costs a bend more, so while a node is dragged a link
 * keeps the sides it had instead of flipping between two routes of equal length.
 *
 * The grid is the orthogonal visibility graph: a vertical line through each obstacle's
 * left and right side and a horizontal one through its top and bottom, each held a
 * clearance off the box, plus the lines through the two endpoints. Any route that
 * avoids the boxes can be pushed onto those lines without getting longer, so
 * searching them alone loses nothing. The two ends' own boxes are obstacles too; the
 * route reaches them only through their ports.
 */
export function orthogonalRoute(source, target, obstacles, options = {}) {
  const clearance = options.clearance ?? 12;
  const bendPenalty = options.bendPenalty ?? 3 * clearance;
  const { bounds, prefer } = options;

  const blocking = [
    ...obstacles.map((box) => inflate(box, clearance)),
    inflate(source.box, clearance),
    inflate(target.box, clearance),
  ];
  const startPorts = ports(source, clearance, bendPenalty);
  const endPorts = ports(target, clearance, bendPenalty);
  if (prefer) {
    for (const port of startPorts) if (port.dir !== prefer.startDir) port.cost += bendPenalty;
    for (const port of endPorts) if (port.dir !== prefer.endDir) port.cost += bendPenalty;
  }

  const xs = axis([
    ...blocking.flatMap((box) => [outerLeft(box), outerRight(box)]),
    ...startPorts.map((p) => p.exit.x),
    ...endPorts.map((p) => p.exit.x),
  ]);
  const ys = axis([
    ...blocking.flatMap((box) => [outerTop(box), outerBottom(box)]),
    ...startPorts.map((p) => p.exit.y),
    ...endPorts.map((p) => p.exit.y),
  ]);
  const width = xs.length;
  const nodeOf = (i, j) => j * width + i;
  const pointOf = (node) => ({ x: xs[node % width], y: ys[Math.floor(node / width)] });

  const open = (point) => {
    if (bounds && !inside(point, bounds)) return false;
    return !blocking.some((box) => strictlyInside(point, box));
  };
  const openCache = new Map();
  const nodeOpen = (node) => {
    if (!openCache.has(node)) openCache.set(node, open(pointOf(node)));
    return openCache.get(node);
  };

  const portNodes = (list) =>
    list.flatMap((port) => {
      const node = nodeOf(xs.indexOf(port.exit.x), ys.indexOf(port.exit.y));
      return nodeOpen(node) ? [{ ...port, node }] : [];
    });
  const starts = portNodes(startPorts);
  const goals = new Map();
  for (const port of portNodes(endPorts)) {
    if (!goals.has(port.node)) goals.set(port.node, []);
    goals.get(port.node).push(port);
  }
  if (!starts.length || !goals.size) return null;

  const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  const heuristic = (node) => distance(pointOf(node), target);

  const best = new Map();
  const parent = new Map();
  const startOf = new Map();
  const heap = new Heap();
  for (const port of starts) {
    const state = port.node * 4 + port.dir;
    const cost = distance(port.attach, port.exit) + port.cost;
    if (cost >= (best.get(state) ?? Infinity)) continue;
    best.set(state, cost);
    startOf.set(state, port);
    heap.push(cost + heuristic(port.node), state);
  }

  let finish = null;
  let finishCost = Infinity;
  while (heap.size) {
    const state = heap.pop();
    const node = Math.floor(state / 4);
    const dir = state % 4;
    const cost = best.get(state);
    if (cost + heuristic(node) >= finishCost) break;

    for (const goal of goals.get(node) ?? []) {
      // The last leg runs into the target against the port's own outward direction,
      // so arriving any other way costs the turn onto it.
      const inward = (goal.dir + 2) % 4;
      const total =
        cost + distance(goal.exit, goal.attach) + goal.cost + (dir === inward ? 0 : bendPenalty);
      if (total < finishCost) {
        finishCost = total;
        finish = { state, goal };
      }
    }

    const i = node % width;
    const j = Math.floor(node / width);
    const here = pointOf(node);
    for (let next = 0; next < 4; next += 1) {
      if (next === (dir + 2) % 4) continue;
      const ni = i + DIRECTIONS[next].x;
      const nj = j + DIRECTIONS[next].y;
      if (ni < 0 || nj < 0 || ni >= width || nj >= ys.length) continue;
      const neighbour = nodeOf(ni, nj);
      if (!nodeOpen(neighbour)) continue;
      const there = pointOf(neighbour);
      // Both ends can sit on a box's border while the leg between them cuts across it.
      if (!open({ x: (here.x + there.x) / 2, y: (here.y + there.y) / 2 })) continue;
      const step = cost + distance(here, there) + (next === dir ? 0 : bendPenalty);
      const nextState = neighbour * 4 + next;
      if (step < (best.get(nextState) ?? Infinity)) {
        best.set(nextState, step);
        parent.set(nextState, state);
        startOf.set(nextState, startOf.get(state));
        heap.push(step + heuristic(neighbour), nextState);
      }
    }
  }
  if (!finish) return null;

  const grid = [];
  for (let state = finish.state; state !== undefined; state = parent.get(state)) {
    grid.push(pointOf(Math.floor(state / 4)));
  }
  grid.reverse();
  const start = startOf.get(finish.state);
  return {
    points: simplify([start.attach, ...grid, finish.goal.attach]),
    startDir: start.dir,
    endDir: finish.goal.dir,
  };
}

/**
 * The same right-angled polyline moved `lane` to the right of its direction of
 * travel, every leg by the same amount, so it stays right-angled.
 *
 * Each corner moves by the offsets of both legs that meet there — for two legs at a
 * right angle, that is where the two moved legs cross. The two ends move along the
 * side they attach to, which is what puts links sharing a pair side by side.
 */
export function offsetPolyline(points, lane) {
  if (!lane) return points;
  const normals = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const length = Math.hypot(dx, dy) || 1;
    // Cytoscape's own right-hand normal (see `projectRoute`).
    normals.push({ x: -dy / length, y: dx / length });
  }
  return points.map((point, i) => {
    const before = normals[i - 1];
    const after = normals[i];
    const shift = { x: 0, y: 0 };
    for (const n of [before, after]) {
      if (!n) continue;
      shift.x += n.x;
      shift.y += n.y;
    }
    // Collinear legs would count the same offset twice; `simplify` leaves none, but
    // two legs folding back on each other would as well, and that is no corner.
    if (before && after && Math.abs(before.x - after.x) < EPSILON && Math.abs(before.y - after.y) < EPSILON) {
      shift.x /= 2;
      shift.y /= 2;
    }
    return { x: point.x + shift.x * lane, y: point.y + shift.y * lane };
  });
}

/**
 * What cytoscape needs to draw `points`: each attachment as an offset from its
 * node's position, and each bend as `{ weight, distance }` against the line between
 * the two attachments. Null when the two attachments coincide.
 *
 * The sign: cytoscape places a segment at `lerp(a, b, w)` plus `vectorNormInverse *
 * d`, where `vectorNormInverse` is `(-u.y, u.x)` for the unit vector `u` from one
 * attachment to the other (renderer/base/coord-ele-math/edge-control-points.mjs,
 * `findMidptPtsEtc` under `edge-distances: endpoints`). With y growing downwards that
 * points to the *right* of the direction of travel, so a positive distance is a bend
 * to the right — the 2-D cross product below, and not its negation.
 *
 * A route with no bend at all — two attachments facing each other — still gets one
 * point, on the line: cytoscape draws `segments` with no points as nothing.
 */
export function projectRoute(source, target, points) {
  const a = points[0];
  const b = points[points.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (length2 < EPSILON) return null;
  const length = Math.sqrt(length2);

  const bends = points.slice(1, -1);
  const weights = [];
  const distances = [];
  for (const point of bends.length ? bends : [{ x: a.x + dx / 2, y: a.y + dy / 2 }]) {
    const vx = point.x - a.x;
    const vy = point.y - a.y;
    weights.push(round((vx * dx + vy * dy) / length2, 5));
    distances.push(round((dx * vy - dy * vx) / length, 2));
  }
  return {
    sourceEndpoint: [round(a.x - source.x, 2), round(a.y - source.y, 2)],
    targetEndpoint: [round(b.x - target.x, 2), round(b.y - target.y, 2)],
    weights,
    distances,
  };
}

/**
 * Whether the path the reader's edge style draws for a link crosses any obstacle.
 *
 * `margin` is how close counts as crossing. The caller passes a wider one for a link
 * that is routed already than for one that is not, so a link near the threshold does
 * not switch between the two shapes on every frame of a drag.
 */
export function pathBlocked(source, target, obstacles, edgeStyle, margin) {
  if (!obstacles.length) return false;
  const near = obstacles.map((box) => inflate(box, margin));
  return polylineHits(naturalPath(source, target, edgeStyle), near);
}

/**
 * The route for one link, as `{ route, blocked }`: `route` is what `orthogonalRoute`
 * returns, or null when the link keeps the shape its edge style draws.
 *
 * `{ route: null, blocked: false }` when that shape was clear. `{ route: null,
 * blocked: true }` when no right-angled path exists — a drawing too crowded, or an
 * end dragged on top of another node — and the link is drawn as the preference
 * draws it, since a plain line at least says where it goes.
 *
 * `force` routes a link whose shape is clear anyway: cytoscape draws links sharing
 * a pair on top of each other under `round-taxi`, and routing them is what gives
 * them lanes. `routed` says the link was routed last time, which widens the margin
 * the clear test uses (see `pathBlocked`).
 */
export function linkRoute(source, target, obstacles, options = {}) {
  const clearance = options.clearance ?? 12;
  const margin = options.routed ? clearance : clearance / 2;
  if (!options.force && !pathBlocked(source, target, obstacles, options.edgeStyle, margin)) {
    return { route: null, blocked: false };
  }
  const route = orthogonalRoute(source, target, obstacles, options);
  return { route, blocked: !route };
}

/** A route travelled the other way, for the links of a pair that run backwards. */
export function reverseRoute(route) {
  return { points: [...route.points].reverse(), startDir: route.endDir, endDir: route.startDir };
}

/**
 * How far each link sharing its pair of nodes with another is shifted sideways, by
 * id. Links alone on their pair are left out.
 *
 * The lanes are centred on the shared route, `gap` apart. A link running the other
 * way round the pair travels its route backwards, so "to the right" points the
 * other way: its sign is flipped to land in its own lane rather than in a
 * neighbour's.
 */
export function laneOffsets(edges, gap) {
  const offsets = new Map();
  for (const group of pairGroups(edges).values()) {
    if (group.length < 2) continue;
    group.forEach(({ id, forward }, index) => {
      const offset = (index - (group.length - 1) / 2) * gap;
      offsets.set(id, forward ? offset : -offset);
    });
  }
  return offsets;
}

/**
 * The links grouped by unordered pair of ends, keyed by `pairKey`, each marked
 * `forward` when it runs from the lower id to the higher. Self-loops are left out.
 */
export function pairGroups(edges) {
  const groups = new Map();
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    const key = pairKey(edge.source, edge.target);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ id: edge.id, forward: edge.source < edge.target });
  }
  return groups;
}

/** One key per unordered pair of node ids. */
export function pairKey(a, b) {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}
