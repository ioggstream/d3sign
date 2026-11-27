/**
 * One view model per named graph, for the split view
 * (docs/adr/0046-split-view-by-graph.md).
 *
 * A graph's model is built from that graph's own quads plus what the other
 * visible graphs *say about* the resources it draws: their classes and their
 * literal-valued attributes. Links stated elsewhere — containment and membership
 * included — stay in the graph that states them, so each drawing shows one
 * graph's relations while a resource looks the same in every drawing it is in.
 */
import { PREFIXES } from './emit.js';
import { GraphStore } from './store.js';
import { buildGraphModel } from './graphModel.js';

const RDF_TYPE = PREFIXES.rdf + 'type';

const isResource = (term) => term.termType === 'NamedNode' || term.termType === 'BlankNode';

/** Whether a quad describes its subject rather than linking it to another resource. */
function isDescriptive(quad) {
  return quad.object.termType === 'Literal' || quad.predicate.value === RDF_TYPE;
}

/**
 * The resources a graph would draw: its subjects and the objects of its links.
 * A class is not one, so the object of `rdf:type` is left out.
 */
function drawnResourcesOf(quads) {
  const resources = new Set();
  for (const quad of quads) {
    if (isResource(quad.subject)) resources.add(quad.subject.value);
    if (isResource(quad.object) && quad.predicate.value !== RDF_TYPE) resources.add(quad.object.value);
  }
  return resources;
}

/**
 * `store` holds the visible graphs only (mountGraphView empties hidden ones), and
 * `contributions` is `{ name, label, edgeComments? }[]` in document order. Returns
 * `{ name, label, model }[]`, skipping graphs that have no quads in the store.
 */
export function buildSplitModels(store, contributions) {
  const quadsByGraph = new Map(contributions.map((c) => [c.name, store.getQuads(c.name)]));
  const entries = [];
  for (const contribution of contributions) {
    const own = quadsByGraph.get(contribution.name);
    if (!own.length) continue;
    const drawn = drawnResourcesOf(own);
    const graphStore = new GraphStore();
    graphStore.addQuads(own);
    for (const [name, quads] of quadsByGraph) {
      if (name === contribution.name) continue;
      graphStore.addQuads(quads.filter((q) => isDescriptive(q) && drawn.has(q.subject.value)));
    }
    entries.push({
      name: contribution.name,
      label: contribution.label ?? contribution.name,
      model: buildGraphModel(graphStore, { edgeComments: contribution.edgeComments ?? [] }),
    });
  }
  return entries;
}
