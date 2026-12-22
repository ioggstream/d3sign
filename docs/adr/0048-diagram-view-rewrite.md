# 48. Diagram view rewrite

Date: 2026-11-27

## Status

Proposed

Supersedes the placement and routing rules (sections C and D) of
[ADR 0047](0047-node-placement-and-link-routing.md), and
[ADR 0040](0040-route-links-around-containers.md). Keeps ADR 0047's reading
requirement and its principles R-A1–R-A3.

## Context

The graph view does not meet ADR 0047's reading requirement: links run
diagonally, cross nodes and each other, and the drawing wastes space. The
geometry is produced in four stages that undo each other:

1. `cytoscape-elk` sends ELK the nodes and declares every edge on the root
   graph, so ELK does not reserve room for a link inside a container. ELK's
   computed routes are discarded.
1. Rotation, label bands, sibling separation and label anchoring move nodes
   after ELK has placed them (`viz/graphPane.js` `layoutstop`, `viz/layouts.js`).
1. `viz/linkRoutes.js` routes one link at a time with A\*, only when the
   straight path is blocked, with no notion of crossings, and falls back to a
   straight line.
1. The default bezier style draws every unblocked link as a diagonal.

The view code (`app/src/viz/`, 8.6k lines) mixes Cytoscape setup, layout,
routing and DOM widgets, mostly in `graphPane.js`. The data side
(`parser/`, `rdf/`, `toCytoscapeElements`) is pure and tested.

## Decision

Rewrite the view layer. Keep the parser, the RDF layer and the pure view
transform.

- **D1 One geometry owner.** `elkjs` computes all geometry, called directly
  rather than through `cytoscape-elk`. Containers are ELK hierarchy
  (`hierarchyHandling: INCLUDE_CHILDREN`), each edge is declared in the lowest
  container holding both ends, `edgeRouting: ORTHOGONAL`, and the renderer
  draws ELK's node positions and edge sections unchanged. No pass moves a node
  or a bend point after ELK returns.

- **D2 Sized boxes.** A node is a box sized from its label lines and icon
  before layout. ELK places labels inside or below that box, so labels need no
  post-layout correction. *Label detail → Name only*
  ([ADR 0015](0015-graph-visualization-preferences.md)) drops the class line
  from leaves and container titles before sizing; the icon conveys the class
  and a hover tooltip carries the id and class.

- **D3 Two styles.**

  - *Architecture*: nested containers drawn as titled boxes; every visible
    link is laid out and routed.
  - *Data-flow*: flow links (`kind` `data-flow`, `control-flow`) decide the
    layers, other links are routed with low priority, and containers may be
    flattened so ranks read left to right.

  Both use ELK `layered`. Direction (right, down, left, up) is an ELK option;
  rotation as a post-pass is removed.

- **D4 SVG renderer.** The view draws ELK's output as SVG. Pan and zoom use the
  `viewBox`; selection, menus and panels use DOM events. Cytoscape and its
  stylesheet (`viz/graphStyle.js`) are removed at switch-over.

- **D5 Pipeline.** `buildGraphModel` → `view/transform.js` (filters, fold,
  collapse, location pins, two-way merge, swap; wraps `toCytoscapeElements`
  until switch-over) → ViewSpec → `view/layout/` (pure: ViewSpec → ELK graph
  → Geometry) → `view/render/` (DOM).

- **D6 Quality gate.** `layoutMetrics` runs in vitest on every example in
  both styles. The tests fail on `linkThroughNode > 0`, `nodeOverlap > 0` or
  `diagonalLegs > 0`, and record crossings and area for comparison.

### Dropped

- The ten layout algorithms; replaced by the two styles of D3.
- Rotate as a post-pass; replaced by the direction option.
- Bezier and straight link styles; all links are orthogonal.
- Tiers, sibling separation, label bands, the A\* router.
- Dragging nodes (ADR 0047 R-A1 already discarded dragged positions).

## Consequences

- The new view is built beside the old one and replaces it when every example
  passes D6. Until then both exist.
- `toCytoscapeElements` is renamed when Cytoscape is removed; its tests move
  with it.
- `graphModel` fields that exist only for Cytoscape (`parentOf` first-parent
  rule, `offensive`) move to the view layer at switch-over.
- Layout quality becomes a tested property instead of a screenshot review.
