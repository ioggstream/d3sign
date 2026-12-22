/**
 * Product logos on node labels (docs/adr/0052-product-logos-on-node-labels.md).
 *
 * The catalog is `data/products.json`; the logos are the SVG files in
 * `data/products/icons/`, bundled by Vite so nothing is fetched at run time.
 * A product whose SVG is missing, or whose pattern does not compile, is left
 * out of the catalog and listed in `skipped`.
 *
 * Matching is view-only: it reads a node's label and mermaid id and never
 * touches the RDF.
 */
import productsJson from '../data/products.json';

const svgFiles = import.meta.glob('../data/products/icons/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Products drawn at most per node. */
export const MAX_LOGOS = 3;

/** `{ '<id>': svgText }` from a glob result keyed by path. */
export function svgById(files) {
  const out = {};
  for (const [path, text] of Object.entries(files)) {
    const id = path.slice(path.lastIndexOf('/') + 1).replace(/\.svg$/, '');
    out[id] = text;
  }
  return out;
}

/**
 * A pattern matches where no letter touches it: `java` matches `java-app`,
 * `Java17` and `db_java`, not `javascript`. Digits and `_` do not count as
 * letters, so mermaid ids like `mysql01` still match.
 */
export function compilePattern(source) {
  return new RegExp(`(?<![a-z])(?:${source})(?![a-z])`, 'i');
}

/**
 * `data:` URI of an SVG, its own colours kept.
 *
 * A root `<svg>` with a viewBox and no `width`/`height` has no intrinsic size,
 * so the browser gives it a default one; cytoscape draws an image from its
 * intrinsic size and cropped such a logo. The viewBox's size is written in as
 * `width`/`height`, as viz/icons.js does for the D3FEND icons.
 */
export function svgUri(text) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(withIntrinsicSize(text.trim()))}`;
}

/** Adds `width`/`height` from the viewBox to a root `<svg>` that lacks them. */
export function withIntrinsicSize(svg) {
  return svg.replace(/<svg\b[^>]*>/, (root) => {
    if (/\swidth=/.test(root) && /\sheight=/.test(root)) return root;
    const box = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(root);
    if (!box) return root;
    const clean = root.replace(/\s(?:width|height)="[^"]*"/g, '');
    return clean.replace(/^<svg\b/, `<svg width="${box[1]}" height="${box[2]}"`);
  });
}

/**
 * Builds the catalog: `{ catalog: [{ id, label, regexes, uri }], skipped:
 * [{ id, reason }] }`, in the JSON's order.
 */
export function loadCatalog(json, svgs) {
  const catalog = [];
  const skipped = [];
  for (const product of json?.products ?? []) {
    const { id, label = id, patterns = [] } = product;
    const svg = svgs[id];
    if (!svg) {
      skipped.push({ id, reason: 'no SVG' });
      continue;
    }
    let regexes;
    try {
      regexes = patterns.map(compilePattern);
    } catch (error) {
      skipped.push({ id, reason: `bad pattern: ${error.message}` });
      continue;
    }
    if (!regexes.length) {
      skipped.push({ id, reason: 'no pattern' });
      continue;
    }
    catalog.push({ id, label, regexes, uri: svgUri(svg) });
  }
  return { catalog, skipped };
}

/** Products named in a node's label or id, in catalog order, at most `max`. */
export function matchProducts(node, catalog, max = MAX_LOGOS) {
  if (!catalog?.length || !node) return [];
  const texts = [node.name, node.displayId ?? node.id].filter(Boolean);
  if (!texts.length) return [];
  const found = [];
  for (const product of catalog) {
    if (product.regexes.some((re) => texts.some((text) => re.test(text)))) {
      found.push(product);
      if (found.length >= max) break;
    }
  }
  return found;
}

const loaded = loadCatalog(productsJson, svgById(svgFiles));

/** The bundled catalog. */
export const PRODUCT_CATALOG = loaded.catalog;

/** Products left out of the bundled catalog, with why. */
export const SKIPPED_PRODUCTS = loaded.skipped;
