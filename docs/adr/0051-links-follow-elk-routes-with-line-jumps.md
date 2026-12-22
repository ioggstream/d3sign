# 51. Links follow ELK's routes, with line jumps

Date: 2026-12-22

## Status

Accepted

Supersedes [ADR 0047](0047-node-placement-and-link-routing.md) R-D2, R-D3, R-D4,
R-D9, R-D11 and R-D12. Amends ADR 0047 R-D6 and R-D8.

## Context

ADR 0047 routed every blocked link with A\* over an orthogonal visibility grid,
in-repo (`app/src/viz/linkRoutes.js`, 763 lines). It was the most complex part of
the graph view and its slowest pass: 5.4 s per layout on a 184-node drawing before
the R-D12 optimisation.

The Mermaid preview with ELK
([ADR 0050](0050-mermaid-preview-pan-zoom-elk-default.md)) draws ELK layered's own
edge sections as returned, with no re-routing (`@mermaid-js/layout-elk`
`render.ts`). Mermaid 11.16 marks a crossing with a line jump: of a horizontal and a
vertical segment, the horizontal one draws a half circle over the other
(`mermaid/src/rendering-util/rendering-elements/lineJump.ts`).

## Decision

The Cytoscape graph view draws links the same way. There is no router.

- **D1** Under ELK layered, a link takes the route ELK drew for it
  (`fitLayoutRoute`). The route is read from `edge.scratch('elk')` as in ADR 0047
  R-D11. Its ends are moved from the occupied box onto the node body, along the end
  leg. It is dropped when a leg is not right-angled, an end does not leave a side of
  its node, a middle leg crosses either end's own box, or a leaf end has moved
  since the layout.
- **D2** A rotation turns the captured routes with the nodes.
- **D3** A drag drops the routes of the links of the dragged nodes and of their
  containers. Those links are drawn in their edge style until the next layout.
- **D4** A link with no ELK route is drawn in its edge style: links held back from
  the layout under tiers (ADR 0047 R-C6), links under every other layout, and
  dragged links.
- **D5** Under `round-taxi`, a link without an ELK route is a polyline along
  cytoscape's taxi path (`naturalPath`). Links sharing a pair are moved into lanes
  (amends R-D6).
- **D6** Line jumps, after Mermaid's `lineJump.ts` (`findCrossings`, `addHops`):
  - Every polyline (D1, D5) is tested against every other one. A crossing at an
    end of either segment is no crossing. Bezier links neither jump nor are jumped.
  - Of a horizontal and a vertical segment, the horizontal one jumps. Of two
    segments with the same orientation, the later link jumps.
  - The jump is a half circle of radius 6 px. It bumps up on a horizontal segment
    and right on a vertical one.
  - The radius is clamped to stay clear of the rounded corners (15 px) at either
    end of the segment and of the next jump. A jump clamped under 2 px is not
    drawn.
  - The half circle is 7 points, one every 30°. `round-segments` rounds them into
    an arc, so the encoding stays ADR 0047 R-D5.
- **D7** Links are redrawn at the same moments as in R-D8. A drag no longer
  re-routes. It only drops routes (D3), and jumps are recomputed on drop (amends
  R-D8).

## Consequences

- A link can cross a node: under layouts other than ELK layered, after a drag, and
  for the links held back under tiers. Under tiers, a diagram whose links are all
  non-flow (`003-network.md`) has no ELK route at all.
- ELK layered draws nothing for a self-loop or for a link between a node and its
  own container (ADR 0047 R-D7), unchanged.
- The cost per redraw is one crossing test per pair of segments; no search.
- `scripts/snapshot.mjs --hops` writes a 4× zoom onto the first jump, with edge
  labels hidden.

## Code

- `app/src/viz/linkRoutes.js` — `fitLayoutRoute`, `naturalPath`,
  `findCrossings`, `addHops`, `projectRoute`, lanes.
- `app/src/viz/graphPane.js` — `captureLayoutRoutes`, `rotateBy`, `drawLinks`.
- Tests: `app/test/link-routes.test.js`.
