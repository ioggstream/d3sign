# 50. Mermaid preview: pan/zoom and ELK by default

Date: 2026-12-22

## Status

Accepted

## Context

The Mermaid preview pane put mermaid's SVG in a scrolling container. Large
diagrams could only be inspected with scrollbars, and there was no zoom.

Mermaid draws with dagre unless the diagram's frontmatter sets
`config: layout: elk`. Most examples in `app/src/data/examples/` add that line by
hand.

## Decision

- `app/src/mermaidPreview/previewPane.js` initialises mermaid with
  `layout: 'elk'`. Frontmatter config is merged over the site config, so a
  diagram that sets `config: layout: dagre` still uses dagre.
- `app/src/mermaidPreview/panZoom.js` makes the preview host a pan/zoom surface:
  - the wheel zooms around the cursor; scale is clamped to \[0.1, 8\];
  - a left-button drag pans;
  - double-click and the `Fit` button fit the drawing to the pane, never above
    scale 1;
  - `+` and `−` buttons zoom around the pane centre.
- The view is one CSS transform on a `.mermaid-viewport` div. No dependency is
  added: `d3-zoom` is present only as a transitive dependency of mermaid.
- `renderMermaidPreview(host, text, { key, onError })` takes the diagram's
  selection hash as `key`. A re-render with the same key keeps the pan and zoom,
  so typing does not reset the view. A new key, the first render and the first
  render after an error fit the drawing.
- A fit requested while the tab is hidden (host size 0) runs when a
  `ResizeObserver` reports a size.

## Consequences

- Diagrams without a `layout` key render differently in the preview than in
  other mermaid renderers (GitHub, mermaid.live), which default to dagre. Add
  `config: layout: elk` to the frontmatter to get the same drawing everywhere.
- Error messages keep scrolling: the host scrolls while it holds
  `.mermaid-error`.
- `zoomAround` and `fitView` are pure and tested in `app/test/pan-zoom.test.js`.
