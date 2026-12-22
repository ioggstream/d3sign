#!/usr/bin/env node
/**
 * Vendors the product logos named in src/data/products.json
 * (docs/adr/0052-product-logos-on-node-labels.md).
 *
 * For each product with a `devicon` path, downloads that SVG from Devicon at the
 * pinned tag into src/data/products/icons/<id>.svg. An existing file is kept, so
 * a second run downloads nothing; pass --force to refetch. Products with
 * `devicon: null` are listed when their SVG is missing: supply it by hand.
 *
 * Run from anywhere: node app/scripts/fetch-product-icons.mjs [--force]
 */
import { readFile, writeFile, access, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Pinned: a branch name would let two runs vendor different pictures.
const DEVICON_TAG = 'v2.18.0';
const BASE = `https://cdn.jsdelivr.net/gh/devicons/devicon@${DEVICON_TAG}/icons/`;

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalogPath = join(appDir, 'src/data/products.json');
const iconsDir = join(appDir, 'src/data/products/icons');
const force = process.argv.includes('--force');

const exists = (path) =>
  access(path).then(
    () => true,
    () => false,
  );

const { products } = JSON.parse(await readFile(catalogPath, 'utf8'));
await mkdir(iconsDir, { recursive: true });

let failed = 0;
const byHand = [];
for (const { id, devicon } of products) {
  const target = join(iconsDir, `${id}.svg`);
  if (!devicon) {
    if (!(await exists(target))) byHand.push(id);
    continue;
  }
  if (!force && (await exists(target))) continue;
  const res = await fetch(BASE + devicon);
  const body = res.ok ? await res.text() : '';
  if (!res.ok || !body.includes('<svg')) {
    console.error(`${id}: ${BASE + devicon} -> HTTP ${res.status}`);
    failed++;
    continue;
  }
  await writeFile(target, body.trim() + '\n');
  console.log(`${id}: ${devicon}`);
}

if (byHand.length) console.warn(`No Devicon icon; supply by hand in ${iconsDir}: ${byHand.join(', ')}`);
process.exitCode = failed ? 1 : 0;
