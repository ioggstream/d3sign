/**
 * How a link is drawn as a polyline, how its crossings jump, and how that is handed
 * to cytoscape (src/viz/linkRoutes.js). Pure geometry: boxes in, polylines and two
 * arrays out.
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
  HOP_RADIUS,
  addHops,
  findCrossings,
  fitLayoutRoute,
  laneOffsets,
  naturalPath,
  offsetPolyline,
  projectRoute,
} from '../src/viz/linkRoutes.js';

/** A box as linkRoutes reads one: centre first. */
const box = (x, y, width = 40, height = 20) => ({ x, y, width, height });

/** An endpoint whose body and occupied box are one and the same. */
const end = (x, y, width = 40, height = 20) => ({ x, y, body: box(x, y, width, height), box: box(x, y, width, height) });

function rightAngled(points) {
  for (let i = 0; i + 1 < points.length; i += 1) {
    const dx = Math.abs(points[i].x - points[i + 1].x);
    const dy = Math.abs(points[i].y - points[i + 1].y);
    if (dx > 0.05 && dy > 0.05) return false;
  }
  return true;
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
  it('is none for bezier links', () => {
    expect(naturalPath(end(0, 0), end(100, 50), 'bezier')).toBeNull();
  });

  it('runs from side to side and turns halfway across the gap for taxi links', () => {
    // Bodies 40 wide: the gap runs from x=20 to x=180, so the turn is at 100.
    expect(naturalPath(end(0, 0), end(200, 50), 'round-taxi')).toEqual([
      { x: 20, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
      { x: 180, y: 50 },
    ]);
  });

  it('is one straight leg when the two nodes are level', () => {
    expect(naturalPath(end(0, 0), end(200, 0), 'round-taxi')).toEqual([{ x: 20, y: 0 }, { x: 180, y: 0 }]);
  });

  it('leaves vertically when the vertical gap is the larger', () => {
    expect(naturalPath(end(0, 0), end(10, 200), 'round-taxi')[0]).toEqual({ x: 0, y: 10 });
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

describe('fitLayoutRoute', () => {
  /** A leaf with a label below: body 40×20 at (x, y), occupied box 60 wide and 30 lower. */
  const leaf = (x, y) => ({ x, y, body: box(x, y, 40, 20), box: box(x, y + 15, 60, 50) });

  it('keeps a level route that already ends on the bodies', () => {
    expect(fitLayoutRoute([{ x: 20, y: 0 }, { x: 180, y: 0 }], end(0, 0), end(200, 0))).toEqual([
      { x: 20, y: 0 },
      { x: 180, y: 0 },
    ]);
  });

  it('keeps the bends of an orthogonal route', () => {
    const route = fitLayoutRoute(
      [{ x: 20, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 180, y: 80 }],
      end(0, 0),
      end(200, 80),
    );
    expect(route).toEqual([{ x: 20, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 80 }, { x: 180, y: 80 }]);
  });

  it('starts on the body side when the label makes the box wider', () => {
    const route = fitLayoutRoute([{ x: 30, y: 0 }, { x: 180, y: 0 }], leaf(0, 0), end(200, 0));
    expect(route[0]).toEqual({ x: 20, y: 0 });
  });

  it('steps up to the body outside the box when the layout left level with the label', () => {
    // y = 25 is below the body (which ends at 10) and inside the label.
    const route = fitLayoutRoute(
      [{ x: 30, y: 25 }, { x: 100, y: 25 }, { x: 100, y: 0 }, { x: 180, y: 0 }],
      leaf(0, 0),
      end(200, 0),
    );
    expect(route.slice(0, 3)).toEqual([{ x: 20, y: 10 }, { x: 38, y: 10 }, { x: 38, y: 25 }]);
  });

  it('shortens an end leg onto the body after a quarter turn left it off the side', () => {
    // A 100×40 node turned: the route left its old right side, 50 out, now 50 above.
    const wide = end(0, 0, 100, 40);
    const route = fitLayoutRoute([{ x: 0, y: -50 }, { x: 0, y: -150 }], wide, end(0, -170));
    expect(route[0]).toEqual({ x: 0, y: -20 });
  });

  it('refuses a route whose end is no longer on its node', () => {
    // The source moved 50 to the right after the layout.
    expect(fitLayoutRoute([{ x: 20, y: 0 }, { x: 180, y: 0 }], end(50, 0), end(200, 0))).toBeNull();
  });

  it('refuses a leg that is not right-angled', () => {
    expect(fitLayoutRoute([{ x: 20, y: 0 }, { x: 180, y: 40 }], end(0, 0), end(200, 40))).toBeNull();
  });

  it('refuses a route leaving below a leaf, across its own label', () => {
    expect(fitLayoutRoute([{ x: 0, y: 40 }, { x: 0, y: 100 }], leaf(0, 0), end(0, 110))).toBeNull();
  });
});

describe('findCrossings', () => {
  const horizontalLine = { id: 'h', points: [{ x: 0, y: 50 }, { x: 100, y: 50 }] };
  const verticalLine = { id: 'v', points: [{ x: 40, y: 0 }, { x: 40, y: 100 }] };

  it('makes the horizontal segment jump over the vertical one, in either order', () => {
    for (const lines of [[horizontalLine, verticalLine], [verticalLine, horizontalLine]]) {
      expect(findCrossings(lines)).toEqual([{ id: 'h', segIndex: 0, t: 0.4, point: { x: 40, y: 50 } }]);
    }
  });

  it('counts no crossing where one line ends on the other, or where two share an end', () => {
    const tee = { id: 't', points: [{ x: 40, y: 50 }, { x: 40, y: 100 }] };
    const shared = { id: 's', points: [{ x: 0, y: 50 }, { x: 0, y: 0 }] };
    expect(findCrossings([horizontalLine, tee])).toEqual([]);
    expect(findCrossings([horizontalLine, shared])).toEqual([]);
  });

  it('counts no crossing between overlapping parallel legs', () => {
    expect(findCrossings([horizontalLine, { id: 'p', points: [{ x: 20, y: 50 }, { x: 80, y: 50 }] }])).toEqual([]);
  });

  it('gives the segment index along the jumping polyline', () => {
    const bent = { id: 'b', points: [{ x: 40, y: -20 }, { x: 40, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 50 }] };
    const across = { id: 'a', points: [{ x: 20, y: -10 }, { x: 20, y: 30 }] };
    expect(findCrossings([bent, across])).toEqual([{ id: 'b', segIndex: 1, t: 0.5, point: { x: 20, y: 0 } }]);
  });
});

describe('addHops', () => {
  const line = [{ x: 0, y: 50 }, { x: 100, y: 50 }];
  const crossingAt = (x, segIndex = 0, length = 100) => ({ segIndex, t: x / length, point: { x, y: 50 } });

  it('leaves a polyline with no crossing alone', () => {
    expect(addHops(line, [])).toBe(line);
  });

  it('puts a half circle of the hop radius over the crossing, bumping up', () => {
    const hopped = addHops(line, [crossingAt(40)]);
    const arc = hopped.slice(1, -1);
    expect(arc).toHaveLength(7);
    expect(arc[0].x).toBeCloseTo(40 - HOP_RADIUS);
    expect(arc[6].x).toBeCloseTo(40 + HOP_RADIUS);
    for (const p of arc) {
      expect(Math.hypot(p.x - 40, p.y - 50)).toBeCloseTo(HOP_RADIUS);
      expect(p.y).toBeLessThanOrEqual(50 + 1e-9);
    }
    expect(arc[3]).toEqual({ x: expect.closeTo(40), y: expect.closeTo(50 - HOP_RADIUS) });
    expect(hopped[0]).toEqual(line[0]);
    expect(hopped[hopped.length - 1]).toEqual(line[1]);
  });

  it('bumps up whichever way the segment runs, and right on a vertical one', () => {
    const backwards = addHops([{ x: 100, y: 50 }, { x: 0, y: 50 }], [{ segIndex: 0, t: 0.6, point: { x: 40, y: 50 } }]);
    expect(Math.min(...backwards.map((p) => p.y))).toBeCloseTo(50 - HOP_RADIUS);
    const down = addHops([{ x: 40, y: 0 }, { x: 40, y: 100 }], [{ segIndex: 0, t: 0.5, point: { x: 40, y: 50 } }]);
    expect(Math.max(...down.map((p) => p.x))).toBeCloseTo(40 + HOP_RADIUS);
    expect(Math.min(...down.map((p) => p.x))).toBeCloseTo(40);
  });

  it('shrinks a hop next to a rounded corner so it stays clear of it', () => {
    // The corner at (100, 50) rounds 15 px off the leg; the crossing is 20 px before it.
    const bent = [{ x: 0, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 150 }];
    const hopped = addHops(bent, [crossingAt(80)]);
    const top = Math.min(...hopped.map((p) => p.y));
    expect(top).toBeCloseTo(50 - 5);
  });

  it('shares the room between two close hops', () => {
    const hopped = addHops(line, [crossingAt(40), crossingAt(48)]);
    expect(Math.min(...hopped.map((p) => p.y))).toBeCloseTo(50 - 4);
  });

  it('skips a hop clamped below two pixels', () => {
    const bent = [{ x: 0, y: 50 }, { x: 100, y: 50 }, { x: 100, y: 150 }];
    expect(addHops(bent, [crossingAt(84)])).toEqual(bent);
  });
});
