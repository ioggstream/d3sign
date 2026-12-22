/**
 * Pan and zoom for the mermaid preview (docs/adr/0050-mermaid-preview-pan-zoom-elk-default.md).
 *
 * The SVG sits in a `.mermaid-viewport` div moved by one CSS transform
 * `translate(x, y) scale(k)` with origin 0 0, so a point `p` of the drawing is
 * shown at `p * k + (x, y)` in host pixels.
 */

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;
const FIT_PADDING = 16;
const WHEEL_SPEED = 0.0015;
const BUTTON_STEP = 1.25;

const clamp = (k) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k));

/**
 * Scales `view` by `factor` keeping the host pixel (px, py) over the same
 * point of the drawing. The scale is clamped to [MIN_ZOOM, MAX_ZOOM].
 */
export function zoomAround(view, factor, px, py) {
  const k = clamp(view.k * factor);
  const ratio = k / view.k;
  return { k, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio };
}

/**
 * The view that shows a `width` × `height` drawing whole and centred in a
 * `hostWidth` × `hostHeight` host, with padding, never enlarged past 1.
 */
export function fitView(width, height, hostWidth, hostHeight, padding = FIT_PADDING) {
  if (!(width > 0 && height > 0)) return { k: 1, x: 0, y: 0 };
  const room = (n) => Math.max(1, n - 2 * padding);
  const k = clamp(Math.min(1, room(hostWidth) / width, room(hostHeight) / height));
  return { k, x: (hostWidth - width * k) / 2, y: (hostHeight - height * k) / 2 };
}

/** The drawing's own size: mermaid's viewBox, else its bounding box. */
function naturalSize(svg) {
  const box = svg.viewBox?.baseVal;
  if (box && box.width > 0 && box.height > 0) return { width: box.width, height: box.height };
  const rect = svg.getBBox?.();
  return { width: rect?.width ?? 0, height: rect?.height ?? 0 };
}

function zoomButton(label, title, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button';
  button.textContent = label;
  button.title = title;
  button.addEventListener('click', onClick);
  return button;
}

/**
 * Makes `host` a pan/zoom surface. Returns the controller the preview pane
 * hands each rendered SVG to.
 */
export function attachPanZoom(host) {
  let view = { k: 1, x: 0, y: 0 };
  let svg = null;
  let pendingFit = false;

  const viewport = document.createElement('div');
  viewport.className = 'mermaid-viewport';
  const bar = document.createElement('div');
  bar.className = 'mermaid-zoom-bar';

  const apply = () => {
    viewport.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
  };
  const centre = () => ({ px: host.clientWidth / 2, py: host.clientHeight / 2 });

  function fit() {
    if (!svg) return;
    if (host.clientWidth === 0 || host.clientHeight === 0) {
      // The tab is hidden: fit when it gets a size.
      pendingFit = true;
      return;
    }
    pendingFit = false;
    const { width, height } = naturalSize(svg);
    view = fitView(width, height, host.clientWidth, host.clientHeight);
    apply();
  }

  function zoomBy(factor) {
    const { px, py } = centre();
    view = zoomAround(view, factor, px, py);
    apply();
  }

  bar.append(
    zoomButton('+', 'Zoom in', () => zoomBy(BUTTON_STEP)),
    zoomButton('−', 'Zoom out', () => zoomBy(1 / BUTTON_STEP)),
    zoomButton('Fit', 'Fit the diagram to the pane (or double-click)', fit),
  );

  host.addEventListener('wheel', (event) => {
    if (!svg) return;
    event.preventDefault();
    const rect = host.getBoundingClientRect();
    view = zoomAround(view, Math.exp(-event.deltaY * WHEEL_SPEED),
      event.clientX - rect.left, event.clientY - rect.top);
    apply();
  }, { passive: false });

  let drag = null;
  host.addEventListener('pointerdown', (event) => {
    if (!svg || event.button !== 0 || bar.contains(event.target)) return;
    drag = { id: event.pointerId, sx: event.clientX, sy: event.clientY, x: view.x, y: view.y };
    host.setPointerCapture(event.pointerId);
    host.classList.add('is-panning');
  });
  host.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    view = { ...view, x: drag.x + event.clientX - drag.sx, y: drag.y + event.clientY - drag.sy };
    apply();
  });
  const endDrag = (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    drag = null;
    host.classList.remove('is-panning');
  };
  host.addEventListener('pointerup', endDrag);
  host.addEventListener('pointercancel', endDrag);
  host.addEventListener('dblclick', (event) => {
    if (!bar.contains(event.target)) fit();
  });

  new ResizeObserver(() => {
    if (pendingFit) fit();
  }).observe(host);

  return {
    /** Shows `svgMarkup`; `keepView` keeps the current pan and zoom, else fits. */
    setSvg(svgMarkup, { keepView = false } = {}) {
      viewport.innerHTML = svgMarkup;
      svg = viewport.querySelector('svg');
      // Mermaid caps the svg at its natural width and lets it shrink with the
      // container; the transform does the scaling here, so pin the natural size.
      if (svg) {
        const { width, height } = naturalSize(svg);
        svg.style.maxWidth = 'none';
        if (width > 0) svg.setAttribute('width', String(width));
        if (height > 0) svg.setAttribute('height', String(height));
      }
      host.replaceChildren(viewport, bar);
      if (keepView && !pendingFit) apply();
      else fit();
    },
    /** Forgets the drawing, e.g. when an error box replaces it. */
    clear() {
      svg = null;
      pendingFit = false;
    },
    fit,
    zoomBy,
  };
}
