/**
 * Viewport arithmetic for keeping the reader's place across a re-layout.
 *
 * A fold re-runs the layout, which moves every node, so the pan and zoom that
 * framed the old drawing mean nothing in the new one. What can be carried across
 * is a single node: put it back under the same pixel at the same zoom and the
 * drawing has changed around a fixed point the reader was already looking at.
 */

/**
 * The `{ zoom, pan }` that draws model point `position` at rendered point
 * `rendered`, inverting cytoscape's `rendered = position * zoom + pan`.
 */
export function anchoredViewport(rendered, zoom, position) {
  return {
    zoom,
    pan: {
      x: rendered.x - zoom * position.x,
      y: rendered.y - zoom * position.y,
    },
  };
}

/**
 * The id of the node in `nodes` (`{ id, x, y }` model positions) closest to the
 * centre of `extent` (cytoscape's `cy.extent()`), or null when there are none.
 *
 * The node to anchor on when nothing was picked: the one the reader is most
 * likely looking at is the one in the middle of the pane. Ties go to the first.
 */
export function nodeNearestCentre(nodes, extent) {
  const cx = (extent.x1 + extent.x2) / 2;
  const cy = (extent.y1 + extent.y2) / 2;
  let best = null;
  let bestDistance = Infinity;
  for (const node of nodes) {
    const distance = (node.x - cx) ** 2 + (node.y - cy) ** 2;
    if (distance < bestDistance) {
      best = node.id;
      bestDistance = distance;
    }
  }
  return best;
}
