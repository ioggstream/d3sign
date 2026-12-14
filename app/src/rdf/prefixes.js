import inverseMap from './inverse-map.json';

/**
 * Vocabulary facts shared by the parser, the emitter, the editor, the query layer
 * and the view: prefixes, CURIE helpers, which predicates a diagram may write, and
 * inverse predicate names. No N3 and no AST — split out of rdf/emit.js so the
 * parser can depend on it without depending on the emitter.
 */

/**
 * The *document* prefix set: what the parser expands and what the TriG pane
 * declares.
 *
 * `toTurtle` narrows this to the prefixes a given batch of quads actually uses
 * before handing it to n3's Writer (app/src/rdf/serialize.js), so an entry here
 * costs nothing until a document writes it. That is what made it possible to
 * admit the DPV namespaces — and `ob:`/`al:`, so a CONSTRUCT result added as a
 * drawn graph serialises readably instead of in full IRIs, which ADR 0025's
 * consequences recorded as an accepted wart.
 *
 * Query-layer prefixes (K:, Q:, and each knowledge base's own) still live in
 * QUERY_GRAPH_PREFIXES instead (app/src/query/queryPrefixes.js,
 * docs/adr/0020-sparql-query-engine.md): no document triple can name them.
 */
export const PREFIXES = {
  d3f: 'http://d3fend.mitre.org/ontologies/d3fend.owl#',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  G: 'urn:d3fend-graph:',
  E: 'urn:d3fend-graph:enrichment:',
  // Minted D3FEND neighbourhoods (rdf/neighbourGraph.js). `G:` is a proper prefix
  // of this one, which looks fragile and is not: `curieForGraphName` sorts by
  // longest base first, and n3's Writer builds one backtracking alternation of
  // every namespace, so `urn:d3fend-graph:nbr:db` fails as `G:` + `nbr:db` (a ":"
  // is not a legal local name) and retries as `N:` + `db`. What it will *not* do
  // is abbreviate a local name outside [_a-zA-Z0-9][-_a-zA-Z0-9]* — which is why
  // neighbourGraph.js joins with "-" and rewrites the "." of an ATT&CK id.
  N: 'urn:d3fend-graph:nbr:',
  // Writable by a diagram — see TYPING_PREFIXES.
  dpv: 'https://w3id.org/dpv#',
  pd: 'https://w3id.org/dpv/pd#',
  'eu-gdpr': 'https://w3id.org/dpv/legal/eu/gdpr#',
  // Not writable by a diagram, but reachable in the document: query 13's CONSTRUCT
  // writes al:satisfies against an ob: obligation, and the result can be added as a
  // drawn named graph (docs/adr/0021-sparql-query-pane.md).
  ob: 'urn:d3fend-graph:obl:',
  al: 'urn:d3fend-graph:align:',
  // Architecture templates and the provenance of what they generate
  // (docs/adr/0031-architecture-templates.md). `T:` names a template, which is a
  // block of the document rather than a resource in it, so it sits under the
  // document base like the other minted namespaces. `ds:` does not: its terms are
  // predicates this editor invents, a vocabulary and not a namespace of graphs.
  T: 'urn:d3fend-graph:template:',
  ds: 'urn:d3sign:',
};

/**
 * The prefix a node label uses to reference an architecture template —
 * `ws-1[Web Server 1 T:HostTemplate]`.
 *
 * Deliberately *not* in TYPING_PREFIXES: a template is not a class, and the
 * instance is typed by the template root instead. It is also deliberately not
 * `G:`, whose base is the one `nodeIri` mints, so `G:HostTemplate` would name a
 * named graph, a node and a template at once.
 */
export const TEMPLATE_PREFIX = 'T';

/** `ds:` terms. `partOf` is per member; `instantiates` is per instance root. */
export const PROVENANCE = {
  instantiates: PREFIXES.ds + 'instantiates',
  partOf: PREFIXES.ds + 'partOf',
};

/**
 * The prefixes a *mermaid diagram* may write, as opposed to merely hover over.
 *
 * The line is between vocabularies that describe things in a system — the
 * architecture (`d3f:`), what the data is (`dpv:`, `pd:`), and the GDPR legal
 * roles (`eu-gdpr:`) — and vocabularies that record a judgement *about* a
 * system: `risk:`, `ob:`, `al:`, and DPV's eu-nis2/eu-aiact compliance modules.
 * A risk rating or a statutory duty is something the alignment asserts, not
 * something an author draws a box for.
 *
 * It is also what keeps the parser out of free-text labels. Every prefix here
 * becomes a class token *anywhere* in a node label, so `A[Cache risk:high]`
 * would silently lose its label the moment `risk` joined the set.
 *
 * A literal rather than a projection of the vocabulary registry, so the parser
 * behaves identically whether or not legal-completions.json has been built: a
 * diagram typing `dpv:PersonalData` must not fall back to emitting an
 * `rdfs:label` because a projection is missing.
 */
export const TYPING_PREFIXES = ['d3f', 'dpv', 'pd', 'eu-gdpr'];

export function expandCurie(curie) {
  const [prefix, local] = curie.split(':');
  const base = PREFIXES[prefix];
  return base ? base + local : curie;
}

/**
 * Reverses a prefix map to render any IRI as a CURIE (e.g. "G:current",
 * "d3f:Artifact"), longest matching base first so "E:x" beats "G:enrichment:x".
 * Returns the IRI unchanged when nothing matches.
 */
export function curieWith(iri, prefixes) {
  const [prefix, base] = Object.entries(prefixes)
    .filter(([, b]) => iri.startsWith(b))
    .sort((a, b) => b[1].length - a[1].length)[0] || [];
  return base ? `${prefix}:${iri.slice(base.length)}` : iri;
}

/** Reverses PREFIXES to render a named-graph IRI as an identifier-style CURIE. */
export function curieForGraphName(iri) {
  return curieWith(iri, PREFIXES);
}

export function nodeIri(nodeId) {
  return `urn:d3fend-graph:${nodeId}`;
}

/**
 * True when an edge label names a predicate a diagram may write — it carries one of
 * TYPING_PREFIXES.
 *
 * Everything else is dropped by the parser with a warning, including a bare
 * `|accesses|`. Implying `d3f:` on an unprefixed label looked like a convenience and
 * was a trap: it cannot distinguish a shorthand for a real property from prose, so
 * mta.md's `|a|` and `|subClassOf|` became `d3f:a` and `d3f:subClassOf`, predicates
 * that do not exist in any vocabulary. An unwritable *prefix* (`|risk:foo|`) is
 * dropped for the same reason rather than rewritten.
 */
export function isWritablePredicate(label) {
  const at = label.indexOf(':');
  return at > 0 && TYPING_PREFIXES.includes(label.slice(0, at));
}

/**
 * inverse-map.json names each pair once, in whichever direction reads better —
 * `d3f:uses` → `d3f:used-by`. Inversion is symmetric, so the reverse of every
 * entry is derived here rather than written out by hand: a diagram that writes the
 * passive leg (`|d3f:used-by|`, as 001-layers.md and db-replica.md do) is just as
 * swappable as one that writes the active one, and having only the active
 * direction in the file silently cost it both the swap item and the `s` key. An
 * explicit entry wins over a derived one, and a self-inverse predicate
 * (`d3f:communicates-with`) maps to itself either way.
 *
 * The file's first block is D3FEND's own `owl:inverseOf` declarations plus its one
 * `owl:SymmetricProperty`; the second is the invented names, kept because those
 * predicates are drawable but have no inverse in the ontology (`d3f:read-by` is
 * not a property — see viz/edgePanel.js, which is why the panel never looks an
 * inverse up in the term metadata). Note that neither leg of the containment pair is
 * ever drawn as a swappable link: `d3f:contains` reaches the graph as containment
 * rather than as an edge, and `d3f:contained-by` is rewritten into it on the way in
 * (NORMALIZED_INVERSES in rdf/emit.js). The pair stays in the file because it is
 * still an inverse pair; it just has no edge to offer a swap on.
 */
const symmetricInverses = new Map();
for (const [predicate, inverse] of Object.entries(inverseMap)) {
  if (!symmetricInverses.has(inverse)) symmetricInverses.set(inverse, predicate);
}
for (const [predicate, inverse] of Object.entries(inverseMap)) {
  symmetricInverses.set(predicate, inverse);
}

/** Looks up the well-known inverse predicate name for a d3f: predicate, if any. */
export function inversePredicateOf(predicate) {
  return symmetricInverses.get(predicate) || null;
}
