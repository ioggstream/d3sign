# 46. Split the graph view by named graph

Date: 2026-10-26

## Status

Accepted

Amends [ADR 0013](0013-graph-view-controls.md) and
[ADR 0014](0014-graph-view-from-rdf-only.md).

Placement and routing requirements are consolidated in
[ADR 0047](0047-node-placement-and-link-routing.md).

## Context

The graph view draws the union of the visible named graphs. A document with
several graphs — a diagram, its enrichment, a CONSTRUCT result, a minted
neighbourhood — shows them as one drawing, and a reader cannot tell which
graph states which link.

## Decision

- [x] The view MAY be split into one drawing per visible named graph, side by
  side in a grid.
- [x] A resource MUST be drawn in every graph that mentions it, with the classes
  and literal attributes that any visible graph states about it.
- [x] A drawing MUST show only the links its own graph states. Containment and
  membership are links.
- [x] The split is toggled by the bare key `d` and by a header button that names
  the key. It is view state for the session and is not saved.
- [x] Layout, rotation, preferences, filters and folds MUST apply to every
  drawing alike.
- [x] One element is selected across all drawings, so a selection key acts on one
  thing. Revealing a node from elsewhere selects it in every drawing that has it.
- [x] The Nodes and Links counts MUST count the union, as the merged view would.

## Consequences

Pros:

- Each graph's own contribution is readable at a glance.
- The info panel still shows a resource's whole description, because it reads the
  union.
- Every node-level feature keeps working in each drawing.

Cons:

- One cytoscape instance per graph costs memory and layout time on documents
  with many graphs.
- Each drawing is laid out on its own, so a resource sits in a different place
  in each.
- The flow root and the right-click menu act on one drawing, while `b` acts on
  every drawing that has the node.

## DONTREADME

- Per-graph models: `buildSplitModels` in `app/src/rdf/splitModels.js`, which
  copies `rdf:type` and literal quads of other graphs into a temporary
  `GraphStore` and calls `buildGraphModel` unchanged.
- Grid: `createGraphPaneGrid` in `app/src/viz/graphPaneGrid.js`, one
  `createGraphPane` per cell; `gridShape` in `app/src/viz/layouts.js`.
  `graphPane.js` gained `destroy`, `hasNode`, `clearSelection` and the
  `layoutId` / `rotationSteps` options.
- Toggle: `toggleSplitByGraph` and the `d` entry of `GRAPH_SHORTCUTS` in
  `app/src/viz/mountGraphView.js`; button `#split-by-graph`.
- Styles: `.graph-cell*` and `#cy-host.is-split` in `app/src/styles/app.css`.
- Tests: `app/test/split-models.test.js`.
