/**
 * Box sizes from label text (docs/adr/0048-diagram-view-rewrite.md D2).
 *
 * A node is laid out with its final size, so its text never needs moving after
 * layout. The text lines are decided here and the renderer draws exactly these
 * lines at these offsets.
 *
 * `measure(text, fontSize)` returns a width in pixels. The default estimates it
 * from the character count so layout runs in Node; the browser passes a canvas
 * measurement (`canvasMeasure`).
 */

export const FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
export const LABEL_FONT_SIZE = 11;
export const NODE_FONT_SIZE = 12;
export const LINE_HEIGHT = 15;
export const ICON_SIZE = 28;
const PAD_X = 10;
const PAD_Y = 8;
const ICON_GAP = 8;
const MAX_LINE_CHARS = 32;

/** Width estimate: average glyph is ~0.58 em in a sans font, bold ~0.62. */
export function measureText(text, fontSize = NODE_FONT_SIZE, bold = false) {
  return Math.ceil(String(text).length * fontSize * (bold ? 0.62 : 0.58));
}

/** A `measure` backed by a canvas 2D context, for the browser. */
export function canvasMeasure(doc = globalThis.document) {
  const ctx = doc.createElement('canvas').getContext('2d');
  const cache = new Map();
  return (text, fontSize = NODE_FONT_SIZE, bold = false) => {
    const key = `${fontSize}|${bold}|${text}`;
    let width = cache.get(key);
    if (width === undefined) {
      ctx.font = `${bold ? '600 ' : ''}${fontSize}px ${FONT_FAMILY}`;
      width = Math.ceil(ctx.measureText(String(text)).width);
      cache.set(key, width);
    }
    return width;
  };
}

/** Breaks a long label at spaces so no line exceeds MAX_LINE_CHARS. */
export function wrap(text, max = MAX_LINE_CHARS) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && line.length + 1 + word.length > max) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * The text lines a leaf node shows, top to bottom: its name (or id) in bold,
 * the id when a name is shown, the class, the location and the fold note.
 */
export function nodeLines(node, { nameOnly = false } = {}) {
  const lines = [];
  const name = node.name || node.displayId || node.id;
  for (const text of wrap(name)) lines.push({ text, bold: true, role: 'name' });
  if (node.name && node.displayId) lines.push({ text: node.displayId, role: 'id' });
  // Name only (ADR 0015): the icon stands for the class; the class goes to hover.
  if (node.rdfType && !nameOnly) lines.push({ text: node.rdfType, role: 'type' });
  if (node.location) lines.push({ text: node.location, role: 'location' });
  if (node.foldNote) lines.push({ text: node.foldNote, role: 'fold' });
  return lines;
}

export const LOGO_SIZE = 14;
const LOGO_GAP = 3;

/** Width the first line needs with `count` product logos after it. */
function firstLineWidth(lines, measure, count) {
  if (!count) return 0;
  const first = lines[0];
  return measure(first.text, NODE_FONT_SIZE, first.bold) + count * (LOGO_GAP + LOGO_SIZE);
}

/**
 * Product logos after the first text line (docs/adr/0052-product-logos-on-node-labels.md):
 * `[{ id, label, uri, x, y, size }]`, offsets relative to the box like `textX`.
 */
function logoSlots(products, lines, measure, textX, textY) {
  if (!products?.length) return [];
  const first = lines[0];
  let x = textX + measure(first.text, NODE_FONT_SIZE, first.bold) + LOGO_GAP;
  // Centred in the first line's slot, which starts LINE_HEIGHT - 3 above its baseline.
  const y = textY - (LINE_HEIGHT - 3) + (LINE_HEIGHT - LOGO_SIZE) / 2;
  return products.map(({ id, label, uri }) => {
    const slot = { id, label, uri, x, y, size: LOGO_SIZE };
    x += LOGO_SIZE + LOGO_GAP;
    return slot;
  });
}

/**
 * Size and inner layout of a leaf node: icon on the left, text lines to its
 * right, product logos (`opts.products`) after the first line. Returns
 * `{ width, height, lines, icon: { x, y, size }, textX, textY, logos }`,
 * offsets relative to the box's top-left corner; `textY` is the first baseline.
 */
export function nodeBox(node, measure = measureText, opts = {}) {
  const lines = nodeLines(node, opts);
  const products = opts.products ?? [];
  const textWidth = Math.max(
    ...lines.map((l) => measure(l.text, NODE_FONT_SIZE, l.bold)),
    firstLineWidth(lines, measure, products.length),
  );
  const textHeight = lines.length * LINE_HEIGHT;
  const height = Math.max(ICON_SIZE, textHeight) + 2 * PAD_Y;
  const width = PAD_X + ICON_SIZE + ICON_GAP + textWidth + PAD_X;
  const textX = PAD_X + ICON_SIZE + ICON_GAP;
  const textY = (height - textHeight) / 2 + LINE_HEIGHT - 3;
  return {
    width,
    height,
    lines,
    icon: { x: PAD_X, y: (height - ICON_SIZE) / 2, size: ICON_SIZE },
    textX,
    textY,
    logos: logoSlots(products, lines, measure, textX, textY),
  };
}

export const TITLE_ICON_SIZE = 18;

/**
 * Title band of a container: a small icon, then its name in bold and its class.
 * Returns `{ width, height, lines, icon, textX, textY }` like `nodeBox`.
 */
export function containerTitle(node, measure = measureText, { nameOnly = false, products = [] } = {}) {
  const lines = [{ text: node.name || node.displayId || node.id, bold: true, role: 'name' }];
  if (node.rdfType && !nameOnly) lines.push({ text: node.rdfType, role: 'type' });
  const textX = PAD_X + TITLE_ICON_SIZE + 6;
  const textY = LINE_HEIGHT;
  const textWidth = Math.max(
    ...lines.map((l) => measure(l.text, NODE_FONT_SIZE, l.bold)),
    firstLineWidth(lines, measure, products.length),
  );
  return {
    width: textX + textWidth + PAD_X,
    height: lines.length * LINE_HEIGHT + 6,
    lines,
    icon: { x: PAD_X, y: 4, size: TITLE_ICON_SIZE },
    textX,
    textY,
    logos: logoSlots(products, lines, measure, textX, textY),
  };
}
