import { describe, expect, it } from 'vitest';
import products from '../src/data/products.json';
import {
  compilePattern,
  loadCatalog,
  matchProducts,
  svgById,
  withIntrinsicSize,
  PRODUCT_CATALOG,
  SKIPPED_PRODUCTS,
} from '../src/view/productLogos.js';
import { nodeBox, containerTitle, measureText, LOGO_SIZE } from '../src/view/layout/measure.js';
import { toElk, fromElk } from '../src/view/layout/elkGraph.js';
import { buildStyle, logoExpansion, logoSize } from '../src/viz/graphStyle.js';
import { DEFAULT_PREFS, CONTAINER_INSET } from '../src/viz/graphPrefs.js';
import { labelAnchorTransform } from '../src/viz/layouts.js';

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><path fill="#00618A" d="M0 0h1"/></svg>';

/** A catalog from the real JSON with a stand-in SVG for every product. */
function fullCatalog() {
  const svgs = Object.fromEntries(products.products.map((p) => [p.id, SVG]));
  return loadCatalog(products, svgs).catalog;
}

const ids = (found) => found.map((p) => p.id);

describe('products.json', () => {
  it('has unique ids and patterns that compile', () => {
    const seen = new Set();
    for (const { id, patterns } of products.products) {
      expect(seen.has(id), id).toBe(false);
      seen.add(id);
      expect(patterns.length, id).toBeGreaterThan(0);
      for (const source of patterns) expect(() => compilePattern(source), `${id}: ${source}`).not.toThrow();
    }
  });

  it('bundles an SVG for every Devicon product', () => {
    const missing = SKIPPED_PRODUCTS.filter(({ id }) => products.products.find((p) => p.id === id)?.devicon);
    expect(missing).toEqual([]);
    for (const product of PRODUCT_CATALOG) expect(product.uri.startsWith('data:image/svg+xml;utf8,')).toBe(true);
  });
});

describe('loadCatalog', () => {
  it('skips a product without SVG or with a bad pattern', () => {
    const json = {
      products: [
        { id: 'a', patterns: ['a'] },
        { id: 'b', patterns: ['('] },
        { id: 'c', label: 'C', patterns: ['c'] },
      ],
    };
    const { catalog, skipped } = loadCatalog(json, { b: SVG, c: SVG });
    expect(ids(catalog)).toEqual(['c']);
    expect(skipped.map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('gives a viewBox-only SVG an intrinsic size, so cytoscape does not crop it', () => {
    expect(withIntrinsicSize('<svg xmlns="x" viewBox="0 0 128 96"><path/></svg>')).toBe(
      '<svg width="128" height="96" xmlns="x" viewBox="0 0 128 96"><path/></svg>',
    );
    const sized = '<svg width="10" height="10" viewBox="0 0 128 128"></svg>';
    expect(withIntrinsicSize(sized)).toBe(sized);
  });

  it('keys glob results by file name', () => {
    expect(svgById({ '../data/products/icons/mysql.svg': SVG })).toEqual({ mysql: SVG });
  });
});

describe('matchProducts', () => {
  const catalog = fullCatalog();

  it('matches the label, case-insensitively', () => {
    expect(ids(matchProducts({ name: 'MySQL primary', displayId: 'db' }, catalog))).toEqual(['mysql']);
  });

  it('matches the mermaid id, digits and underscores included', () => {
    expect(ids(matchProducts({ displayId: 'mysql01' }, catalog))).toEqual(['mysql']);
    expect(ids(matchProducts({ displayId: 'db_mongo' }, catalog))).toEqual(['mongodb']);
  });

  it('does not match inside a longer word', () => {
    expect(ids(matchProducts({ name: 'JavaScript bundle' }, catalog))).toEqual([]);
    expect(ids(matchProducts({ name: 'Java17 runtime' }, catalog))).toEqual(['java']);
  });

  it('keeps catalog order, dedupes and stops at three', () => {
    const node = { name: 'Docker Linux MySQL Python python', displayId: 'docker' };
    expect(ids(matchProducts(node, catalog))).toEqual(['linux', 'docker', 'python']);
  });

  it('matches nothing without a catalog', () => {
    expect(matchProducts({ name: 'MySQL' }, null)).toEqual([]);
  });
});

describe('logo placement', () => {
  const catalog = fullCatalog();
  const node = { id: 'db', displayId: 'db', name: 'MySQL primary database server', rdfType: 'd3f:DatabaseServer' };

  it('puts logos after the first name line and widens the box', () => {
    const plain = nodeBox(node);
    const products = matchProducts(node, catalog);
    const box = nodeBox(node, measureText, { products });
    expect(plain.logos).toEqual([]);
    expect(box.logos).toHaveLength(1);
    const [logo] = box.logos;
    expect(logo.x).toBeGreaterThanOrEqual(box.textX + measureText(node.name, 12, true));
    expect(logo.x + logo.size).toBeLessThanOrEqual(box.width);
    expect(logo.size).toBe(LOGO_SIZE);
    expect(box.width).toBeGreaterThanOrEqual(plain.width);
  });

  it('places logos in a container title', () => {
    const title = containerTitle(node, measureText, { products: matchProducts(node, catalog) });
    expect(title.logos.map((l) => l.id)).toEqual(['mysql']);
    expect(title.logos[0].x + LOGO_SIZE).toBeLessThanOrEqual(title.width);
  });

  it('sizes the ELK node with the logos and returns them in the geometry', () => {
    const spec = {
      nodes: new Map([['db', { ...node, children: [] }]]),
      roots: ['db'],
      edges: [],
    };
    const off = toElk(spec).children[0];
    const on = toElk(spec, { productCatalog: catalog }).children[0];
    expect(on.width).toBeGreaterThan(off.width);
    const result = { width: 200, height: 100, children: [{ ...on, x: 0, y: 0 }], edges: [] };
    const geometry = fromElk(result, spec, { productCatalog: catalog });
    expect(geometry.nodes.get('db').box.logos.map((l) => l.id)).toEqual(['mysql']);
  });
});

describe('cytoscape product logos', () => {
  const URIS = new Map([
    ['mysql', 'data:image/svg+xml;utf8,mysql'],
    ['linux', 'data:image/svg+xml;utf8,linux'],
  ]);
  const ICON_SET = {
    width: 24,
    height: 24,
    icons: { DigitalArtifact: { body: '<path fill="currentColor" d="M0 0h1"/>' } },
  };
  const element = (data) => ({ data: (key) => (key === undefined ? data : data[key]) });
  const ruleOf = (style) => style.find((r) => r.selector === 'node[products]');
  const on = { ...DEFAULT_PREFS, productLogos: true };

  it('adds no rule when the preference is off', () => {
    expect(ruleOf(buildStyle(DEFAULT_PREFS, null, URIS))).toBeUndefined();
  });

  it('draws a leaf row centred above the node, outside it', () => {
    const rule = ruleOf(buildStyle(on, null, URIS));
    const ele = element({ id: 'db', products: ['linux', 'mysql'] });
    expect(rule.style['background-image'](ele)).toEqual([URIS.get('linux'), URIS.get('mysql')]);
    expect(rule.style['background-image-containment'](ele)).toEqual(['over', 'over']);
    const size = logoSize(on);
    expect(rule.style['background-offset-y'](ele)).toEqual([`${-(size + 2)}px`, `${-(size + 2)}px`]);
    const [a, b] = rule.style['background-offset-x'](ele).map((v) => Number(v.replace('px', '')));
    expect(a).toBe(-b);
    expect(rule.style['bounds-expansion'](ele)).toEqual(logoExpansion(2, on));
  });

  it('keeps the D3FEND icon as the first layer in icon mode', () => {
    const prefs = { ...on, nodeStyle: 'icon' };
    const rule = ruleOf(buildStyle(prefs, ICON_SET, URIS));
    const ele = element({ id: 'db', typeName: 'DigitalArtifact', coreCategory: 'artifact', products: ['mysql'] });
    const images = rule.style['background-image'](ele);
    expect(images).toHaveLength(2);
    expect(images[0].startsWith('data:image/svg+xml')).toBe(true);
    expect(images[1]).toBe(URIS.get('mysql'));
    expect(rule.style['background-fit'](ele)).toEqual(['contain', 'none']);
  });

  it('puts a container\'s logos at the right of its label band', () => {
    const rule = ruleOf(buildStyle(on, null, URIS));
    const ele = element({ id: 'site', isContainer: true, products: ['linux'] });
    expect(rule.style['background-position-x'](ele)).toEqual(['100%']);
    expect(rule.style['background-position-y'](ele)).toEqual([`${CONTAINER_INSET}px`]);
    expect(rule.style['bounds-expansion'](ele)).toBe(0);
  });

  it('lowers a node by its logo row when anchoring the layout slot', () => {
    const node = {
      outerHeight: () => 30,
      layoutDimensions: () => ({ w: 120, h: 76 }),
      pstyle: () => ({ pfValue: [16, 0, 0, 0] }),
    };
    // 76 reserved = 16 logos + 30 node + 30 label: the node's centre is 31 below the slot top.
    expect(labelAnchorTransform(node, { x: 0, y: 38 })).toEqual({ x: 0, y: 31 });
  });
});
