import { DataFactory } from 'n3';
import {
  PREFIXES,
  PROVENANCE,
  expandCurie,
  nodeIri,
  isWritablePredicate,
} from './prefixes.js';

// Vocabulary facts moved to rdf/prefixes.js; re-exported so existing importers
// keep working. New code imports them from prefixes.js.
export {
  PREFIXES,
  TEMPLATE_PREFIX,
  PROVENANCE,
  TYPING_PREFIXES,
  expandCurie,
  curieWith,
  curieForGraphName,
  nodeIri,
  isWritablePredicate,
  inversePredicateOf,
} from './prefixes.js';

const { namedNode, literal, quad } = DataFactory;

/**
 * The predicates a subgraph title may name that are stated *from the container* —
 * `dc d3f:contains ws-1`, not `ws-1 d3f:contains dc`. Everything else is written the
 * other way round, because the member is the subject of the relation that placed it:
 * `ws-1 d3f:has-location dc`.
 *
 * There is no way to derive the direction from the CURIE alone, and the completions
 * projection does not carry domain and range, so the exception is listed rather than
 * inferred. It is deliberately the containment family and nothing else — those are
 * the terms whose whole meaning is "this box holds these", which is what a subgraph
 * already says by being drawn.
 *
 * `d3f:contains` named explicitly is therefore the same emission as naming nothing,
 * which is the honest reading of writing it: the author asked for the default.
 */
const CONTAINER_STATED_PREDICATES = new Set(['d3f:contains', 'd3f:may-contain']);

/**
 * Predicates rewritten to their inverse on the way into the store, ends exchanged.
 *
 * One entry, and the reason is specific to it rather than a general policy on inverse
 * pairs: `d3f:contains` is the only predicate the graph view reads as *structure* — it
 * builds the cytoscape compound hierarchy from it and never draws it as a link
 * (`CONTAINMENT_PREDICATES` in rdf/graphModel.js). Left alone, `d3f:contained-by` says
 * the same thing about the same two resources and gets an arrow, so one fact has two
 * drawings depending on which leg the author happened to type.
 *
 * Normalizing here rather than teaching the model the second leg keeps one
 * representation of containment in the pipeline: the model, the fold, the Links filter,
 * the layouts and every stored SPARQL query go on knowing `d3f:contains` and nothing
 * else. It is the same move emit already makes for a subgraph title that names
 * `d3f:contains` explicitly (above) — the author asked for the default.
 *
 * `d3f:may-contain` / `d3f:may-be-contained-by` are deliberately absent: they assert a
 * possibility and a box asserts a fact.
 *
 * What this does not cover: RDF typed straight into the TriG pane or imported as a
 * `.ttl` never passes through emit ([ADR 0009](../../docs/adr/0009-direct-rdf-import.md),
 * rdf/parseTrig.js), so a hand-written `d3f:contained-by` quad is still drawn as a link.
 * Closing that would mean the model reading the predicate too, i.e. two representations.
 */
const NORMALIZED_INVERSES = new Map([['d3f:contained-by', 'd3f:contains']]);

/**
 * The predicate to write and whether the triple's ends must be exchanged to write it.
 *
 * Callers keep using the CURIE *as the author typed it* for anything the author reads
 * back — warnings quote the line, not the rewrite.
 */
function normalizePredicate(curie) {
  const normalized = NORMALIZED_INVERSES.get(curie);
  return normalized ? { curie: normalized, swap: true } : { curie, swap: false };
}

/**
 * Every id carrying a class anywhere in the document, in any vocabulary a diagram may
 * write — the `taggedIds` `emitQuads` wants.
 *
 * It is a fact about the document, not about a block: a node id denotes one RDF
 * resource whatever block mentions it, so tagging it once tags it everywhere. That is
 * what lets a subgraph re-opened without a title keep containing its children
 * (db-replica.md), and what makes a bare id usable before its tagged declaration
 * (multi-site-platform.md wires `m1-web` in a block that does not type it). Passing a
 * per-block emission the ids of that block alone reads those references as untagged,
 * and an untagged endpoint is not a resource (`endpointIds` below).
 *
 * Template blocks are declarations rather than data, so they tag nothing — their
 * members exist only as the resources their instances generate.
 */
export function collectTaggedIds(diagrams) {
  const taggedIds = new Set();
  for (const d of diagrams) {
    if (d.isTemplate) continue;
    for (const n of d.ast.nodes) if (n.classes.length) taggedIds.add(n.id);
    for (const s of d.ast.subgraphs) if (s.classes.length) taggedIds.add(s.id);
  }
  return taggedIds;
}

/**
 * Converts a parsed diagram AST (see parser/index.js) into an array of N3 quads.
 *
 * This is the *only* mermaid-aware step: the quads are the sole hand-off to the
 * rest of the app, so anything the graph view needs must be representable in RDF
 * (see docs/adr/0014-graph-view-from-rdf-only.md). Purely presentational mermaid
 * syntax, such as the dotted/solid arrow style, is therefore dropped here.
 *
 * `taggedIds` widens the "does this id carry a d3f: class?" check beyond this
 * single AST to every block of the document (see main.js). Node identity is the
 * IRI, so a class attached to an id in any diagram types the same resource here
 * too — which is what lets a subgraph re-opened without a title (db-replica.md)
 * still count as tagged. Omitting it falls back to this AST alone.
 *
 * `provenance` carries what template expansion knows and mermaid cannot say: an
 * edge label needs a prefix in TYPING_PREFIXES and mermaid's only grouping device
 * is `subgraph`, which means `d3f:contains`, so writing membership into the
 * expanded source would either make `ds:` hand-writable or assert containment
 * that is not true (docs/adr/0031-architecture-templates.md). It is
 * `{ instances: [{ id, templateId }], members: [{ id, instanceId }] }`, and the
 * quads land in this diagram's graph like every other.
 *
 * Returns `{ quads, graphName, warnings, edgeComments }`. The warnings are about
 * links whose endpoints are not resources, which is a judgement `taggedIds` makes
 * and the parser of one block cannot. `edgeComments` is `{ subject, predicate,
 * object, graph, comment }[]`, one entry per quad an edge's %% comment block
 * describes — see the edge loop below.
 */
export function emitQuads(ast, diagramId, { taggedIds = null, provenance = null } = {}) {
  const quads = [];
  // Warnings about links, which only this step can raise: whether an endpoint is a
  // resource depends on `taggedIds`, a fact about the whole document that the parser
  // of a single block does not have. They join the parser's own in main.js.
  const warnings = [];
  const graph = namedNode(`urn:d3fend-graph:${diagramId}`);

  const nodeById = new Map(ast.nodes.map((n) => [n.id, n]));
  const subgraphById = new Map(ast.subgraphs.map((s) => [s.id, s]));

  const isTagged = (id) =>
    !!taggedIds?.has(id) ||
    !!subgraphById.get(id)?.classes.length ||
    !!nodeById.get(id)?.classes.length;

  // A subgraph declaration wins over a bare node occurrence of the same id,
  // except when only the occurrence knows the parent: `subgraph net ... padding
  // ... end` followed by a top-level `subgraph padding [...]` nests padding in
  // net, exactly as mermaid renders it.
  const declaredParent = (id) => subgraphById.get(id)?.parent ?? nodeById.get(id)?.parent;

  /**
   * The nearest *tagged* ancestor. An untagged subgraph is presentational
   * padding rather than an entity, so it emits no triples and is walked through:
   * its children are re-parented to whatever tagged container encloses it.
   *
   * "Tagged" means carrying a class in *any* vocabulary a diagram may write, not
   * just `d3f:` — `isTagged` only ever asked whether `classes` was non-empty, so
   * this held the moment the parser learned the other prefixes. ADR 0028 proposed
   * treating a `dpv:`-only subgraph as padding instead; that would have meant
   * adding a prefix check here to silently discard a tag the editor had just
   * autocompleted, so it is not done.
   */
  const effectiveParent = (id) => {
    let parentId = declaredParent(id);
    const seen = new Set([id]); // forward references can form cycles
    while (parentId && subgraphById.has(parentId) && !isTagged(parentId)) {
      if (seen.has(parentId)) return undefined;
      seen.add(parentId);
      parentId = declaredParent(parentId);
    }
    return parentId;
  };

  // Nodes before subgraphs, deduped by id: an id declared both ways (a bare node
  // inside one subgraph, a subgraph of its own elsewhere) is one child, listed
  // where the node first appeared.
  const childrenByParent = new Map();
  const placed = new Set();
  for (const id of [...ast.nodes.map((n) => n.id), ...ast.subgraphs.map((s) => s.id)]) {
    if (placed.has(id)) continue;
    placed.add(id);
    // Untagged ids are absent from the graph entirely, so nothing contains them.
    if (!isTagged(id)) continue;
    const parentId = effectiveParent(id);
    if (!parentId) continue;
    if (!childrenByParent.has(parentId)) childrenByParent.set(parentId, []);
    childrenByParent.get(parentId).push(id);
  }

  // The members an *untagged* box stands for when an edge names it — `vip
  // -->|d3f:connects| fe` writes one triple per member (testcases.md,
  // `subgraph-as-relationships`).
  //
  // The set is the one `d3f:contains` would have written had the box been tagged, so
  // the same walk decides both: an untagged member is not a resource and is skipped, an
  // untagged nested box is transparent, and a *tagged* nested box is itself the member
  // while its children are not. Where `effectiveParent` climbs past untagged boxes
  // looking for a tagged one, this stops at the first tagged ancestor — that box is the
  // member, and nothing above it can claim what it holds.
  const membersByBox = new Map();
  for (const id of placed) {
    if (!isTagged(id)) continue;
    const seen = new Set([id]); // forward references can form cycles
    let parentId = declaredParent(id);
    while (parentId && subgraphById.has(parentId) && !isTagged(parentId) && !seen.has(parentId)) {
      seen.add(parentId);
      if (!membersByBox.has(parentId)) membersByBox.set(parentId, []);
      membersByBox.get(parentId).push(id);
      parentId = declaredParent(parentId);
    }
  }

  for (const node of ast.nodes) {
    if (!node.classes.length) continue;
    const subject = namedNode(nodeIri(node.id));
    for (const cls of node.classes) {
      quads.push(quad(subject, namedNode(PREFIXES.rdf + 'type'), namedNode(expandCurie(cls)), graph));
    }
    if (node.label) {
      quads.push(quad(subject, namedNode(PREFIXES.rdfs + 'label'), literal(node.label), graph));
    }
    if (node.comment) {
      quads.push(quad(subject, namedNode(PREFIXES.rdfs + 'comment'), literal(node.comment), graph));
    }
  }

  for (const sg of ast.subgraphs) {
    if (!sg.classes.length) continue;
    const subject = namedNode(nodeIri(sg.id));
    for (const cls of sg.classes) {
      quads.push(quad(subject, namedNode(PREFIXES.rdf + 'type'), namedNode(expandCurie(cls)), graph));
    }
    if (sg.label) {
      quads.push(quad(subject, namedNode(PREFIXES.rdfs + 'label'), literal(sg.label), graph));
    }
  }

  // Containment reaches the graph view as d3f:contains triples, nothing else:
  // the view rebuilds the compound hierarchy from them (rdf/graphModel.js).
  //
  // Unless the subgraph title names a property, in which case that is the relation
  // the box stands for and `d3f:contains` is *not* also written: asserting both would
  // claim containment the author did not, and `d3f:contains` is transitive, so a
  // nested box would compose it into a path nobody stated
  // (docs/adr/0032-rejected-cytoscape-container-node-by-relation.md).
  //
  // The named predicate is written from the member's side — `G:webapp
  // d3f:has-location G:dc` — because that is the direction D3FEND declares it in, and
  // it is the same shape `ds:partOf` already has. That leaves the pair drawable as a
  // link today and re-readable as a parent later, should a box ever mean a third
  // thing: MEMBERSHIP_PREDICATES in rdf/graphModel.js is the seam, and adding an entry
  // there is the whole change. Nothing is grouped by it for now.
  for (const sg of ast.subgraphs) {
    // isTagged, not sg.classes: a subgraph re-opened without a title in another
    // block of the same document is still the tagged resource (db-replica.md).
    if (!isTagged(sg.id)) continue;
    const children = childrenByParent.get(sg.id) || [];
    if (!children.length) continue;
    const container = namedNode(nodeIri(sg.id));
    // A title naming `d3f:contained-by` becomes `d3f:contains` here, which *is*
    // container-stated, so it falls through to the default branch below and draws a box
    // instead of one arrow per member (NORMALIZED_INVERSES).
    const titlePredicate = sg.predicate ? normalizePredicate(sg.predicate).curie : null;
    if (titlePredicate && !CONTAINER_STATED_PREDICATES.has(titlePredicate)) {
      const predicate = namedNode(expandCurie(titlePredicate));
      for (const childId of children) {
        quads.push(quad(namedNode(nodeIri(childId)), predicate, container, graph));
      }
      continue;
    }
    const containsPredicate = namedNode(expandCurie(titlePredicate || 'd3f:contains'));
    for (const childId of children) {
      quads.push(quad(container, containsPredicate, namedNode(nodeIri(childId)), graph));
    }
  }

  /**
   * What an edge endpoint denotes: a tagged id is itself, an untagged box is its
   * members, and an untagged id that is no box is nothing at all.
   *
   * That last case is the containment rule applied to links: an id with no class is
   * not a resource ([ADR 0003](../../docs/adr/0003-diagram-to-trig.md)), and the
   * child loop above has always skipped it — only the edge loop used to write it
   * anyway, minting `G:fe` as the object of a triple about a box that has no type, no
   * label and no members.
   */
  const endpointIds = (id) => {
    if (isTagged(id)) return { ids: [id], isBox: false };
    if (subgraphById.has(id)) return { ids: membersByBox.get(id) || [], isBox: true };
    return { ids: [], isBox: false };
  };

  // A %% comment block above an edge line (parser/index.js) cannot become a quad —
  // a triple has no subject of its own to hang rdfs:comment off — so it travels as
  // a side channel keyed by the exact IRIs of the quad(s) it describes, for
  // serialize.js to splice in as a turtle `#` comment and for graphModel.js to
  // surface as an edge tooltip. One commented line distributing into several
  // quads (an untagged box endpoint) gets an entry per quad.
  const edgeComments = [];

  for (const edge of ast.edges) {
    // Already filtered by the parser, which warns; belt and braces for a hand-built
    // AST, and it keeps `d3f:dpv:hasDataSubject` unreachable from any path.
    if (!isWritablePredicate(edge.predicate)) continue;
    const predicateCurie = edge.predicate;
    const from = endpointIds(edge.from);
    const to = endpointIds(edge.to);
    const link = `${edge.from} ${predicateCurie} ${edge.to}`;
    // One line must not write one triple per pair: `N*M` derived arrows in place of
    // the ones the author drew is what ADR 0026 and ADR 0032 both refused.
    if (from.isBox && to.isBox) {
      warnings.push(
        `Ignored link "${link}": both ends name an untagged container, which would ` +
          'write one triple per pair — give one of them a type, so the link names it.',
      );
      continue;
    }
    const emptySide = !from.ids.length ? edge.from : !to.ids.length ? edge.to : null;
    if (emptySide) {
      const isBox = emptySide === edge.from ? from.isBox : to.isBox;
      warnings.push(
        isBox
          ? `Ignored link "${link}": the container "${emptySide}" holds no typed member ` +
              `to distribute "${predicateCurie}" over.`
          : `Ignored link "${link}": "${emptySide}" carries no class, so it is not a ` +
              `resource — give it a type, e.g. "${emptySide}[d3f:Host]".`,
      );
      continue;
    }
    // After the refusals above, which are all about the line as written: the
    // both-ends-a-box and empty-side cases are the same cases whichever way the
    // triple ends up pointing, and their warnings quote `link`.
    const { curie: writtenCurie, swap } = normalizePredicate(predicateCurie);
    const predicate = namedNode(expandCurie(writtenCurie));
    const distributing = from.isBox || to.isBox;
    for (const fromId of from.ids) {
      for (const toId of to.ids) {
        // A member of the box on one side named on the other — `pool -->|p| h-a` with
        // `h-a` in `pool` — would distribute into `h-a p h-a`. The author wrote a
        // relation between two things, not a loop. An identity test, so the swap below
        // does not change it.
        if (distributing && fromId === toId) continue;
        const subject = namedNode(nodeIri(swap ? toId : fromId));
        const object = namedNode(nodeIri(swap ? fromId : toId));
        quads.push(quad(subject, predicate, object, graph));
        if (edge.comment) {
          edgeComments.push({
            subject: subject.value,
            predicate: predicate.value,
            object: object.value,
            graph: graph.value,
            comment: edge.comment,
          });
        }
      }
    }
  }

  // Template provenance. One statement per member, and one per instance root:
  // which member a resource was is *not* recorded, because the identifier scheme
  // already says it (`ws-1-nic` is `nic` of `ws-1`), and recording it would cost
  // a triple per member per instance for an answer nothing reads.
  //
  // Both loops apply the rule the type, containment and edge loops apply: an id with
  // no class is not a resource. Expansion clones *every* member, padding subgraphs
  // included (parser/templates.js), and a `ds:partOf` about one of those was enough to
  // mint it — `buildGraphModel` makes a node for the subject of every quad, so an
  // untagged `subgraph fe` in a template was drawn as a typeless box inside each
  // instance (docs/external/gcp/gcp-multi-region.md: `r0-fe`, `r0-be`, `r0-data`).
  for (const instance of provenance?.instances || []) {
    if (!isTagged(instance.id)) continue;
    quads.push(
      quad(
        namedNode(nodeIri(instance.id)),
        namedNode(PROVENANCE.instantiates),
        namedNode(PREFIXES.T + instance.templateId),
        graph,
      ),
    );
  }
  for (const member of provenance?.members || []) {
    if (!isTagged(member.id)) continue;
    quads.push(
      quad(
        namedNode(nodeIri(member.id)),
        namedNode(PROVENANCE.partOf),
        namedNode(nodeIri(member.instanceId)),
        graph,
      ),
    );
  }

  return { quads, graphName: graph.value, warnings, edgeComments };
}
