/**
 * Draws a Geometry as SVG (docs/adr/0048-diagram-view-rewrite.md D4).
 *
 * The renderer draws ELK's output as it is: every box and bend point comes from
 * the Geometry, and nothing here computes a position other than text and icon
 * offsets that view/layout/measure.js already decided.
 *
 * Interaction is plain DOM: click selects, double-click opens, right-click asks
 * for a menu, wheel zooms around the pointer, dragging the background pans. The
 * caller gets `{ type: 'node' | 'edge' | 'background', id }` events and owns
 * every panel and menu.
 */

import './diagram.css';
import { nodeColor } from '../../viz/graphStyle.js';
import { composeIconUri } from '../../viz/icons.js';
import { NODE_FONT_SIZE, LABEL_FONT_SIZE, LINE_HEIGHT } from '../layout/measure.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CORNER = 6;
const FIT_MARGIN = 24;
const MIN_SCALE = 0.1;
const MAX_SCALE = 4;
/** Screen pixels a pointer may move between down and up and still count as a click. */
export const PAN_CLICK_TOLERANCE_PX = 4;

/** Whether a pointer that moved (dx, dy) screen pixels panned rather than clicked. */
export function isPanGesture(dx, dy) {
  return Math.hypot(dx, dy) > PAN_CLICK_TOLERANCE_PX;
}

function el(name, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}

/**
 * Hover text for a node whose class line is not drawn (Label detail "Name
 * only", ADR 0015): its id and class. Null when the drawing already says both.
 */
function hiddenDetail(node, lines) {
  if (!node.rdfType || lines.some((l) => l.role === 'type')) return null;
  return [node.displayId || node.id, node.rdfType].join('\n');
}

/**
 * Product logos measure.js placed after the first text line
 * (docs/adr/0052-product-logos-on-node-labels.md), in their own colours. Each
 * carries the product's name as its tooltip.
 */
function drawLogos(group, logos, ox, oy) {
  for (const logo of logos ?? []) {
    const image = el(
      'image',
      { href: logo.uri, x: ox + logo.x, y: oy + logo.y, width: logo.size, height: logo.size, class: 'dv-logo', 'data-product': logo.id },
      group,
    );
    el('title', {}, image).textContent = logo.label;
  }
}

/** `nodeColor` reads a Cytoscape element; this gives a ViewNode the same face. */
const asElement = (node) => ({ data: (key) => node[key] });

/**
 * An orthogonal polyline as a path with rounded corners. The radius shrinks on a
 * short leg so a corner never overshoots the next bend.
 */
export function roundedPath(points, radius = CORNER) {
  if (points.length < 2) return '';
  let d = `M${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const here = points[i];
    const next = points[i + 1];
    const inLen = Math.hypot(here.x - prev.x, here.y - prev.y);
    const outLen = Math.hypot(next.x - here.x, next.y - here.y);
    const r = Math.min(radius, inLen / 2, outLen / 2);
    if (r < 0.5) {
      d += ` L${here.x},${here.y}`;
      continue;
    }
    const a = { x: here.x - ((here.x - prev.x) / inLen) * r, y: here.y - ((here.y - prev.y) / inLen) * r };
    const b = { x: here.x + ((next.x - here.x) / outLen) * r, y: here.y + ((next.y - here.y) / outLen) * r };
    d += ` L${a.x},${a.y} Q${here.x},${here.y} ${b.x},${b.y}`;
  }
  const last = points[points.length - 1];
  return `${d} L${last.x},${last.y}`;
}

function defineMarkers(svg) {
  const defs = el('defs', {}, svg);
  const arrow = el(
    'marker',
    { id: 'dv-arrow', viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 8, markerHeight: 8, orient: 'auto-start-reverse' },
    defs,
  );
  el('path', { d: 'M0,1 L9,5 L0,9 z', class: 'dv-marker' }, arrow);
  const ring = el(
    'marker',
    { id: 'dv-read', viewBox: '0 0 10 10', refX: 5, refY: 5, markerWidth: 8, markerHeight: 8, orient: 'auto' },
    defs,
  );
  el('circle', { cx: 5, cy: 5, r: 3.5, class: 'dv-marker-ring' }, ring);
}

/**
 * Which marker goes on each end. The arrow points along the drawn direction; a
 * link that reads an end marks that end with a ring (rdf/predicateEffect.js),
 * and a read-flow link — already drawn from the read end to the reader — keeps
 * only its ring.
 */
function markersFor(edge) {
  const end = edge.targetEffect === 'reading' ? 'url(#dv-read)' : 'url(#dv-arrow)';
  let start = null;
  if (edge.sourceEffect === 'reading') start = 'url(#dv-read)';
  else if (edge.bidirectional) start = 'url(#dv-arrow)';
  return { start, end: edge.readFlow && edge.targetEffect !== 'reading' ? null : end };
}

function drawLines(group, lines, x, y) {
  const text = el('text', { x, y, class: 'dv-text' }, group);
  lines.forEach((line, i) => {
    const span = el('tspan', { x, dy: i === 0 ? 0 : LINE_HEIGHT, class: `dv-line dv-${line.role}` }, text);
    span.textContent = line.text;
  });
  return text;
}

export function createDiagramView(host, { onEvent = () => {} } = {}) {
  host.classList.add('dv-host');
  const svg = el('svg', { class: 'dv-svg', role: 'img' }, host);
  defineMarkers(svg);
  const layers = {
    containers: el('g', { class: 'dv-containers' }, svg),
    edges: el('g', { class: 'dv-edges' }, svg),
    nodes: el('g', { class: 'dv-nodes' }, svg),
    labels: el('g', { class: 'dv-labels' }, svg),
  };

  let geometry = null;
  let view = { x: 0, y: 0, w: 100, h: 100 };
  const nodeEls = new Map();
  const edgeEls = new Map();
  let selected = null;

  const applyView = () => svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);

  /** Client pixel → drawing coordinates. */
  function toDrawing(clientX, clientY) {
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    return point.matrixTransform(svg.getScreenCTM().inverse());
  }

  function fit() {
    if (!geometry) return;
    view = {
      x: -FIT_MARGIN,
      y: -FIT_MARGIN,
      w: Math.max(geometry.width, 1) + 2 * FIT_MARGIN,
      h: Math.max(geometry.height, 1) + 2 * FIT_MARGIN,
    };
    applyView();
  }

  /** Centres `id` at a readable zoom, never zooming out from the current one. */
  function focus(id) {
    const n = geometry?.nodes.get(id);
    if (!n) return;
    const rect = host.getBoundingClientRect();
    const scale = Math.max(rect.width / view.w, 1);
    const w = rect.width / scale;
    const h = rect.height / scale;
    view = { x: n.x + n.width / 2 - w / 2, y: n.y + n.height / 2 - h / 2, w, h };
    applyView();
  }

  function eventTarget(event) {
    const hit = event.target.closest('[data-id]');
    if (!hit) return { type: 'background', id: null };
    return { type: hit.dataset.type, id: hit.dataset.id };
  }

  // A pan ends with a click on the background: drop it, so panning keeps the selection.
  let suppressClick = false;
  svg.addEventListener('click', (event) => {
    const panned = suppressClick;
    suppressClick = false;
    if (panned) return;
    onEvent({ action: 'select', ...eventTarget(event), event });
  });
  svg.addEventListener('dblclick', (event) => onEvent({ action: 'open', ...eventTarget(event), event }));
  svg.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    onEvent({ action: 'menu', ...eventTarget(event), event });
  });

  svg.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = host.getBoundingClientRect();
      const factor = Math.exp(event.deltaY * 0.0015);
      const scale = rect.width / (view.w * factor);
      if (scale < MIN_SCALE || scale > MAX_SCALE) return;
      const p = toDrawing(event.clientX, event.clientY);
      view = {
        x: p.x - (p.x - view.x) * factor,
        y: p.y - (p.y - view.y) * factor,
        w: view.w * factor,
        h: view.h * factor,
      };
      applyView();
    },
    { passive: false },
  );

  let drag = null;
  svg.addEventListener('pointerdown', (event) => {
    suppressClick = false;
    if (event.button !== 0 || event.target.closest('[data-id]')) return;
    drag = {
      start: toDrawing(event.clientX, event.clientY),
      client: { x: event.clientX, y: event.clientY },
      view: { ...view },
      moved: false,
    };
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove', (event) => {
    if (!drag) return;
    if (!drag.moved && isPanGesture(event.clientX - drag.client.x, event.clientY - drag.client.y)) drag.moved = true;
    const p = toDrawing(event.clientX, event.clientY);
    view.x -= p.x - drag.start.x;
    view.y -= p.y - drag.start.y;
    applyView();
  });
  const endDrag = () => {
    suppressClick = drag?.moved ?? false;
    drag = null;
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', () => {
    drag = null;
    suppressClick = false;
  });

  function drawContainer(node, box, iconSet) {
    const color = nodeColor(asElement(node));
    const g = el('g', { class: 'dv-container', 'data-id': node.id, 'data-type': 'node' }, layers.containers);
    g.style.setProperty('--dv-color', color);
    el('rect', { x: box.x, y: box.y, width: box.width, height: box.height, rx: 8, class: 'dv-container-box' }, g);
    const { title } = box;
    const icon = iconUri(node, color, iconSet);
    if (icon) {
      el(
        'image',
        { href: icon, x: box.x + title.icon.x, y: box.y + title.icon.y, width: title.icon.size, height: title.icon.size },
        g,
      );
    }
    drawLines(g, title.lines, box.x + title.textX, box.y + title.textY);
    drawLogos(g, title.logos, box.x, box.y);
    const hover = hiddenDetail(node, title.lines);
    if (hover) el('title', {}, g).textContent = hover;
    nodeEls.set(node.id, g);
  }

  function drawLeaf(node, box, iconSet) {
    const color = nodeColor(asElement(node));
    const g = el('g', { class: 'dv-node', 'data-id': node.id, 'data-type': 'node' }, layers.nodes);
    g.style.setProperty('--dv-color', color);
    if (node.folded) el('rect', { x: box.x + 4, y: box.y + 4, width: box.width, height: box.height, rx: CORNER, class: 'dv-ghost' }, g);
    el('rect', { x: box.x, y: box.y, width: box.width, height: box.height, rx: CORNER, class: 'dv-node-box' }, g);
    const { icon: slot } = box.box;
    const icon = iconUri(node, color, iconSet);
    if (icon) el('image', { href: icon, x: box.x + slot.x, y: box.y + slot.y, width: slot.size, height: slot.size }, g);
    else el('circle', { cx: box.x + slot.x + slot.size / 2, cy: box.y + slot.y + slot.size / 2, r: slot.size / 3, class: 'dv-dot' }, g);
    drawLines(g, box.box.lines, box.x + box.box.textX, box.y + box.box.textY);
    drawLogos(g, box.box.logos, box.x, box.y);
    const hover = hiddenDetail(node, box.box.lines);
    if (hover) el('title', {}, g).textContent = hover;
    nodeEls.set(node.id, g);
  }

  function drawEdge(edge, route) {
    const g = el('g', { class: `dv-edge dv-kind-${edge.kind}`, 'data-id': edge.id, 'data-type': 'edge' }, layers.edges);
    if (edge.derived) g.classList.add('dv-derived');
    if (edge.collapsed) g.classList.add('dv-collapsed');
    const d = roundedPath(route.points);
    el('path', { d, class: 'dv-edge-hit' }, g);
    const { start, end } = markersFor(edge);
    el('path', { d, class: 'dv-edge-line', 'marker-start': start, 'marker-end': end }, g);
    for (const j of route.junctions) el('circle', { cx: j.x, cy: j.y, r: 2.5, class: 'dv-junction' }, g);
    if (route.label) {
      const { x, y, width, height, text } = route.label;
      const lg = el('g', { class: 'dv-edge-label', 'data-id': edge.id, 'data-type': 'edge' }, layers.labels);
      el('rect', { x, y, width, height, rx: 3 }, lg);
      const t = el('text', { x: x + width / 2, y: y + height - 4, 'text-anchor': 'middle', 'font-size': LABEL_FONT_SIZE }, lg);
      t.textContent = text;
      edgeEls.set(`${edge.id}#label`, lg);
    }
    edgeEls.set(edge.id, g);
  }

  const iconCache = new Map();
  function iconUri(node, color, iconSet) {
    if (!iconSet) return null;
    const names = node.typeNames ?? [node.typeName].filter(Boolean);
    if (!names.length) return null;
    const key = `${names.join('|')}\u0000${color}`;
    if (!iconCache.has(key)) iconCache.set(key, composeIconUri(iconSet, names, color) ?? null);
    return iconCache.get(key);
  }

  /**
   * Replaces the drawing. With `anchor` — a node id drawn before and after — the
   * view moves with that node so it stays where the user was looking (a fold);
   * otherwise the drawing is fitted.
   */
  function render(spec, nextGeometry, { iconSet = null, anchor = null } = {}) {
    const before = anchor ? geometry?.nodes.get(anchor) : null;
    const after = anchor ? nextGeometry.nodes.get(anchor) : null;
    const refit = !(before && after);
    if (!refit) {
      view.x += after.x - before.x;
      view.y += after.y - before.y;
      applyView();
    }
    geometry = nextGeometry;
    for (const layer of Object.values(layers)) layer.replaceChildren();
    nodeEls.clear();
    edgeEls.clear();
    svg.style.setProperty('--dv-font-size', `${NODE_FONT_SIZE}px`);

    const ordered = [...geometry.nodes.values()].sort((a, b) => a.depth - b.depth);
    for (const box of ordered) {
      const node = spec.nodes.get(box.id);
      if (box.isContainer) drawContainer(node, box, iconSet);
      else drawLeaf(node, box, iconSet);
    }
    const edgeById = new Map(spec.edges.map((e) => [e.id, e]));
    for (const route of geometry.edges) drawEdge(edgeById.get(route.id), route);

    host.dataset.geometry = JSON.stringify({
      nodes: [...geometry.nodes.values()].map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
      edges: geometry.edges.map(({ id, source, target, points }) => ({ id, source, target, points })),
    });
    if (selected) select(selected.type, selected.id);
    if (refit) fit();
  }

  /** Marks one node or edge selected and the links touching a selected node. */
  function select(type, id) {
    for (const g of svg.querySelectorAll('.dv-selected, .dv-incident')) g.classList.remove('dv-selected', 'dv-incident');
    selected = id ? { type, id } : null;
    if (!id) return;
    if (type === 'node') {
      nodeEls.get(id)?.classList.add('dv-selected');
      for (const route of geometry?.edges ?? []) {
        if (route.source === id || route.target === id) edgeEls.get(route.id)?.classList.add('dv-incident');
      }
    } else {
      edgeEls.get(id)?.classList.add('dv-selected');
      edgeEls.get(`${id}#label`)?.classList.add('dv-selected');
    }
  }

  /**
   * Dims everything but the node ids in `ids` and the edge ids in `edgeIds`
   * (Sets), or clears the dimming when `ids` is null.
   */
  function highlight(ids, edgeIds = null) {
    svg.classList.toggle('dv-dimming', Boolean(ids));
    for (const [id, g] of nodeEls) g.classList.toggle('dv-hit', Boolean(ids?.has(id)));
    for (const [key, g] of edgeEls) {
      const id = key.endsWith('#label') ? key.slice(0, -'#label'.length) : key;
      g.classList.toggle('dv-hit', Boolean(edgeIds?.has(id)));
    }
  }

  return {
    render,
    select,
    highlight,
    fit,
    focus,
    get geometry() {
      return geometry;
    },
    destroy() {
      host.replaceChildren();
      host.classList.remove('dv-host');
    },
  };
}
