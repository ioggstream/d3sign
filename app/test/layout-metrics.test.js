/**
 * The drawing-quality counts the snapshot script reports (src/viz/layoutMetrics.js).
 * Each case is the smallest drawing that should, or should not, count once.
 */

import { describe, it, expect } from 'vitest';
import { layoutMetrics, segmentHitsBox, segmentsCross } from '../src/viz/layoutMetrics.js';

const box = (x, y, w = 40, h = 20) => ({ x1: x - w / 2, y1: y - h / 2, x2: x + w / 2, y2: y + h / 2 });
const node = (id, x, y, parent = null, w, h) => ({ id, parent, box: box(x, y, w, h) });
const line = (...points) => points.map(([x, y]) => ({ x, y }));
const link = (id, source, target, points, extra = {}) => ({ id, source, target, kind: 'other', points, bends: 0, ...extra });

describe('segment geometry', () => {
  it('counts a segment through a box, not one along its edge', () => {
    expect(segmentHitsBox({ x: -50, y: 0 }, { x: 50, y: 0 }, box(0, 0))).toBe(true);
    expect(segmentHitsBox({ x: -50, y: 10 }, { x: 50, y: 10 }, box(0, 0))).toBe(false);
  });

  it('counts a proper crossing, not two segments meeting at an end', () => {
    expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true);
    expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 5 })).toBe(false);
  });
});

describe('layoutMetrics', () => {
  it('counts a link through a node that is not one of its ends', () => {
    const { counts, offenders } = layoutMetrics({
      nodes: [node('a', 0, 0), node('b', 200, 0), node('c', 100, 0)],
      edges: [link('ab', 'a', 'b', line([0, 0], [200, 0]))],
    });
    expect(counts.linkThroughNode).toBe(1);
    expect(offenders.linkThroughNode).toEqual([{ edge: 'ab', node: 'c' }]);
  });

  it('does not count the container a link leaves, nor what is inside an end', () => {
    const { counts } = layoutMetrics({
      nodes: [node('box', 0, 0, null, 100, 100), node('a', 0, 0, 'box'), node('b', 200, 0)],
      edges: [link('ab', 'a', 'b', line([0, 0], [200, 0])), link('boxb', 'box', 'b', line([0, 0], [200, 0]))],
    });
    expect(counts.linkThroughNode).toBe(0);
  });

  it('counts overlapping siblings, not a child inside its container', () => {
    const { counts } = layoutMetrics({
      nodes: [node('box', 0, 0, null, 100, 100), node('a', 0, 0, 'box'), node('b', 10, 5)],
      edges: [],
    });
    // b overlaps box and a; a inside box is fine.
    expect(counts.nodeOverlap).toBe(2);
  });

  it('counts links that cross, not links that share an end', () => {
    const { counts } = layoutMetrics({
      nodes: [node('a', 0, 0), node('b', 100, 100), node('c', 0, 100), node('d', 100, 0)],
      edges: [
        link('ab', 'a', 'b', line([0, 0], [100, 100])),
        link('cd', 'c', 'd', line([0, 100], [100, 0])),
        link('ad', 'a', 'd', line([0, 0], [100, 0])),
      ],
    });
    expect(counts.linkCrossing).toBe(1);
  });

  it('counts a flow link that runs right to left, and sums the bends', () => {
    const { counts } = layoutMetrics({
      nodes: [node('a', 200, 0), node('b', 0, 0)],
      edges: [link('ab', 'a', 'b', line([200, 0], [0, 0]), { kind: 'data-flow', bends: 2 })],
    });
    expect(counts.backwardFlow).toBe(1);
    expect(counts.bends).toBe(2);
  });
});
