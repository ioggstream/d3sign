import { describe, it, expect } from 'vitest';
import { Parser } from 'n3';
import { GraphStore } from '../src/rdf/store.js';
import { buildSplitModels } from '../src/rdf/splitModels.js';
import { gridShape } from '../src/viz/layouts.js';

const PREAMBLE = `
@prefix d3f: <http://d3fend.mitre.org/ontologies/d3fend.owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix G: <urn:d3fend-graph:> .
`;

const A = 'urn:d3fend-graph:a';
const B = 'urn:d3fend-graph:b';
const iri = (id) => `urn:d3fend-graph:${id}`;

/** Two named graphs sharing `x`; `y` is typed only in B but linked from A. */
function twoGraphStore() {
  const store = new GraphStore();
  store.addQuads(
    new Parser().parse(`${PREAMBLE}
      GRAPH <${A}> {
        G:x a d3f:Server ; rdfs:label "x from a" ; d3f:accesses G:y .
        G:h d3f:contains G:x .
      }
      GRAPH <${B}> {
        G:x a d3f:Host ; rdfs:label "x from b" ; d3f:reads G:z .
        G:y a d3f:Database .
        G:z a d3f:File .
      }`),
  );
  return store;
}

const contributions = [
  { name: A, label: 'G:a' },
  { name: B, label: 'G:b' },
];

const predicatesOf = (model) => model.edges.map((edge) => edge.predicate).sort();

describe('buildSplitModels', () => {
  it('builds one model per graph, in contribution order', () => {
    const entries = buildSplitModels(twoGraphStore(), contributions);
    expect(entries.map((entry) => [entry.name, entry.label])).toEqual([
      [A, 'G:a'],
      [B, 'G:b'],
    ]);
  });

  it('gives a shared node the classes and labels from every graph', () => {
    const [a, b] = buildSplitModels(twoGraphStore(), contributions);
    for (const model of [a.model, b.model]) {
      expect(model.nodes.get(iri('x')).types.sort()).toEqual([
        'http://d3fend.mitre.org/ontologies/d3fend.owl#Host',
        'http://d3fend.mitre.org/ontologies/d3fend.owl#Server',
      ]);
    }
  });

  it('keeps each link in the graph that states it', () => {
    const [a, b] = buildSplitModels(twoGraphStore(), contributions);
    expect(predicatesOf(a.model)).toEqual(['d3f:accesses']);
    expect(predicatesOf(b.model)).toEqual(['d3f:reads']);
    expect(a.model.nodes.has(iri('z'))).toBe(false);
  });

  it('does not carry containment into another graph', () => {
    const [a, b] = buildSplitModels(twoGraphStore(), contributions);
    expect(a.model.parentOf.get(iri('x'))).toBe(iri('h'));
    expect(b.model.parentOf.has(iri('x'))).toBe(false);
    expect(b.model.nodes.has(iri('h'))).toBe(false);
  });

  it('types a node linked in one graph from the graph that types it', () => {
    const [a] = buildSplitModels(twoGraphStore(), contributions);
    expect(a.model.nodes.get(iri('y')).types).toEqual([
      'http://d3fend.mitre.org/ontologies/d3fend.owl#Database',
    ]);
  });

  it('skips a graph with no quads in the store', () => {
    const store = twoGraphStore();
    store.replaceGraph(B, []);
    const entries = buildSplitModels(store, contributions);
    expect(entries.map((entry) => entry.name)).toEqual([A]);
    expect(entries[0].model.nodes.get(iri('x')).label).toBe('x from a');
  });
});

describe('gridShape', () => {
  it('tiles drawings as square as it can', () => {
    expect(gridShape(0)).toEqual({ cols: 1, rows: 1 });
    expect(gridShape(1)).toEqual({ cols: 1, rows: 1 });
    expect(gridShape(2)).toEqual({ cols: 2, rows: 1 });
    expect(gridShape(4)).toEqual({ cols: 2, rows: 2 });
    expect(gridShape(5)).toEqual({ cols: 3, rows: 2 });
  });
});
