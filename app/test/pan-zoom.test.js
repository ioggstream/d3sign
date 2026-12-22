import { describe, expect, it } from 'vitest';
import { fitView, MAX_ZOOM, MIN_ZOOM, zoomAround } from '../src/mermaidPreview/panZoom.js';

// A drawing point p is shown at p * k + (x, y).
const shown = (view, p) => ({ x: p.x * view.k + view.x, y: p.y * view.k + view.y });
const drawn = (view, px, py) => ({ x: (px - view.x) / view.k, y: (py - view.y) / view.k });

describe('zoomAround', () => {
  it('keeps the drawing point under the cursor', () => {
    const before = { k: 1.5, x: 40, y: -20 };
    const under = drawn(before, 120, 80);
    const after = zoomAround(before, 2, 120, 80);
    expect(after.k).toBe(3);
    const pixel = shown(after, under);
    expect(pixel.x).toBeCloseTo(120);
    expect(pixel.y).toBeCloseTo(80);
  });

  it('clamps the scale and still keeps the cursor point', () => {
    const up = zoomAround({ k: 4, x: 0, y: 0 }, 100, 50, 50);
    expect(up.k).toBe(MAX_ZOOM);
    expect(shown(up, { x: 12.5, y: 12.5 }).x).toBeCloseTo(50);
    expect(zoomAround({ k: 0.2, x: 0, y: 0 }, 0.01, 0, 0).k).toBe(MIN_ZOOM);
  });
});

describe('fitView', () => {
  it('shrinks a large drawing to fit and centres it', () => {
    const view = fitView(1000, 500, 532, 432, 16);
    expect(view.k).toBeCloseTo(0.5);
    expect(view.x).toBeCloseTo(16);
    expect(view.y).toBeCloseTo((432 - 250) / 2);
  });

  it('never enlarges a small drawing', () => {
    const view = fitView(100, 50, 800, 600);
    expect(view.k).toBe(1);
    expect(view.x).toBe(350);
    expect(view.y).toBe(275);
  });

  it('returns identity for an empty drawing', () => {
    expect(fitView(0, 0, 800, 600)).toEqual({ k: 1, x: 0, y: 0 });
  });
});
