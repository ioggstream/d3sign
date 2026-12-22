# 47. Node placement and link routing

Date: 2026-10-26

## Status

Accepted

R-D2, R-D3, R-D4, R-D9, R-D11 and R-D12 are superseded, and R-D6 and R-D8 amended,
by [ADR 0051](0051-links-follow-elk-routes-with-line-jumps.md).

Supersedes [ADR 0040](0040-route-links-around-containers.md). Amends
[ADR 0045](0045-reads-as-data-flow.md) (R-C9). Consolidates the
placement and routing requirements of ADRs
[0003](0003-diagram-to-trig.md),
[0012](0012-fold-container-nodes.md),
[0013](0013-graph-view-controls.md),
[0015](0015-graph-visualization-preferences.md),
[0016](0016-nodes-outside-their-container.md),
[0024](0024-two-way-links.md),
[0026](0026-collapse-artifact-mediated-paths.md),
[0031](0031-architecture-templates.md),
[0032](0032-rejected-cytoscape-container-node-by-relation.md),
[0034](0034-platform-topology-and-location.md),
[0036](0036-location-pins.md),
[0046](0046-split-view-by-graph.md) and
[improve flow discovery](00032-improve-flow-discovery.md).
Where this ADR and one of those disagree on placement or routing, this ADR holds.

## Context

The rules for where nodes go and how links are drawn were spread over thirteen
ADRs, and some disagreed: ADR 0040 exempted leaf nodes from routing while the
reader needs every crossing removed, ADR 0015 offered a straight style that draws
parallel links on top of each other, and several ADRs cited each other for rules
they do not contain.

The reading requirement behind all of it: **from the drawing alone, the reader
must be able to tell which nodes are linked, how many links join them, and which
box holds which node.** A link drawn across a node breaks the first, links on top
of each other break the second, and a node overlapping a box it is not in breaks
the third.

Diagramming tools meet this by splitting the job: a layout places the boxes, then
a connector router draws each link around every box and runs again whenever the
geometry changes (yEd, draw.io, Visio, Lucidchart, Graphviz `splines=ortho`,
libavoid). The accepted order of drawing criteria is: no link crosses a node
(hard), then fewest crossings, fewest bends, one reading direction, short links.

## Decision

Requirement IDs are stable; cite them as `ADR 0047 R-B2`.

### A. Principles

- **R-A1** The graph view is for viewing and filtering, not a diagram builder.
  Nodes MAY be dragged; dragged positions are not stored, and every relayout
  discards them. *(0002, 0008, 0012, 0015)*
- **R-A2** Placement and routing geometry MUST be pure functions of boxes and
  points, testable without a browser: `layouts.js`, `separateSiblings.js`,
  `tierLayers.js`, `linkRoutes.js`. *(0013, 0016)*
- **R-A3** A layout decides where elements go, never which elements exist. View
  transforms (folding, collapsing, two-way merge, location views) belong to
  `toCytoscape.js`. *(0026)*
- **R-A4** No layout or routing dependency beyond cytoscape core, `cytoscape-elk`
  and code in this repo. *(0013)*

### B. Boxes

- **R-B1** A container box MUST mean one of: containment (`d3f:contains`),
  template instance membership, or a place in the location box view. Nothing
  else, in particular not a non-transitive relation. *(0014, 0031, 0032, 0036)*
- **R-B2** Compound nodes form a tree. A node's parent is the subgraph that first
  mentions it; containment wins over membership and over a stated place.
  *(0003, 0031, 0032, 0036)*
- **R-B3** An untagged subgraph, a subgraph named after a relation, and a container
  emptied by a collapse MUST NOT be drawn as containers. *(0003, 0026, 0034)*
- **R-B4** A node MUST NOT be drawn inside, or across the border of, a container
  that does not contain it. *(0016)*
- **R-B5** A container's gutter is the same on all four sides and set per
  container; its label band is extra height above the children. *(0015, 0016)*
- **R-B6** After every layout and every rotation, a separation pass pushes
  overlapping siblings apart, deepest level first, along the axis of least
  overlap. It MUST NOT run on a manual drag. *(0016)*
- **R-B7** A node's box includes its label, its location line, and the ghost of a
  folded node. The drawn label comes from one function (`drawnLabel`) shared by
  the stylesheet, the container band and the ELK padding. Nothing is drawn
  outside the box, so no corner badges. *(0012, 0015, 0034)*

### C. Layout

- **R-C1** The layout is chosen from ELK layered (default), tree, stress, force
  and radial, plus cose, breadthfirst, concentric, circle and grid. *(0013)*

- **R-C2** One node-spacing slider sets every layout's spacing, so it means the
  same thing in all of them. *(0015)*

- **R-C3** A preference change restyles. It relayouts only for preferences that
  change how much room a node needs (`LAYOUT_AFFECTING`: spacing, node size, font
  size, node style, container padding, label detail, location view).
  *(0015, 0034, 0036)*

- **R-C4** ELK layered reads left to right. Tiers come from data-flow and
  control-flow links only, by longest path. A node no flow link reaches takes its
  nearest neighbour's tier. *(0013)*

- **R-C5** The reading MAY start from a chosen node. Layered pins it to the first
  layer and breadthfirst walks from it; every other layout MUST say it cannot.
  Nothing is drawn before the root. *(0013, improve flow discovery)*

- **R-C6** Under tiers, links that are not flows are withheld from the ELK input,
  so they cannot push a node out of its tier. They are still drawn and routed
  (R-D2). *(0013)*

- **R-C7** Rotation is a quarter-turn view transform around the drawing's centre,
  the same for every layout. It is pane state, re-applied after each layout.
  `r` / `Shift+R` rotate, without auto-repeat. *(0013)*

- **R-C8** In the split view each named graph is its own drawing, laid out on its
  own; layout, rotation, preferences, filters and folds apply to all of them.
  *(0046)*

- **R-C9** **A pipeline reads left to right.** Each kind of link is laid out
  along what moves through it:

  - A reading data-flow link follows the data: it is drawn and tiered from the
    end that is read to the reader. `readsAsDataFlow` does this and defaults to
    on.
  - A control-flow link follows control: from caller to callee, as written, even
    when it reads (`invokes`, `queries`).
  - `d3f:invokes` is control flow, so its callee is tiered after its caller.

  So `store ← reads ← pipe → invokes → task` is drawn
  `[store] → pipe → [task]`. *(0045, this ADR; regression test
  `app/test/pipeline-layout.test.js`)*

### D. Links

- **R-D1** **Edge styles.** `bezier` (default) and `round-taxi`. The style
  governs every link with a clear path. Changing it restyles and never relayouts.
  Excluded:

  - `straight` and `segments`, which draw links sharing a pair on top of each
    other;
  - `haystack`, which ignores arrowheads;
  - `unbundled-bezier` and `straight-triangle`, which want per-edge control points.

  *(0015, this ADR)*

- **R-D2** **No link crosses a node it does not touch.** A link's obstacles are
  every visible node except:

  - its two ends;
  - the containers holding them (a link leaving a box crosses it on purpose);
  - the nodes inside its ends (a link to a container reaches it over its
    children).

  Nodes dimmed by path focus or search stay obstacles, so a focus change never
  re-shapes links. *(this ADR; supersedes 0040's container-only rule)*

- **R-D3** **Route only what is blocked.** The path the edge style draws is
  checked first: the straight line for `bezier`, and cytoscape's two-turn path for
  `round-taxi`. A link counts as blocked within half the clearance. Once routed,
  it stays routed until clear by a full clearance, so a link near the threshold
  does not switch shape on every frame. *(this ADR)*

- **R-D4** **How a blocked link is routed.**

  - A\* over the orthogonal visibility grid, with a clearance of `nodeSpacing / 3`
    off every box (minimum 8 px) and a cost for every bend.
  - The route attaches to a side of each end, and every leg is horizontal or
    vertical.
  - Leaving a leaf downwards costs a bend, since it crosses the leaf's own label.
  - A link whose ends share a container stays inside the innermost one.
  - A rerouted link keeps the sides it last used unless another side saves more
    than a bend, so a drag does not flip it between routes of equal length.

  *(this ADR)*

- **R-D5** **Encoding.** A route is element data:

  - `sourceEndpoint` / `targetEndpoint`, offsets from each node's position;
  - `segmentWeights` / `segmentDistances`, measured against the line between the
    two attachments.

  It is drawn as `round-segments` with `edge-distances: endpoints`. Any other
  `edge-distances` measures from a different line and breaks the right angles.
  Element data survives `cy.style(...)`; a style bypass would not. *(this ADR)*

- **R-D6** **Several links on one pair.**

  - Child links folded onto one pair become one dashed link carrying the count.
    *(0012)*
  - The same predicate asserted both ways is one link with a head at each end.
    *(0024)*
  - Different predicates, the same relation in two graphs, and request/response
    pairs stay separate links. *(0024, 0026)*
  - Separate links on one pair MUST be told apart:
    - under `bezier`, cytoscape spreads them while unrouted;
    - under `round-taxi`, they are always routed;
    - routed links share one route and are moved into lanes beside it, every leg
      by the same amount, so they stay right-angled.

  *(this ADR)*

- **R-D7** Self-loops are not drawn when a fold swallows both ends. Self-loops,
  and links between a node and its own container, are never routed. *(0012)*

- **R-D8** **When routes are recomputed.** All links are rerouted:

  - at the end of a layout, after rotation, bands and separation;
  - after `rotate()`;
  - when icons change the container bands;
  - after a preference change that does not relayout;
  - on drop.

  During a drag, only the links of the moving nodes and of their containers are
  rerouted, once per pointer move and before the next frame. *(this ADR)*

- **R-D9** A link with no right-angled path (too crowded, or an end dropped on
  another node) is drawn as its edge style draws it, unflagged. Dashed lines
  already mean a fold and dotted lines a collapsed path. *(0012, 0026)*

- **R-D10** Link labels are not obstacles; cytoscape places them on the route.
  *(this ADR)*

- **R-D11** **Adopt the layout's route before searching** (amended 2026-12-22).
  A blocked link (R-D3) first tries the route ELK layered drew for it; A\* runs
  only when that route does not fit. The route is read from the ELK edge
  sections `cytoscape-elk` leaves in each edge's `scratch('elk')`, offset by the
  edge's ELK `container`. It is adopted when:

  - every leg is horizontal or vertical;
  - each end leaves a side of its node's occupied box, and moves onto the body
    on that side (R-D4). A left or right end level with a leaf's label steps
    to the body's height 8 px outside the box. A bottom end below a label is
    refused;
  - no leg crosses an obstacle (R-D2), and no leg between the first and the
    last crosses either end's own box.

  None are captured for layouts other than ELK layered, for a rotated drawing,
  or for links withheld from the layout under tiers (R-C6). A drag, a separation
  pass or a rotation that breaks a route makes that link fall back to A\*.
  Measured on a 184-node drawing: A\* took 5.4 s per layout, 190 searches.
  *(this ADR)*

- **R-D12** **A\* cost** (amended 2026-12-22). The closed grid points and leg
  midpoints are computed once per search as masks over the grid, using the same
  `strictlyInside` / `inside` tests as before, and the search state lives in
  typed arrays reused between searches. Routes are identical to the per-point
  version (`closedMask` tests, and a 60/181/300-node benchmark); the search is
  5–10× faster. *(this ADR)*

## Rejected alternatives

- **Exempting leaf nodes from routing**, for readability. A link that bends only
  when blocked (R-D3) gives the same readability without the crossings. *(0040)*
- **A straight edge style.** Parallel links lie on top of each other. *(this ADR)*
- **Relying on layouts alone to keep nodes out of foreign boxes.** Grid, circle,
  concentric and breadthfirst ignore parents, and cose's repulsion is
  overpowered. *(0016)*
- **`elk.layered.layering.layerChoiceConstraint`.** Inert, since `cytoscape-elk`
  never runs the interactive visitor. *(0013)*
- **Breadthfirst `maximal` / `acyclic`.** They abandon or loop on cycles. *(0013)*
- **A box for a relation's targets, or bundling a fan-out into one curve.** A box
  claims containment, and a curve to N places is N curves. *(0032)*

## Consequences

- During a drag, a link not attached to the moving node can be crossed until the
  drop. Rerouting every link on every pointer move would cost every pane of the
  split view.
- Under `bezier`, a routed link becomes a right-angled polyline while its
  neighbours are straight lines or curves. Switching to `round-taxi` makes every
  link right-angled.
- Under tiers, ELK leaves no room for withheld links (R-C6); in a tight drawing
  they take longer detours.

## Open issues

- `layouts.js` passes `priority: sequencePriority` to protect sequence links from
  ELK's cycle breaker, but `cytoscape-elk` 2.3.0 only declares the option and never
  reads it, so the protection is inert. The fix is the adapter sketched in ADR
  0040 (`elkLayout.js` on branch `link-routing-experiments-31`).
- ADR 0033 (link terminators by effect), cited by 0015 and 0045 for arrowhead
  meaning, is missing from `docs/adr/`.
- ADR 0038 is cited elsewhere for the tier rules, but it contains none; they are in
  ADR 0013.

## Code

- `app/src/viz/layouts.js` — algorithms, spacing, rotation geometry (R-C1, R-C2,
  R-C7).
- `app/src/viz/tierLayers.js` — tiers and roots (R-C4, R-C5).
- `app/src/viz/separateSiblings.js` — separation pass (R-B4, R-B6).
- `app/src/viz/linkRoutes.js` — routing (R-D2 to R-D6).
- `app/src/viz/graphPane.js` — when each pass runs (R-B6, R-C3, R-C6, R-D8).
- `app/src/viz/graphStyle.js`, `app/src/viz/graphPrefs.js` — encoding and styles
  (R-D1, R-D5).
- Tests: `app/test/link-routes.test.js`, `app/test/graph-style.test.js`,
  `app/test/graph-prefs.test.js`.
