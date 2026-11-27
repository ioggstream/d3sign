/**
 * How a link gets past the nodes in its way, and how that is handed to cytoscape
 * (src/viz/linkRoutes.js). Pure geometry: boxes in, attachments and two arrays out.
 *
 * The sign convention is the thing most worth pinning. Under `edge-distances:
 * endpoints` cytoscape places a segment at `vectorNormInverse * distance` off the
 * line between the two attachments, and `vectorNormInverse` is `(-u.y, u.x)` — see
 * `findMidptPtsEtc` in
 * node_modules/cytoscape/src/extensions/renderer/base/coord-ele-math/edge-control-points.mjs.
 * With y growing downwards that is the right-hand side of the direction of travel.
 */

import { describe, it, expect } from 'vitest';
import {
  clipSegment,
  laneOffsets,
  linkRoute,
  naturalPath,
  offsetPolyline,
  orthogonalRoute,
  projectRoute,
  reverseRoute,
} from '../src/viz/linkRoutes.js';

/** A box as linkRoutes reads one: centre first. */
const box = (x, y, width = 40, height = 20) => ({ x, y, width, height });

/** An endpoint whose body and occupied box are one and the same. */
const end = (x, y, width = 40, height = 20) => ({ x, y, body: box(x, y, width, height), box: box(x, y, width, height) });

/** The polyline cytoscape would draw for a projected route, in drawing coordinates. */
function drawn(source, target, projected) {
  const a = { x: source.x + projected.sourceEndpoint[0], y: source.y + projected.sourceEndpoint[1] };
  const b = { x: target.x + projected.targetEndpoint[0], y: target.y + projected.targetEndpoint[1] };
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  const n = { x: -dy / length, y: dx / length };
  const bends = projected.weights.map((w, i) => ({
    x: a.x + dx * w + n.x * projected.distances[i],
    y: a.y + dy * w + n.y * projected.distances[i],
  }));
  return [a, ...bends, b];
}

function hitsAny(points, boxes) {
  for (let i = 0; i + 1 < points.length; i += 1) {
    for (const b of boxes) if (clipSegment(points[i], points[i + 1], b)) return true;
  }
  return false;
}

function rightAngled(points) {
  for (let i = 0; i + 1 < points.length; i += 1) {
    const dx = Math.abs(points[i].x - points[i + 1].x);
    const dy = Math.abs(points[i].y - points[i + 1].y);
    if (dx > 0.05 && dy > 0.05) return false;
  }
  return true;
}

/** Routes, offsets and projects one link the way viz/graphPane.js does. */
function draw(source, target, obstacles, options = {}) {
  const { route } = linkRoute(source, target, obstacles, options);
  if (!route) return null;
  return drawn(source, target, projectRoute(source, target, offsetPolyline(route.points, options.lane ?? 0)));
}

describe('projectRoute', () => {
  it('states the attachments against the positions and a bend against the line between them', () => {
    const projected = projectRoute(end(0, 0), end(100, 0), [
      { x: 20, y: 0 },
      { x: 50, y: -20 },
      { x: 80, y: 0 },
    ]);
    expect(projected.sourceEndpoint).toEqual([20, 0]);
    expect(projected.targetEndpoint).toEqual([-20, 0]);
    expect(projected.weights).toEqual([0.5]);
    expect(projected.distances).toEqual([-20]);
  });

  it('signs a bend to the right of the direction of travel positive', () => {
    const projected = projectRoute(end(100, 0), end(0, 0), [
      { x: 80, y: 0 },
      { x: 50, y: -20 },
      { x: 20, y: 0 },
    ]);
    expect(projected.distances).toEqual([20]);
  });

  it('gives a route with no bend one point on the line, since cytoscape draws none as nothing', () => {
    const projected = projectRoute(end(0, 0), end(100, 0), [{ x: 20, y: 0 }, { x: 80, y: 0 }]);
    expect(projected.weights).toEqual([0.5]);
    expect(projected.distances).toEqual([0]);
  });
});

describe('offsetPolyline', () => {
  it('moves every leg by the same amount, so the corners stay square', () => {
    const points = [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 80 }, { x: 100, y: 80 }];
    const moved = offsetPolyline(points, 5);
    expect(rightAngled(moved)).toBe(true);
    // Right of travel: below a rightward leg, left of a downward one.
    expect(moved[0]).toEqual({ x: 0, y: 5 });
    expect(moved[1]).toEqual({ x: 45, y: 5 });
    expect(moved[2]).toEqual({ x: 45, y: 85 });
    expect(moved[3]).toEqual({ x: 100, y: 85 });
  });
});

describe('naturalPath', () => {
  it('is the straight line for bezier links', () => {
    expect(naturalPath(end(0, 0), end(100, 50), 'bezier')).toHaveLength(2);
  });

  it('turns halfway across the gap between the bodies for taxi links', () => {
    // Bodies 40 wide: the gap runs from x=20 to x=180, so the turn is at 100.
    expect(naturalPath(end(0, 0), end(200, 50), 'round-taxi').slice(1, 3)).toEqual([
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ]);
  });
});

describe('linkRoute', () => {
  it('leaves a link with a clear line alone', () => {
    expect(linkRoute(end(0, 0), end(200, 0), [box(100, 100)])).toEqual({ route: null, blocked: false });
  });

  it('bends a link around a leaf node in its way, square at both ends', () => {
    const source = end(0, 0);
    const target = end(300, 0);
    const obstacle = box(150, 0);
    const points = draw(source, target, [obstacle], { clearance: 10 });
    expect(points).not.toBeNull();
    expect(hitsAny(points, [obstacle])).toBe(false);
    expect(rightAngled(points)).toBe(true);
  });

  it('keeps a lane square too', () => {
    const points = draw(end(0, 0), end(300, 40), [box(150, 20, 60, 60)], { clearance: 10, lane: 4 });
    expect(rightAngled(points)).toBe(true);
  });

  it('checks the taxi path the reader sees, not the straight line', () => {
    // The straight line from (0,0) to (200,100) crosses x=100 at y=50, clear of a box
    // spanning y 80..90; the taxi path's vertical leg at x=100 runs right through it.
    const obstacle = box(100, 85, 20, 10);
    expect(linkRoute(end(0, 0), end(200, 100), [obstacle], { edgeStyle: 'bezier' }).route).toBeNull();
    expect(linkRoute(end(0, 0), end(200, 100), [obstacle], { edgeStyle: 'round-taxi' }).route).not.toBeNull();
  });

  it('holds on to a route until the path is clear by a full clearance', () => {
    // 9px off the line: inside the clearance, outside half of it.
    const obstacle = box(100, 9, 40, 0);
    expect(linkRoute(end(0, 0), end(200, 0), [obstacle], { clearance: 12 }).route).toBeNull();
    expect(linkRoute(end(0, 0), end(200, 0), [obstacle], { clearance: 12, routed: true }).route).not.toBeNull();
  });

  it('routes a clear link when forced, which is how a taxi pair gets lanes', () => {
    expect(linkRoute(end(0, 0), end(200, 0), [], { force: true }).route).not.toBeNull();
  });

  it('keeps a link between two nodes in one container inside it', () => {
    const source = end(0, 0);
    const target = end(300, 0);
    const bounds = box(150, 0, 400, 160);
    const points = draw(source, target, [box(150, 0, 40, 80)], { clearance: 10, bounds });
    for (const point of points) {
      expect(Math.abs(point.x - bounds.x)).toBeLessThanOrEqual(bounds.width / 2);
      expect(Math.abs(point.y - bounds.y)).toBeLessThanOrEqual(bounds.height / 2);
    }
  });

  it('reports a link it cannot route as blocked', () => {
    const ring = [box(300, -60, 200, 20), box(300, 60, 200, 20), box(210, 0, 20, 140), box(390, 0, 20, 140)];
    expect(linkRoute(end(0, 0), end(300, 0), ring, { clearance: 10 })).toEqual({ route: null, blocked: true });
  });

  it('never draws a routed link through an obstacle or off the right angle, whatever the arrangement', () => {
    // A fixed pseudo-random sequence, so a failure is reproducible.
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    let routed = 0;
    for (let round = 0; round < 60; round += 1) {
      const source = end(0, 0);
      const target = end(400, Math.round(random() * 200 - 100));
      const obstacles = Array.from({ length: 6 }, () =>
        box(60 + random() * 280, random() * 300 - 150, 20 + random() * 40, 20 + random() * 40),
      );
      const points = draw(source, target, obstacles, { clearance: 8, lane: round % 3 === 0 ? 3 : 0 });
      if (!points) continue;
      routed += 1;
      expect(hitsAny(points, obstacles)).toBe(false);
      expect(rightAngled(points)).toBe(true);
    }
    // Otherwise the loop above could pass by never routing anything.
    expect(routed).toBeGreaterThan(10);
  });
});

describe('orthogonalRoute', () => {
  it('prefers fewer bends over a marginally shorter path', () => {
    const { points } = orthogonalRoute(end(0, 0), end(300, 0), [box(150, 0)], { clearance: 10 });
    // Out, over, back: a detour round one box needs no more than four corners.
    expect(points.length - 2).toBeLessThanOrEqual(4);
  });

  it('keeps the sides it was last routed through, so a drag does not flip it', () => {
    // A box straight across the line: over the top and under the bottom cost the same.
    const obstacle = box(150, 0, 40, 40);
    const over = orthogonalRoute(end(0, 0), end(300, 0), [obstacle], { clearance: 10, prefer: { startDir: 3, endDir: 3 } });
    const under = orthogonalRoute(end(0, 0), end(300, 0), [obstacle], { clearance: 10, prefer: { startDir: 1, endDir: 1 } });
    expect(Math.min(...over.points.map((p) => p.y))).toBeLessThan(0);
    expect(Math.max(...under.points.map((p) => p.y))).toBeGreaterThan(0);
  });

  it('avoids leaving downwards across the node’s own label when another side does as well', () => {
    // Down then right, or right then down: one bend either way, and only the first
    // crosses the label.
    const labelled = { x: 0, y: 0, body: box(0, 0, 40, 20), box: box(0, 15, 60, 50) };
    const { startDir } = orthogonalRoute(labelled, end(200, 300), [], { clearance: 10 });
    expect(startDir).toBe(0);
  });
});

describe('reverseRoute', () => {
  it('swaps the ends and their sides', () => {
    const route = { points: [{ x: 0, y: 0 }, { x: 1, y: 0 }], startDir: 0, endDir: 2 };
    expect(reverseRoute(route)).toEqual({ points: [{ x: 1, y: 0 }, { x: 0, y: 0 }], startDir: 2, endDir: 0 });
  });
});

describe('laneOffsets', () => {
  it('spreads links sharing a pair around the route, and leaves a lone link out', () => {
    const offsets = laneOffsets(
      [
        { id: 'a', source: 'n1', target: 'n2' },
        { id: 'b', source: 'n1', target: 'n2' },
        { id: 'c', source: 'n1', target: 'n3' },
      ],
      10,
    );
    expect(offsets.get('a')).toBe(-5);
    expect(offsets.get('b')).toBe(5);
    expect(offsets.has('c')).toBe(false);
  });

  it('flips the sign for a link running the other way round the pair', () => {
    const offsets = laneOffsets(
      [
        { id: 'a', source: 'n1', target: 'n2' },
        { id: 'b', source: 'n2', target: 'n1' },
      ],
      10,
    );
    // Both measured to the right of their own travel, which point opposite ways:
    // the two lanes land on opposite sides of the route.
    expect(offsets.get('a')).toBe(-5);
    expect(offsets.get('b')).toBe(-5);
  });
});
