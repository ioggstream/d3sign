# 52. Product logos on node labels

Date: 2026-12-22

## Status

Accepted

## Context

A node's D3FEND icon says what kind of thing it is, for example
`d3f:DatabaseServer`. It does not say which product it is. Authors write the
product in the label or the mermaid id: `mysql01[(MySQL primary d3f:DatabaseServer)]`.
A reader scanning the diagram for "where does Oracle run" has to read every
label.

## Decision

- A View preference, *Product logos* (`productLogos`, default off), draws the
  logos of the products a node's label or mermaid id names. Both renderers
  draw them:
  - the SVG diagram view ([ADR 0048](0048-diagram-view-rewrite.md)) after the
    first line of the name;
  - the Cytoscape layouts as extra background layers: a row centred above a
    leaf, drawn outside it (`background-image-containment: over`), and
    right-aligned in a container's label band. A cytoscape label is plain text,
    so a logo cannot sit inside it. The row is reserved with
    `bounds-expansion`, which `nodeDimensionsIncludeLabels` passes to the
    layout, and `labelAnchorTransform` lowers the node by the row's height.
    The rule repeats the D3FEND icon as layer 0, since background properties
    are per-layer lists and a rule setting only the logos would drop it.
- `toCytoscape` sets `data.products` (matched ids) on a node only when it
  names a product, so `node[products]` selects the nodes that draw logos.
- Each SVG gets `width`/`height` from its viewBox before it becomes a `data:`
  URI. Devicon's files have a viewBox only, and cytoscape draws an image from
  its intrinsic size, so it cropped them.
- The catalog is [app/src/data/products.json](../../app/src/data/products.json):
  per product an `id`, a `label` (the logo's tooltip), regex `patterns` and a
  `devicon` path. Catalog order is drawing order.
- A pattern is matched case-insensitively, and only where no letter touches it:
  `java` matches `java-app`, `Java17` and `db_java`, not `javascript`. Digits
  and `_` are not letters, so mermaid ids such as `mysql01` match.
- At most three logos per node. Product names are not matched against the
  class.
- Logos are SVG files in `app/src/data/products/icons/<id>.svg`, bundled with
  an eager `?raw` glob and drawn as `data:` URIs in their own colours. Nothing
  is fetched at run time, so the logos also show in the VS Code webview
  ([ADR 0043](0043-vscode-extension.md)).
- The files come from [Devicon](https://github.com/devicons/devicon) (MIT) at
  a pinned tag, vendored by `app/scripts/fetch-product-icons.mjs`. A product
  Devicon lacks (OpenShift, Squid) has `devicon: null` and a hand-supplied SVG.
- A product whose SVG is missing or whose pattern does not compile is left out
  of the catalog; the view still draws.
- `nodeBox` and `containerTitle` reserve the logos' width before layout, so ELK
  sizes the box with them (ADR 0048 D2). Nothing reaches the RDF
  ([ADR 0014](0014-graph-view-from-rdf-only.md)).

## Consequences

- Adding a product is one JSON entry and one run of the fetch script, or one
  hand-supplied SVG.
- With the option on, in the diagram view a matched node's box is wider by
  17 px per logo when its name line is its widest line; in Cytoscape a leaf
  takes a logo row (45% of the node size) more height, so the layout moves.
- Logos are trademarks of their owners; `app/src/data/products/icons/README.md`
  records the source and license.
- The mermaid preview draws no logos.
- A container's logos are right-aligned in its label band and can overlap a
  long label on a narrow container.
