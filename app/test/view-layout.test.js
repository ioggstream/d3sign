/**
 * The diagram view's layout (docs/adr/0048-diagram-view-rewrite.md).
 *
 * Two parts: `toElk` unit tests on hand-made ViewSpecs, and the quality gate (D6)
 * — every example, in both styles, through the real parser, model, transform and
 * elkjs, measured with `layoutMetrics`.
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createDocumentModel } from '../src/rdf/documentModel.js';
import { GraphStore } from '../src/rdf/store.js';
import { buildGraphModel } from '../src/rdf/graphModel.js';
import { toViewSpec } from '../src/view/transform.js';
import { toElk, layoutView, STYLES } from '../src/view/layout/elkGraph.js';
import { geometryMetrics } from '../src/view/layout/geometryMetrics.js';
import { nodeLines, containerTitle } from '../src/view/layout/measure.js';

let elk;
beforeAll(async () => {
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js');
  elk = new ELK();
});

/** A ViewSpec from `{ id: parent|null }` and `[source, target, kind]`. */
function spec(parents, links) {
  const nodes = new Map(
    Object.entries(parents).map(([id, parent]) => [
      id,
      { id, displayId: id, children: [], ...(parent ? { parent } : {}) },
    ]),
  );
  const roots = [];
  for (const node of nodes.values()) {
    if (node.parent) nodes.get(node.parent).children.push(node.id);
    else roots.push(node.id);
  }
  const edges = links.map(([source, target, kind = 'data-flow']) => ({
    id: `${source}->${target}`,
    source,
    target,
    kind,
    label: 'd3f:x',
  }));
  return { nodes, roots, edges, stats: {} };
}

/** `edge id → id of the ELK node whose edges list holds it` ('__root__' for root). */
function edgeHomes(graph, into = new Map()) {
  for (const e of graph.edges ?? []) into.set(e.id, graph.id);
  for (const c of graph.children ?? []) edgeHomes(c, into);
  return into;
}

describe('toElk', () => {
  const s = spec(
    { a: null, C: null, b: 'C', c: 'C', D: 'C', d: 'D' },
    [
      ['a', 'b'],
      ['b', 'c'],
      ['b', 'd'],
      ['d', 'c'],
      ['C', 'c'],
    ],
  );

  it('declares each edge in the lowest container holding both ends', () => {
    const homes = edgeHomes(toElk(s));
    expect(homes.get('a->b')).toBe('__root__');
    expect(homes.get('b->c')).toBe('C');
    expect(homes.get('b->d')).toBe('C');
    expect(homes.get('d->c')).toBe('C');
    expect(homes.get('C->c')).toBe('C');
  });

  it('nests containers and sizes only leaves', () => {
    const graph = toElk(s);
    const C = graph.children.find((n) => n.id === 'C');
    expect(C.width).toBeUndefined();
    expect(C.children.map((n) => n.id)).toEqual(['b', 'c', 'D']);
    const b = C.children.find((n) => n.id === 'b');
    expect(b.width).toBeGreaterThan(0);
    expect(b.height).toBeGreaterThan(0);
  });

  it('puts every node at the root when the data-flow style flattens containers', () => {
    const graph = toElk(s, { style: 'dataflow', flattenContainers: true });
    expect(graph.children.map((n) => n.id).sort()).toEqual(['C', 'D', 'a', 'b', 'c', 'd']);
    expect(new Set(edgeHomes(graph).values())).toEqual(new Set(['__root__']));
  });

  it('ranks only flow links in the data-flow style', () => {
    const graph = toElk(spec({ a: null, b: null, c: null }, [['a', 'b'], ['b', 'c', 'other']]), {
      style: 'dataflow',
    });
    const byId = new Map(graph.edges.map((e) => [e.id, e]));
    expect(byId.get('a->b').layoutOptions['elk.layered.priority.direction']).toBe('10');
    expect(byId.get('b->c').layoutOptions['elk.layered.priority.direction']).toBe('0');
  });

  it('returns absolute coordinates: a child lies inside its container', async () => {
    const geometry = await layoutView(elk, s);
    const C = geometry.nodes.get('C');
    for (const id of ['b', 'c', 'd']) {
      const n = geometry.nodes.get(id);
      expect(n.x).toBeGreaterThanOrEqual(C.x);
      expect(n.y).toBeGreaterThanOrEqual(C.y);
      expect(n.x + n.width).toBeLessThanOrEqual(C.x + C.width);
      expect(n.y + n.height).toBeLessThanOrEqual(C.y + C.height);
    }
    // Every edge starts on its source and ends on its target — including `d->c`,
    // whose source sits one container deeper than the container it is declared in.
    const near = (p, n) =>
      p.x >= n.x - 1 && p.x <= n.x + n.width + 1 && p.y >= n.y - 1 && p.y <= n.y + n.height + 1;
    expect(geometry.edges.map((e) => e.id).sort()).toEqual(s.edges.map((e) => e.id).sort());
    for (const e of geometry.edges) {
      expect(near(e.points[0], geometry.nodes.get(e.source)), `${e.id} start`).toBe(true);
      expect(near(e.points.at(-1), geometry.nodes.get(e.target)), `${e.id} end`).toBe(true);
    }
  });
});

describe('label detail "Name only" (ADR 0015)', () => {
  const typed = { id: 'n', displayId: ':n', name: 'Web server', rdfType: 'd3f:Server', children: [] };
  const roles = (lines) => lines.map((l) => l.role);

  it('drops the class line from a leaf and a container title', () => {
    expect(roles(nodeLines(typed))).toContain('type');
    expect(roles(nodeLines(typed, { nameOnly: true }))).not.toContain('type');
    expect(roles(containerTitle(typed).lines)).toContain('type');
    expect(roles(containerTitle(typed, undefined, { nameOnly: true }).lines)).not.toContain('type');
  });

  it('sizes a leaf without the class line', () => {
    const s = spec({ n: null }, []);
    Object.assign(s.nodes.get('n'), typed, { id: 'n' });
    const full = toElk(s).children[0];
    const nameOnly = toElk(s, { nameOnly: true }).children[0];
    expect(nameOnly.height).toBeLessThanOrEqual(full.height);
    expect(nameOnly.width).toBeLessThanOrEqual(full.width);
  });
});

const examplesDir = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '../src/data/examples');
const EXAMPLES = readdirSync(examplesDir)
  .filter((f) => f.endsWith('.md') && !f.startsWith('testcase'))
  .sort();

function exampleSpec(file) {
  const doc = createDocumentModel({ enrichmentTurtle: '' });
  doc.setText(readFileSync(path.join(examplesDir, file), 'utf-8'));
  const store = new GraphStore();
  const edgeComments = [];
  for (const c of doc.contributions()) {
    if (c.kind !== 'diagram') continue;
    store.replaceGraph(c.name, c.quads);
    edgeComments.push(...(c.edgeComments ?? []));
  }
  return toViewSpec(buildGraphModel(store, { edgeComments }));
}

describe('quality gate (ADR 0048 D6)', () => {
  const report = [];

  for (const file of EXAMPLES) {
    for (const style of STYLES) {
      it(`${file} — ${style}: no link through a node, no overlap, no diagonal`, async () => {
        const s = exampleSpec(file);
        const geometry = await layoutView(elk, s, { style });
        const { counts, offenders } = geometryMetrics(geometry, s);
        report.push({ example: file.replace(/\.md$/, ''), style, ...counts });
        expect(offenders.linkThroughNode).toEqual([]);
        expect(offenders.nodeOverlap).toEqual([]);
        expect(offenders.diagonalLegs).toEqual([]);
      });
    }
  }

  it('reports crossings, bends and area', () => {
    // For comparison against app/.snapshots/baseline.json, not asserted.
    console.table(report);
  });
});
