import { describe, it, expect } from 'vitest';
import { Parser } from 'n3';
import { GraphStore } from '../src/rdf/store.js';
import { buildGraphModel } from '../src/rdf/graphModel.js';
import { toCytoscapeElements } from '../src/viz/toCytoscape.js';

const DATA_FLOW = { readsAsDataFlow: true };

function passThrough(model, { direction = new Map() } = {}) {
  return {
    visiblePredicates: new Set(model.edges.map((e) => e.predicate)),
    visibleKinds: new Set(model.edges.map((e) => e.kind)),
    direction,
    foldedNodes: new Set(),
  };
}

function modelOf(turtle) {
  const store = new GraphStore();
  store.addQuads(
    new Parser().parse(`
      @prefix d3f: <http://d3fend.mitre.org/ontologies/d3fend.owl#> .
      @prefix G: <urn:d3fend-graph:> .
      ${turtle}
    `),
  );
  return buildGraphModel(store);
}

/** The drawn links as `{ arrow, data }`, with `arrow` as `source label target`. */
function drawn(model, viewOptions, filterState = passThrough(model)) {
  const short = (iri) => iri.replace('urn:d3fend-graph:', '');
  return toCytoscapeElements(model, filterState, viewOptions)
    .elements.filter((el) => el.data.source)
    .map((el) => ({
      arrow: `${short(el.data.source)} ${el.data.label} ${short(el.data.target)}`,
      data: el.data,
    }));
}

const arrowsOf = (...args) => drawn(...args).map((d) => d.arrow).sort();

// `b d3f:reads a . b d3f:writes c .` should be drawn `a o--reads-- b --writes--> c`.
const EXAMPLE = `
  G:b a d3f:Process ; d3f:reads G:a ; d3f:writes G:c .
  G:a a d3f:File .
  G:c a d3f:File .
`;

describe('toCytoscapeElements — reads as data flow', () => {
  it('leaves every link as written when the preference is off', () => {
    expect(arrowsOf(modelOf(EXAMPLE), {})).toEqual(['b d3f:reads a', 'b d3f:writes c']);
  });

  it('draws a reading link from the read end to the reader, labelled as written', () => {
    expect(arrowsOf(modelOf(EXAMPLE), DATA_FLOW)).toEqual(['a d3f:reads b', 'b d3f:writes c']);
  });

  it('keeps the circle on the read end and marks the link for a headless target', () => {
    const reads = drawn(modelOf(EXAMPLE), DATA_FLOW).find((d) => d.data.predicate === 'd3f:reads');
    expect(reads.data.sourceEffect).toBe('reading');
    expect(reads.data.targetEffect).toBeUndefined();
    expect(reads.data.readFlow).toBe(true);
  });

  it('leaves a non-reading link unmarked', () => {
    const writes = drawn(modelOf(EXAMPLE), DATA_FLOW).find((d) => d.data.predicate === 'd3f:writes');
    expect(writes.data.readFlow).toBeUndefined();
  });

  it('leaves a link whose read end is already the subject as written', () => {
    const model = modelOf('G:x a d3f:File ; d3f:accessed-by G:p . G:p a d3f:Process .');
    expect(arrowsOf(model, DATA_FLOW)).toEqual(['x d3f:accessed-by p']);
  });

  it('leaves a control-flow link that reads as written: caller to callee', () => {
    const model = modelOf(`
      G:pipe a d3f:ServiceApplication ; d3f:invokes G:task ; d3f:queries G:db .
      G:task a d3f:ContainerProcess .
      G:db a d3f:Database .
    `);
    expect(arrowsOf(model, DATA_FLOW)).toEqual(['pipe d3f:invokes task', 'pipe d3f:queries db']);
  });

  it('wins over an explicit swap and over orientByFlow', () => {
    const model = modelOf(EXAMPLE);
    const swapped = passThrough(model, { direction: new Map([['d3f:reads', 'inverse']]) });
    expect(arrowsOf(model, DATA_FLOW, swapped)).toContain('a d3f:reads b');
    expect(arrowsOf(model, { ...DATA_FLOW, orientByFlow: true })).toContain('a d3f:reads b');
  });
});
