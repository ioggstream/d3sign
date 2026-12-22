#!/usr/bin/env node
/**
 * Draws example diagrams in a headless browser and records what came out: a
 * screenshot to look at and the drawing-quality counts of src/viz/layoutMetrics.js
 * (docs/adr/0047-node-placement-and-link-routing.md).
 *
 *   node scripts/snapshot.mjs [--layout elk-layered,cose] [--baseline] [--prefs '{"productLogos":true}'] [--file x.md ...] [example ...]
 *
 * `--prefs` seeds the View preferences (viz/graphPrefs.js) as JSON.
 *
 * `--file` draws a diagram from a Markdown file instead of the picker, named by the
 * file's base name. With neither files nor example names, every example in
 * src/data/examples/ is drawn. Each
 * example × layout writes `.snapshots/<example>-<layout>.png` and
 * `.snapshots/<example>-<layout>.metrics.json`, and prints one row of counts.
 * `--baseline` stores the counts in `.snapshots/baseline.json`; without it, the rows
 * show the change against that file when it exists. `--hops` also writes
 * `.snapshots/<example>-<layout>-hop.png`, zoomed 4× onto the first line jump.
 *
 * Needs `puppeteer-core` and a Chromium binary. The binary is taken from
 * `CHROMIUM_PATH`, else `/usr/bin/chromium-browser`, else `/usr/bin/chromium`.
 * The script starts its own Vite dev server, which is what exposes the cytoscape
 * instance on each graph canvas (`host.cy`, viz/graphPane.js).
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import puppeteer from 'puppeteer-core';
import { layoutMetrics } from '../src/viz/layoutMetrics.js';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(APP, '.snapshots');
const BASELINE = path.join(OUT, 'baseline.json');
const DEFAULT_LAYOUT = 'elk-layered';

/** How long the layout counters must stay still to count as settled. */
const SETTLE_MS = 800;
const TIMEOUT_MS = 30000;

function parseArgs(argv) {
  const args = { layouts: [DEFAULT_LAYOUT], baseline: false, hops: false, diagrams: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--layout') args.layouts = argv[(i += 1)].split(',');
    else if (argv[i] === '--baseline') args.baseline = true;
    else if (argv[i] === '--hops') args.hops = true;
    else if (argv[i] === '--prefs') args.prefs = JSON.parse(argv[(i += 1)]);
    else if (argv[i] === '--file') {
      const file = path.resolve(argv[(i += 1)]);
      args.diagrams.push({ name: path.basename(file, '.md'), content: readFileSync(file, 'utf-8') });
    } else args.diagrams.push({ name: argv[i].replace(/\.md$/, ''), example: true });
  }
  if (!args.diagrams.length) {
    args.diagrams = readdirSync(path.join(APP, 'src/data/examples'))
      .filter((f) => f.endsWith('.md') && !f.startsWith('testcase'))
      .map((f) => ({ name: f.replace(/\.md$/, ''), example: true }));
  }
  return args;
}

function chromiumPath() {
  const candidates = [process.env.CHROMIUM_PATH, '/usr/bin/chromium-browser', '/usr/bin/chromium'];
  const found = candidates.find((p) => p && existsSync(p));
  if (!found) throw new Error('No Chromium found: set CHROMIUM_PATH');
  return found;
}

/** The sum of every graph canvas's layout counter, or -1 while none is mounted. */
const layoutCount = (page) =>
  page.evaluate(() => {
    const canvases = [...document.querySelectorAll('.graph-cell-canvas')];
    if (!canvases.length) return -1;
    return canvases.reduce((sum, c) => sum + Number(c.dataset.layouts ?? 0), 0);
  });

/** Waits until the counter differs from `before` and then holds still for SETTLE_MS. */
async function settled(page, before) {
  const start = Date.now();
  let last = await layoutCount(page);
  let since = Date.now();
  while (Date.now() - start < TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, 100));
    const now = await layoutCount(page);
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (now !== before && now >= 0 && Date.now() - since >= SETTLE_MS) {
      return now;
    }
  }
  throw new Error(`layout did not settle within ${TIMEOUT_MS} ms`);
}

/**
 * The drawn geometry of every graph canvas, in the shape layoutMetrics reads.
 * Runs in the page. A curve is sampled into a polyline; its bends count as none.
 */
function readGeometry() {
  const sampleQuadratic = (p, c, q, steps = 12) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      const u = 1 - t;
      return { x: u * u * p.x + 2 * u * t * c.x + t * t * q.x, y: u * u * p.y + 2 * u * t * c.y + t * t * q.y };
    });
  return [...document.querySelectorAll('.graph-cell-canvas')]
    .filter((canvas) => canvas.cy)
    .map((canvas) => {
      const { cy } = canvas;
      const nodes = cy.nodes(':visible').map((n) => {
        const b = n.boundingBox({ includeLabels: true, includeOverlays: false });
        return { id: n.id(), parent: n.data('parent') ?? null, box: { x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 } };
      });
      const edges = cy.edges(':visible').map((e) => {
        const s = e.sourceEndpoint();
        const t = e.targetEndpoint();
        const style = e.pstyle('curve-style').value;
        let points = [s, t];
        let bends = 0;
        if (/segments|taxi/.test(style)) {
          const mid = e.segmentPoints() ?? [];
          points = [s, ...mid, t];
          bends = mid.length;
        } else if (style === 'bezier') {
          const ctrl = e.controlPoints();
          if (ctrl?.length === 1) points = sampleQuadratic(s, ctrl[0], t);
        }
        return {
          id: e.id(),
          source: e.data('source'),
          target: e.data('target'),
          kind: e.data('kind'),
          points: points.map(({ x, y }) => ({ x, y })),
          bends,
        };
      });
      return { nodes, edges };
    });
}

/** The page rectangle covering every graph canvas, for the screenshot. */
const canvasClip = (page) =>
  page.evaluate(() => {
    const rects = [...document.querySelectorAll('.graph-cell-canvas')].map((c) => c.getBoundingClientRect());
    if (!rects.length) return null;
    const x = Math.min(...rects.map((r) => r.left));
    const y = Math.min(...rects.map((r) => r.top));
    const width = Math.max(...rects.map((r) => r.right)) - x;
    const height = Math.max(...rects.map((r) => r.bottom)) - y;
    return width > 0 && height > 0 ? { x, y, width, height } : null;
  });

/**
 * Zooms the first graph canvas 4× onto a line jump, or returns false when no link has
 * one. A jump is drawn as seven segment points on a half circle
 * (viz/linkRoutes.js `addHops`), so its centre is the middle one of the first run of
 * seven points that all lie within two hop radii of each other.
 */
const zoomOnHop = (page) =>
  page.evaluate(() => {
    const host = [...document.querySelectorAll('.graph-cell-canvas')].find((c) => c.cy);
    if (!host) return false;
    const { cy } = host;
    // Labels sit on the middle of a link, often right over a jump.
    cy.edges().style('text-opacity', 0);
    for (const edge of cy.edges('[segmentWeights]')) {
      const points = edge.segmentPoints() ?? [];
      for (let i = 0; i + 6 < points.length; i += 1) {
        const run = points.slice(i, i + 7);
        const near = run.every((p) => Math.hypot(p.x - run[0].x, p.y - run[0].y) <= 13);
        if (!near) continue;
        const centre = { x: (run[0].x + run[6].x) / 2, y: (run[0].y + run[6].y) / 2 };
        const zoom = 4;
        cy.viewport({ zoom, pan: { x: cy.width() / 2 - centre.x * zoom, y: cy.height() / 2 - centre.y * zoom } });
        return true;
      }
    }
    return false;
  });

function sumCounts(results) {
  const total = {};
  for (const { counts } of results) {
    for (const [key, value] of Object.entries(counts)) total[key] = (total[key] ?? 0) + value;
  }
  return total;
}

async function snapshot(browser, url, diagram, layout, hops = false, prefs = null) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  // View preferences (viz/graphPrefs.js) seeded before the app reads them.
  if (prefs) {
    await page.evaluateOnNewDocument((json) => {
      localStorage.setItem('d3fend-graph:view-prefs', json);
    }, JSON.stringify(prefs));
  }
  // Loading an example asks before replacing unsaved work; there is none here.
  page.on('dialog', (dialog) => dialog.accept());
  await page.setViewport({ width: 1600, height: 1000 });
  await page.goto(url, { waitUntil: 'networkidle0' });
  await page.waitForSelector('#example-select');
  let count = await settled(page, -2);

  if (diagram.example) {
    const names = await page.$$eval('#example-select option', (os) => os.map((o) => o.value));
    if (!names.includes(diagram.name)) throw new Error(`no example "${diagram.name}" in the picker`);
    await page.select('#example-select', diagram.name);
  } else {
    await page.evaluate((content) => window.__loadDiagram(content), diagram.content);
  }
  count = await settled(page, count);

  if (layout !== DEFAULT_LAYOUT) {
    await page.select('#layout-select', layout);
    count = await settled(page, count);
  }

  const key = `${diagram.name}-${layout}`;
  const clip = await canvasClip(page);
  if (clip) await page.screenshot({ path: path.join(OUT, `${key}.png`), clip });
  else console.warn(`${key}: the graph is not on screen, no screenshot`);

  const drawings = await page.evaluate(readGeometry);
  const results = drawings.map(layoutMetrics);
  writeFileSync(path.join(OUT, `${key}.metrics.json`), JSON.stringify(results, null, 2));

  if (hops && clip && (await zoomOnHop(page))) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    await page.screenshot({ path: path.join(OUT, `${key}-hop.png`), clip });
  }
  await context.close();
  return { key, counts: sumCounts(results) };
}

function printRow(key, counts, baseline) {
  const cells = Object.entries(counts).map(([name, value]) => {
    const before = baseline?.[key]?.[name];
    const delta = before === undefined || before === value ? '' : ` (${value - before > 0 ? '+' : ''}${value - before})`;
    return `${name}=${value}${delta}`;
  });
  console.log(`${key.padEnd(40)} ${cells.join('  ')}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  mkdirSync(OUT, { recursive: true });
  const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf-8')) : null;

  const server = await createServer({
    root: APP,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, strictPort: false },
  });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const browser = await puppeteer.launch({
    executablePath: chromiumPath(),
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const recorded = { ...(baseline ?? {}) };
  let failed = 0;
  try {
    for (const diagram of args.diagrams) {
      for (const layout of args.layouts) {
        try {
          const { key, counts } = await snapshot(browser, url, diagram, layout, args.hops, args.prefs);
          printRow(key, counts, args.baseline ? null : baseline);
          recorded[key] = counts;
        } catch (error) {
          failed += 1;
          console.error(`${diagram.name}-${layout}: ${error.message}`);
        }
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
  if (args.baseline) writeFileSync(BASELINE, `${JSON.stringify(recorded, null, 2)}\n`);
  process.exitCode = failed ? 1 : 0;
}

main();
