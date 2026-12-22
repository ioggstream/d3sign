/**
 * How a link is drawn as a polyline, and how that is handed to cytoscape
 * (docs/adr/0051-links-follow-elk-routes-with-line-jumps.md).
 *
 * There is no router. A link takes the orthogonal route ELK layered drew for it while
 * that route still fits the drawing (`fitLayoutRoute`); under `round-taxi` a link with
 * no such route takes the path cytoscape's taxi style draws (`naturalPath`); every other
 * link is left to its edge style. Where two polylines cross, one of them jumps over the
 * other with a small half circle, as Mermaid's `lineJump.ts` draws them
 * (`findCrossings`, `addHops`).
 *
 * A polyline is handed to cytoscape as a point on each end (`source-endpoint`,
 * `target-endpoint`) plus the bends as a weight along the line between the two points
 * and a distance off it (`edge-distances: endpoints`), see `projectRoute`.
 *
 * Pure geometry: no cytoscape, nothing but points and boxes as
 * `{ x, y, width, height }`, centre first. An endpoint is `{ x, y, body, box }`: its
 * position; its body, centred on the position, which is where a link attaches; and
 * the box it occupies, which for a leaf includes the label hanging below the body.
 */

const EPSILON = 1e-6;

/** The radius of a line jump, in pixels. */
export const HOP_RADIUS = 6;

/** A jump clamped below this is not drawn: it would be a kink, not a half circle. */
const MIN_HOP_RADIUS = 2;

/** Cytoscape's `segment-radii` default: how far a rounded corner eats into each leg. */
const CORNER_RADIUS = 15;

/** Points on a jump's half circle, ends included: one every 30°. */
const HOP_STEPS = 6;

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const left = (box) => box.x - box.width / 2;
const right = (box) => box.x + box.width / 2;
const top = (box) => box.y - box.height / 2;
const bottom = (box) => box.y + box.height / 2;

/** The same box with `margin` added on every side. */
function inflate(box, margin) {
  return { x: box.x, y: box.y, width: box.width + margin * 2, height: box.height + margin * 2 };
}

/** Whether the segment `from → to` enters `box`: the slab clip every renderer uses. */
function clipSegment(from, to, box) {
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
  if (!slab(dx, from.x, left(box), right(box))) return false;
  if (!slab(dy, from.y, top(box), bottom(box))) return false;
  return enter <= exit;
}

/** True when any leg of `points` passes through any of `boxes`. */
function polylineHits(points, boxes) {
  for (let i = 0; i + 1 < points.length; i += 1) {
    for (const box of boxes) {
      if (clipSegment(points[i], points[i + 1], box)) return true;
    }
  }
  return false;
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
 * The path cytoscape's `round-taxi` draws for a link, from a side of the source's body
 * to a side of the target's, or null for any other edge style and for two bodies on
 * the same spot.
 *
 * It mirrors `findTaxiPoints` in cytoscape's
 * renderer/base/coord-ele-math/edge-control-points.mjs with `taxi-direction: auto`
 * and `taxi-turn: 50%`: the axis is the one with the larger gap between the two
 * bodies, and the turn falls halfway across that gap.
 */
export function naturalPath(source, target, edgeStyle) {
  if (edgeStyle !== 'round-taxi' && edgeStyle !== 'taxi') return null;
  const gap = (delta, extent) =>
    delta > 0 ? Math.max(delta - extent, 0) : Math.min(delta + extent, 0);
  const pdx = target.x - source.x;
  const pdy = target.y - source.y;
  const dx = gap(pdx, (source.body.width + target.body.width) / 2);
  const dy = gap(pdy, (source.body.height + target.body.height) / 2);
  if (Math.abs(dx) > Math.abs(dy)) {
    const sign = Math.sign(pdx);
    const turn = source.x + sign * (source.body.width / 2) + dx / 2;
    return simplify([
      { x: source.x + sign * (source.body.width / 2), y: source.y },
      { x: turn, y: source.y },
      { x: turn, y: target.y },
      { x: target.x - sign * (target.body.width / 2), y: target.y },
    ]);
  }
  const sign = Math.sign(pdy);
  if (!sign) return null;
  const turn = source.y + sign * (source.body.height / 2) + dy / 2;
  return simplify([
    { x: source.x, y: source.y + sign * (source.body.height / 2) },
    { x: source.x, y: turn },
    { x: target.x, y: turn },
    { x: target.x, y: target.y - sign * (target.body.height / 2) },
  ]);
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

/** How far a layout's end point may sit off the occupied box and still be taken. */
const FIT_SNAP = 6;

/** How far outside the occupied box a layout route steps to reach the body's height. */
const FIT_JOG = 8;

/**
 * How a layout route's end `point`, whose first leg runs to `next`, reaches `end`'s
 * body: the points that replace `point`, from the attachment on the body outwards,
 * or null when it does not leave a side of it.
 *
 * A layout measures a node by its occupied box, label included, so its routes end on
 * that box; after a quarter turn, which turns positions but not node sizes, they end
 * off it. The end leg is lengthened or shortened onto the body's side. On the left and
 * right, a leg level with the body moves onto it as it is; one level with the label
 * below steps up to the body's height just outside the box (a jog of FIT_JOG), since
 * running straight in would cross the label. On the top and bottom the end moves only
 * where box and body share that side: below a leaf, the leg would cross its own label.
 */
function attachOnBody(point, next, end) {
  const { body, box } = end;
  const level = Math.abs(next.y - point.y) < EPSILON;
  const plumb = Math.abs(next.x - point.x) < EPSILON;
  const withinX = point.x >= left(body) - EPSILON && point.x <= right(body) + EPSILON;

  if (level) {
    const outwards = Math.sign(next.x - point.x);
    const side = outwards > 0 ? right(body) : left(body);
    const boxSide = outwards > 0 ? right(box) : left(box);
    const offSide = (point.x - side) * outwards;
    if (!outwards || offSide < -FIT_SNAP || (next.x - side) * outwards < EPSILON) return null;
    if (point.y >= top(body) - EPSILON && point.y <= bottom(body) + EPSILON) {
      return [{ x: side, y: point.y }];
    }
    // Level with the label: up (or down) to the body just outside the box, if the
    // first leg is long enough to hold the step and the other end's.
    if (point.y < top(box) - EPSILON || point.y > bottom(box) + EPSILON) return null;
    if (Math.abs(next.x - point.x) < 2 * FIT_JOG) return null;
    const y = Math.min(Math.max(point.y, top(body)), bottom(body));
    const x = Math.max(point.x * outwards, boxSide * outwards) * outwards + outwards * FIT_JOG;
    if ((next.x - x) * outwards < FIT_JOG) return null;
    return [{ x: side, y }, { x, y }, { x, y: point.y }];
  }
  if (plumb && withinX && next.y > point.y && Math.abs(bottom(box) - bottom(body)) <= FIT_SNAP &&
    point.y >= bottom(body) - FIT_SNAP && next.y > bottom(body) + EPSILON) {
    return [{ x: point.x, y: bottom(body) }];
  }
  if (plumb && withinX && next.y < point.y && Math.abs(top(box) - top(body)) <= FIT_SNAP &&
    point.y <= top(body) + FIT_SNAP && next.y < top(body) - EPSILON) {
    return [{ x: point.x, y: top(body) }];
  }
  return null;
}

/**
 * The route the layout drew — `points` from `source` to `target`, as ELK layered
 * hands its orthogonal edge sections back — with its ends moved from the occupied box
 * onto the body, or null when it no longer fits the drawing: a leg that is not
 * right-angled, an end that is not on a side of its node (a container grown by its
 * label band, say), or a middle leg through either end's own box.
 */
export function fitLayoutRoute(points, source, target) {
  if (!points || points.length < 2) return null;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (Math.abs(a.x - b.x) > EPSILON && Math.abs(a.y - b.y) > EPSILON) return null;
  }
  const route = simplify(points);
  if (route.length < 2) return null;
  const start = attachOnBody(route[0], route[1], source);
  const end = attachOnBody(route[route.length - 1], route[route.length - 2], target);
  if (!start || !end) return null;
  const fitted = simplify([...start, ...route.slice(1, -1), ...[...end].reverse()]);
  // Between its first and last legs, which leave the bodies, the route must keep out
  // of both ends' own boxes: two jogs on one short leg would cross back.
  const ownBoxes = [inflate(source.box, -1), inflate(target.box, -1)];
  if (fitted.length > 3 && polylineHits(fitted.slice(1, -1), ownBoxes)) return null;
  return fitted;
}

/** True when a segment runs more along x than along y; ties count as horizontal. */
function horizontal(a, b) {
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
}

/**
 * Where segments `a1 → a2` and `b1 → b2` cross, with the parameter along each, or
 * null when they are parallel, miss, or only meet at an end of either: a link
 * leaving the node another arrives at, or a T-junction, is no crossing.
 */
function segmentCrossing(a1, a2, b1, b2) {
  const dxA = a2.x - a1.x;
  const dyA = a2.y - a1.y;
  const dxB = b2.x - b1.x;
  const dyB = b2.y - b1.y;
  const denom = dxA * dyB - dyA * dxB;
  if (Math.abs(denom) < EPSILON) return null;
  const dx = b1.x - a1.x;
  const dy = b1.y - a1.y;
  const tA = (dx * dyB - dy * dxB) / denom;
  const tB = (dx * dyA - dy * dxA) / denom;
  if (tA <= EPSILON || tA >= 1 - EPSILON || tB <= EPSILON || tB >= 1 - EPSILON) return null;
  return { point: { x: a1.x + tA * dxA, y: a1.y + tA * dyA }, tA, tB };
}

/**
 * Every crossing between `polylines` (`[{ id, points }]`), as
 * `{ id, segIndex, t, point }` for the polyline that jumps.
 *
 * Mermaid's rule (`findEdgeIntersections` in
 * mermaid/src/rendering-util/rendering-elements/lineJump.ts): of a horizontal and a
 * vertical segment the horizontal one jumps; of two segments with the same
 * orientation the later polyline does.
 */
export function findCrossings(polylines) {
  const crossings = [];
  for (let i = 0; i < polylines.length; i += 1) {
    const a = polylines[i].points;
    for (let j = i + 1; j < polylines.length; j += 1) {
      const b = polylines[j].points;
      for (let si = 0; si + 1 < a.length; si += 1) {
        for (let sj = 0; sj + 1 < b.length; sj += 1) {
          const hit = segmentCrossing(a[si], a[si + 1], b[sj], b[sj + 1]);
          if (!hit) continue;
          const aHorizontal = horizontal(a[si], a[si + 1]);
          const onA = aHorizontal !== horizontal(b[sj], b[sj + 1]) && aHorizontal;
          crossings.push(
            onA
              ? { id: polylines[i].id, segIndex: si, t: hit.tA, point: hit.point }
              : { id: polylines[j].id, segIndex: sj, t: hit.tB, point: hit.point },
          );
        }
      }
    }
  }
  return crossings;
}

/** How much of the leg `points[i] → points[i + 1]` a rounded corner at `points[i]` takes. */
function cornerCut(points, i) {
  if (i <= 0 || i >= points.length - 1) return 0;
  const before = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  const after = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
  return Math.min(CORNER_RADIUS, before / 2, after / 2);
}

/**
 * `points` with a half circle at each of `crossings` (this polyline's, from
 * `findCrossings`), drawn as points every 30° along it. Cytoscape's `round-segments`
 * rounds those corners, so the polygon reads as an arc.
 *
 * Mermaid's rules (`rewriteEdgePath`, `getArcSweepFlag`): a jump on a horizontal
 * segment bumps up and one on a vertical segment bumps right, whichever way the
 * segment runs. Its radius is clamped so it stays clear of the corners at either end
 * of the segment and of the next jump; one clamped below MIN_HOP_RADIUS is skipped.
 */
export function addHops(points, crossings, radius = HOP_RADIUS) {
  if (!crossings.length) return points;
  const bySegment = new Map();
  for (const crossing of crossings) {
    if (!bySegment.has(crossing.segIndex)) bySegment.set(crossing.segIndex, []);
    bySegment.get(crossing.segIndex).push(crossing);
  }
  const out = [points[0]];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const hops = (bySegment.get(i) ?? [])
      .map((crossing) => ({ point: crossing.point, d: crossing.t * length, r: radius }))
      .sort((p, q) => p.d - q.d);
    if (hops.length && length > EPSILON) {
      const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      // Up on a horizontal segment, right on a vertical one (y grows downwards).
      const n = horizontal(a, b) ? { x: 0, y: -1 } : { x: 1, y: 0 };
      const from = cornerCut(points, i);
      const to = length - cornerCut(points, i + 1);
      for (const hop of hops) hop.r = Math.min(hop.r, hop.d - from, to - hop.d);
      for (let k = 0; k + 1 < hops.length; k += 1) {
        const half = (hops[k + 1].d - hops[k].d) / 2;
        hops[k].r = Math.min(hops[k].r, half);
        hops[k + 1].r = Math.min(hops[k + 1].r, half);
      }
      for (const { point, r } of hops) {
        if (r < MIN_HOP_RADIUS) continue;
        for (let step = 0; step <= HOP_STEPS; step += 1) {
          const angle = (Math.PI * step) / HOP_STEPS;
          out.push({
            x: point.x - u.x * r * Math.cos(angle) + n.x * r * Math.sin(angle),
            y: point.y - u.y * r * Math.cos(angle) + n.y * r * Math.sin(angle),
          });
        }
      }
    }
    out.push(b);
  }
  return out;
}

/**
 * How far each link sharing its pair of nodes with another is shifted sideways, by
 * id. Links alone on their pair are left out.
 *
 * The lanes are centred on the shared path, `gap` apart. A link running the other
 * way round the pair travels its path backwards, so "to the right" points the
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
