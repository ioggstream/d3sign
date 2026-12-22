import mermaid from 'mermaid';
import elkLayouts from '@mermaid-js/layout-elk';
import { loadIconSet } from '../viz/icons.js';
import { attachPanZoom } from './panZoom.js';

let initialized = false;
let renderCounter = 0;

/** One pan/zoom controller per host, plus the key of the diagram it last drew. */
const surfaces = new WeakMap();

async function ensureInitialized() {
  if (initialized) return;
  mermaid.registerLayoutLoaders(elkLayouts);
  // Shared with the graph pane, so the set is fetched once. Icons are a visual
  // nicety only; rendering still works without them.
  const d3fIcons = await loadIconSet();
  if (d3fIcons) mermaid.registerIconPacks([{ name: 'd3f', icons: d3fIcons }]);
  // suppressErrorRendering keeps failures out of the document: mermaid otherwise
  // paints its "bomb" SVG into a temp div appended to <body> and leaves it there,
  // one per failed render, and resolves (instead of rejecting) on parse errors.
  // layout: 'elk' is the default; a diagram's frontmatter `config.layout`
  // overrides it (docs/adr/0050-mermaid-preview-pan-zoom-elk-default.md).
  mermaid.initialize({ startOnLoad: false, suppressErrorRendering: true, layout: 'elk' });
  initialized = true;
}

/** Removes temp containers a previous mermaid version may have left on <body>. */
function removeStrayTempElements() {
  for (const node of document.querySelectorAll('[id^="dmermaid-preview-"]')) {
    node.remove();
  }
}

function surfaceFor(host) {
  let surface = surfaces.get(host);
  if (!surface) {
    surface = { panZoom: attachPanZoom(host), lastKey: undefined };
    surfaces.set(host, surface);
  }
  return surface;
}

/**
 * Renders raw mermaid source (a full ```mermaid block's inner text) into
 * `host` as a pannable, zoomable SVG. This pane is a validity/visual check
 * only — it is not the interactive filtered view.
 *
 * `key` names the diagram: a re-render with the same key keeps the pan and
 * zoom, a different key (or the first render after an error) fits the drawing.
 */
export async function renderMermaidPreview(host, mermaidText, { key, onError } = {}) {
  await ensureInitialized();
  const surface = surfaceFor(host);
  const id = `mermaid-preview-${renderCounter++}`;
  removeStrayTempElements();
  try {
    const { svg } = await mermaid.render(id, mermaidText);
    const keepView = surface.lastKey !== undefined && surface.lastKey === key;
    surface.panZoom.setSvg(svg, { keepView });
    surface.lastKey = key;
    onError?.(null);
  } catch (error) {
    // The message can echo the user's source, so build it as text, not markup.
    const box = document.createElement('div');
    box.className = 'mermaid-error';
    box.textContent = error?.message ?? String(error);
    host.replaceChildren(box);
    surface.panZoom.clear();
    surface.lastKey = undefined;
    removeStrayTempElements();
    onError?.(error);
  }
}
