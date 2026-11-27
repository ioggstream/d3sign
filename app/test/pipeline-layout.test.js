/**
 * A store read by two pipes that each invoke a task must lay out left to right:
 * [store] → pipes → [tasks] (docs/adr/0047-node-placement-and-link-routing.md R-C9).
 *
 * It did not: `d3f:invokes` was neither data nor control flow, so the tasks' box got
 * no tier and no edge in ELK's input and was stacked beside the pipes; and `reads`
 * was drawn from the pipe to the stream, which put the store after its readers.
 *
 * The test runs the app's own pipeline — parser, model, elements, tiers, layout
 * options — and then elkjs on the graph cytoscape-elk would build from them: every
 * edge at the root, the layout options on the root, the per-node options on each
 * node (node_modules/cytoscape-elk/src/layout.js `makeGraph`).
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { parseDiagram } from '../src/parser/index.js';
import { emitQuads } from '../src/rdf/emit.js';
import { GraphStore } from '../src/rdf/store.js';
import { buildGraphModel } from '../src/rdf/graphModel.js';
import { toCytoscapeElements } from '../src/viz/toCytoscape.js';
import { TIER_FLOW_KINDS, tierLayers } from '../src/viz/tierLayers.js';
import { layoutOptions } from '../src/viz/layouts.js';
import { DEFAULT_PREFS } from '../src/viz/graphPrefs.js';

const DIAGRAM = `\`\`\`mermaid
graph LR

subgraph ddb[DynamoDB d3f:Cloud-basedDatabaseApplication]
  conv["Conversation and Bot table d3f:Database"]
  stream["Conversation table stream d3f:EventLog"]
end

pipeEmbed["EventBridge Pipe embedding d3f:ServiceApplication"]
pipeEval["EventBridge Pipe evaluation d3f:ServiceApplication"]

subgraph vpc[bcloud VPC private subnets d3f:IntranetNetwork]
  embed["Embedding ECS task d3f:ContainerProcess"]
  evalLab["Evaluation lab ECS task d3f:ContainerProcess"]
end

conv -->|d3f:produces| stream
pipeEmbed -.-o|d3f:reads| stream
pipeEval -.-o|d3f:reads| stream
pipeEmbed -->|d3f:invokes| embed
pipeEval -->|d3f:invokes| evalLab
\`\`\``;

let ELK;

beforeAll(async () => {
  ({ default: ELK } = await import('elkjs/lib/elk.bundled.js'));
});

/** The diagram's last IRI segment, which is the id the mermaid source used. */
const short = (iri) => iri.slice(iri.search(/[^:/#]+$/));

function drawnElements() {
  const ast = parseDiagram(DIAGRAM);
  const { quads, graphName } = emitQuads(ast, 'test');
  const store = new GraphStore();
  store.replaceGraph(graphName, quads);
  const model = buildGraphModel(store);
  const filterState = {
    visiblePredicates: new Set(model.edges.map((e) => e.predicate)),
    visibleKinds: new Set(model.edges.map((e) => e.kind)),
    direction: new Map(),
    foldedNodes: new Set(),
  };
  const { elements } = toCytoscapeElements(model, filterState, {
    readsAsDataFlow: DEFAULT_PREFS.readsAsDataFlow,
  });
  const nodes = elements.filter((el) => !el.data.source);
  const edges = elements.filter((el) => el.data.source);
  const parents = new Set(nodes.map((n) => n.data.parent).filter(Boolean));
  return {
    nodes: nodes.map((n) => ({
      id: n.data.id,
      isParent: parents.has(n.data.id),
      parentId: n.data.parent ?? null,
      data: n.data,
    })),
    edges: edges.map((e) => ({
      id: e.data.id,
      source: e.data.source,
      target: e.data.target,
      kind: e.data.kind,
      label: e.data.label,
    })),
  };
}

/** The ELK graph cytoscape-elk builds, from the elements and the app's layout options. */
function elkGraph({ nodes, edges }, tiers) {
  const options = layoutOptions('elk-layered', DEFAULT_PREFS, { tiers });
  const elkNodes = new Map(
    nodes.map((n) => {
      const cyLike = { id: () => n.id, isParent: () => n.isParent, data: () => n.data };
      const layoutOptions = options.nodeLayoutOptions(cyLike);
      return [n.id, { id: n.id, width: 80, height: 40, ...(layoutOptions ? { layoutOptions } : {}) }];
    }),
  );
  const root = { id: 'root', layoutOptions: options.elk, children: [], edges: [] };
  for (const n of nodes) {
    const k = elkNodes.get(n.id);
    if (n.parentId) (elkNodes.get(n.parentId).children ??= []).push(k);
    else root.children.push(k);
  }
  // What runLayout hands over under tiers: the flow links only (ADR 0047 R-C6).
  root.edges = edges
    .filter((e) => TIER_FLOW_KINDS.includes(e.kind))
    .map((e) => ({ id: e.id, sources: [e.source], targets: [e.target] }));
  return root;
}

/** `short id -> { left, right }`, absolute across the hierarchy. */
function extents(graph, offset = 0, into = new Map()) {
  for (const child of graph.children ?? []) {
    const left = offset + child.x;
    into.set(short(child.id), { left, right: left + child.width });
    extents(child, left, into);
  }
  return into;
}

describe('a store read by pipes that invoke tasks', () => {
  it('draws reads from the stream to each pipe, and invokes from each pipe to its task', () => {
    const arrows = drawnElements()
      .edges.map((e) => `${short(e.source)} ${e.label} ${short(e.target)}`)
      .sort();
    expect(arrows).toEqual([
      'conv d3f:produces stream',
      'pipeEmbed d3f:invokes embed',
      'pipeEval d3f:invokes evalLab',
      'stream d3f:reads pipeEmbed',
      'stream d3f:reads pipeEval',
    ]);
  });

  it('puts the store, the pipes and the tasks in successive tiers', () => {
    const { nodes, edges } = drawnElements();
    const tiers = tierLayers(nodes, edges);
    const tierOf = (id) => tiers.get(nodes.find((n) => short(n.id) === id).id);
    expect([tierOf('conv'), tierOf('stream'), tierOf('pipeEmbed'), tierOf('embed')]).toEqual([0, 1, 2, 3]);
    expect(tierOf('pipeEval')).toBe(2);
    expect(tierOf('evalLab')).toBe(3);
    expect(tierOf('ddb')).toBe(0);
    expect(tierOf('vpc')).toBe(3);
  });

  it('lays the store out left of the pipes, and the pipes left of the tasks', async () => {
    const drawing = drawnElements();
    const tiers = tierLayers(drawing.nodes, drawing.edges);
    const x = extents(await new ELK().layout(elkGraph(drawing, tiers)));
    for (const pipe of ['pipeEmbed', 'pipeEval']) {
      expect(x.get('ddb').right).toBeLessThan(x.get(pipe).left);
      expect(x.get(pipe).right).toBeLessThan(x.get('vpc').left);
    }
  });
});
