# 47. Links avoid all nodes

Date: 2026-10-26

## Status

Accepted

Supersedes [ADR 0040](0040-route-links-around-containers.md). Amends
[ADR 0015](0015-graph-visualization-preferences.md).

## Context

A link drawn across a node makes the reader guess whether that node is one of the
link's ends. The guess cannot be made reliably, so the drawing does not say which
nodes are linked.

Three things put links over nodes:

1. Cytoscape draws each link from its two endpoints with the `curve-style` the
   reader chose. It knows nothing about what lies between them.
1. ELK computes routes that avoid nodes, but `cytoscape-elk` reads back node
   positions only. Even if it read the routes, they would be stale: rotation,
   container bands, sibling separation
   ([ADR 0016](0016-nodes-outside-their-container.md)) and dragging all move nodes
   after the layout.
1. ADR 0040 bent links around containers only, and its code was never merged. It
   left leaf nodes out on purpose, arguing that a drawing where every link bends
   around every node is harder to read.

Diagramming tools split the job in two: a layout places the boxes, then a
connector router draws each link around every box, with padding, and runs again
whenever the geometry changes (yEd, draw.io, Visio, Lucidchart, Graphviz
`splines=ortho`, libavoid). The accepted rules for system diagrams put "no link
crosses a node" first, ahead of fewest crossings, fewest bends and short links.

## Decision

Route every link around every node it does not touch, from the boxes as drawn.

**`app/src/viz/linkRoutes.js`**, pure geometry:

- A link's obstacles are every visible node except its two ends, the containers
  holding them, and the nodes inside them. A link leaving a box crosses that box
  on purpose, and a link to a container reaches it over its children. Node boxes
  include labels and the folded-node ghost.
- The link's drawn path is checked first: the straight line for `straight` and
  `bezier`, and cytoscape's own two-turn path for `round-taxi`. When nothing is in
  the way the link gets no route and keeps the reader's edge style. This answers
  ADR 0040's readability argument: a link bends only when a node actually blocks
  it.
- A blocked link is routed by A\* over the orthogonal visibility grid: lines along
  each obstacle's sides, a clearance of `nodeSpacing / 3` off the box, plus the
  lines through the two endpoints. Each bend costs extra. A route leaves and
  enters each end through a port on one of its four sides, so the arrowhead sits
  square on the node. A link whose ends share a container stays inside the
  innermost one.
- The route is handed to cytoscape as `segment-weights` and `segment-distances`
  relative to the two node positions, drawn as `round-segments` (`segments` under
  the `straight` preference) with `edge-distances: node-position`.
- Links sharing a pair of nodes are given separate lanes, since a routed link no
  longer gets cytoscape's bezier spread.

**`app/src/viz/graphPane.js`** reroutes every link at the end of a layout (after
rotation, bands and separation), after `rotate()`, after the icons change the
container bands, after a preference change that does not relayout, and on drop.
During a drag it reroutes only the links attached to what is moving.

Nodes dimmed by path focus or search stay obstacles, so a focus change does not
re-shape the links.

## Consequences

- When no right-angled path exists (an end dragged onto another node, or a drawing
  too crowded), the link is drawn as the preference draws it. It is not flagged:
  dashed and dotted lines already mean a fold and a collapsed path.
- During a drag, a link not attached to the moving node can be crossed until the
  drop. Rerouting all links on every pointer move would cost every pane of a split
  view ([ADR 0046](0046-split-view-by-graph.md)).
- Under tiered layouts the non-flow links are still kept out of the ELK input
  ([ADR 0038](0038-support-sequential-views.md)), so ELK leaves no room for them.
  The router still routes them; in a tight drawing they take longer detours.
- Labels are not obstacles, and a routed link's label sits where cytoscape puts it
  on the segments.
- No new dependency: the router is in-repo and unit-tested
  (`app/test/link-routes.test.js`).
