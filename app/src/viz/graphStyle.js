/**
 * The cytoscape stylesheet, built from the view preferences (viz/graphPrefs.js)
 * and, in icon mode, from the D3FEND icon set (viz/icons.js).
 *
 * Kept apart from graphPane.js so it can be asserted on without a browser or a
 * cytoscape instance: `buildStyle` is a pure function of its two arguments.
 */

import { getParents } from '../editor/d3fendHierarchy.js';
import { composeIconUri } from './icons.js';
import { PRODUCT_CATALOG } from '../view/productLogos.js';
import {
  CONTAINER_INSET,
  CONTAINER_LABEL_MAX_WIDTH,
  containerIconSize,
  containerLabelOffsetX,
  containerSideGutter,
  drawnEdgeLabel,
  drawnLabel,
} from './graphPrefs.js';

/**
 * Node category → colour. The single source for both the plain node fill and the
 * icon tint, so the two rendering modes read as the same taxonomy.
 *
 * The first five are D3FENDCore branches. The rest are the DPV families that have no
 * D3FEND counterpart (`coreCategoryOf` in rdf/graphModel.js folds DPV's Entity and
 * Data onto Agent and Artifact instead of giving them a second colour). They are
 * deliberately a cooler, lower-chroma set than the D3FEND four: a legal concept is
 * context around the architecture, not another component of it.
 */
export const CATEGORY_COLORS = {
  Agent: '#e8590c',
  Artifact: '#4c6ef5',
  Plan: '#2f9e44',
  Goal: '#ae3ec9',
  Event: '#f59f00',
  Measure: '#0c8599',
  LegalBasis: '#5f3dc4',
  Location: '#e76793',
  Purpose: '#9c6644',
  Process: '#495057',
};

const DEFAULT_CATEGORY_COLOR = '#868e96';

/**
 * An offensive technique, drawn red whatever branch it belongs to. D3FEND puts an
 * ATT&CK technique under the same `Plan` branch as a countermeasure, so by branch
 * alone an attack and the defence against it are the same green — and in a threat
 * model that is the one distinction the reader looks for first.
 *
 * Red only marks the adversary's side; it is not an error colour here, and no
 * other node style uses it.
 */
const OFFENSIVE_COLOR = '#e03131';

/**
 * d3f:AnalyticTechnique and its subclasses — a computer examining information with
 * mathematical methods to find patterns (machine learning, statistics, symbolic
 * logic) — drawn apart from the rest of the Plan branch they inherit, the same way
 * OFFENSIVE_COLOR singles out an attack irrespective of branch.
 *
 * Lime because it is the one hue gap left between the Event amber and the Plan
 * green: every blue, teal and violet is already a category.
 */
const ANALYTIC_TECHNIQUE_COLOR = '#608134';

/**
 * Colour of a tactical-verb link (`d3f:hardens`, `d3f:detects`, … — the bucket
 * `rdf/linkKind.js` classifies). Deliberately the same green as the Plan branch:
 * these are the predicates a countermeasure acts *through*, so the edge reads as
 * belonging with the plan it comes from, apart from the grey every other kind keeps.
 */
const TACTICAL_VERB_COLOR = CATEGORY_COLORS.Plan;

/**
 * Colour of a location link (`d3f:has-location`, `dpv:hasLocation`, … — the bucket
 * `rdf/linkKind.js` classifies). Deliberately the same pink as the Location branch,
 * the way TACTICAL_VERB_COLOR is the Plan green: the arrow into a site and the site
 * itself are one idea, so a reader who has learned the box has learned the arrow.
 *
 * Pink because everything nearer to hand is already spoken for — the Plan green, the
 * offensive red, the selection blue and the path-focus teals — and a location link
 * must not be misread as an adversary's, which is why it sits this far from `#e03131`.
 */
const LOCATION_COLOR = CATEGORY_COLORS.Location;

/**
 * The one colour selection is said in, for both kinds of element. Nodes and edges
 * express it differently — a border, a halo — but a user should not have to learn
 * that twice, so at least the colour is shared.
 */
const SELECTION_COLOR = '#ff0000';
const PATH_FOCUS_NODE_COLOR = '#0b7285';
const PATH_FOCUS_EDGE_COLOR = '#0c8599';

/**
 * What the find bar marks its hits in (docs/adr/0042-find-and-focus-node.md).
 *
 * Amber: the highlighter colour, which is the metaphor exactly, and far enough
 * from both the path-focus teals and the two reds that a hit is never read as a
 * selection or as an adversary's.
 *
 * The classes are exported because viz/graphPane.js is what puts them on, the
 * way it does the path-focus bands — the stylesheet and the pane have to agree
 * on the name, so only one of them gets to spell it.
 */
const SEARCH_COLOR = '#f08c00';
export const SEARCH_HIT_CLASS = 'search-hit';
export const SEARCH_FOCUS_CLASS = 'search-focus';

/**
 * What viz/graphPane.js puts on every link touching the selected node, so the
 * node's relations read at a glance. Exported for the same reason as the search
 * classes. Emphasis only: nothing else is dimmed, unlike path focus and search.
 */
export const SELECTION_LINK_CLASS = 'selection-link';

/**
 * How far along a directional flow focus an element sits, banded. The walk
 * reports a hop count (viz/pathFocus.js); everything past the last band shares
 * it, because the point is telling near from far and not counting to nine.
 *
 * Said in the *highlight* — the teal border a focused node gets, the teal halo a
 * focused edge gets — and not in the element. Everything the walk reaches stays at
 * full opacity: the reader is tracing a flow through a diagram they still have to
 * read, and fading the far end of it fades the very nodes the walk was run to
 * find. So `a → b → c → d` reads as a strong highlight, a lighter one, a lighter
 * one again, with all four nodes equally legible underneath.
 *
 * Both alpha *and* width taper. Alpha alone was invisible on a real diagram: a
 * teal border at 0.45 next to one at 1 is a difference nobody notices while
 * following an arrow, whereas a halo that visibly narrows is read as distance.
 *
 * Band 0 is the node the focus started from: no class, so it keeps the
 * `path-focus-node` border at full strength, and it is also the selection.
 */

/**
 * `[band, node opacity, border opacity, border width]`, nearest band first.
 *
 * The node's own opacity tapers by a few percent per hop and no more. The far end
 * of a flow is still on the flow, and it is the node the walk was run to find, so
 * it has to stay as readable as the near end — the distance is said in the border,
 * which is the part of a focused node that exists to say things about the focus.
 * The floor here is nowhere near `node.path-focus-dim`, which is what "not on this
 * flow at all" looks like.
 */
const PATH_FOCUS_NODE_DEPTH = [
  [1, 1, 1, 3],
  [2, 0.97, 0.8, 2.5],
  [3, 0.94, 0.55, 2],
  [4, 0.9, 0.35, 1.5],
  [5, 0.86, 0.2, 1],
];

/** `[band, overlay opacity, overlay padding]`, nearest band first. */
const PATH_FOCUS_EDGE_DEPTH = [
  [1, 0.45, 6],
  [2, 0.3, 4.5],
  [3, 0.18, 3],
  [4, 0.1, 2],
  [5, 0.05, 1.5],
];

/** The class saying which band an element is in. Shared with viz/graphPane.js, which sets it. */
export function pathFocusDepthClass(band) {
  return `path-focus-depth-${band}`;
}

/** Every depth class there is, so the pane can clear them without knowing the bands. */
export const PATH_FOCUS_DEPTH_CLASSES = PATH_FOCUS_NODE_DEPTH.map(([band]) =>
  pathFocusDepthClass(band),
);

/** The band a hop count falls in: everything deeper than the last band shares it. */
export function pathFocusDepthBand(depth) {
  const last = PATH_FOCUS_NODE_DEPTH[PATH_FOCUS_NODE_DEPTH.length - 1][0];
  return Math.min(Math.max(depth, 1), last);
}

/**
 * How far a folded node's ghost copy sits behind it. Small on purpose: cytoscape
 * folds the offset into the node's bounding box, so it is width the layout and
 * `fit` have to give away.
 */
const FOLD_GHOST_OFFSET = 4;

export const categoryColor = (coreCategory) => CATEGORY_COLORS[coreCategory] ?? DEFAULT_CATEGORY_COLOR;

/**
 * Whether a D3FEND local name is d3f:AnalyticTechnique or below it. Every parent is
 * followed, not just the first: a class reaching it through a second parent is still
 * one. Memoised per name, since `nodeColor` runs on every redraw of every node.
 */
const analyticByName = new Map();
function isAnalyticClass(localName) {
  if (analyticByName.has(localName)) return analyticByName.get(localName);
  const seen = new Set();
  const queue = [`d3f:${localName}`];
  let found = false;
  while (queue.length && !found) {
    const qname = queue.shift();
    if (seen.has(qname)) continue;
    seen.add(qname);
    if (qname === 'd3f:AnalyticTechnique') found = true;
    else queue.push(...getParents(qname));
  }
  analyticByName.set(localName, found);
  return found;
}

/** True for a node any of whose D3FEND classes is an analytic technique. */
const isAnalyticTechnique = (element) =>
  (element.data('typeNames') ?? [element.data('typeName')].filter(Boolean)).some(isAnalyticClass);

/**
 * The colour of one node: its branch colour, unless it is an offensive technique.
 * Every place a node says its colour — the fill, the icon tint, the icon chip's
 * border, a folded ghost — goes through this, so an attack is red in all of them.
 */
export const nodeColor = (element) => {
  if (element.data('offensive')) return OFFENSIVE_COLOR;
  if (isAnalyticTechnique(element)) return ANALYTIC_TECHNIQUE_COLOR;
  return categoryColor(element.data('coreCategory'));
};

/**
 * The icon URI for an element, or undefined when its classes resolve to none.
 *
 * Memoized per style object, which is what makes it affordable to read it from
 * four properties of the same rule: cytoscape re-invokes a mapper every time it
 * redraws a dirtied element, and composing a compound icon builds SVG strings.
 * `iconSet` and `prefs` are fixed for one `buildStyle` call, so the class list and
 * the colour are the whole key.
 *
 * `has`, not `??=`: a class with no icon resolves to `undefined`, and that is the
 * common case worth caching, not a miss to retry.
 */
function iconResolver(iconSet) {
  const cache = new Map();
  return (element) => {
    const names = element.data('typeNames') ?? [element.data('typeName')].filter(Boolean);
    const color = nodeColor(element);
    const key = `${names.join('|')}\u0000${color}`;
    if (!cache.has(key)) cache.set(key, composeIconUri(iconSet, names, color));
    return cache.get(key);
  };
}

/**
 * A routed link's end as cytoscape's `source-endpoint` / `target-endpoint` take it:
 * an offset in pixels from the node's position (viz/linkRoutes.js `projectRoute`).
 */
export function endpointOffset([dx, dy]) {
  return `${dx}px ${dy}px`;
}

/** Product id → logo `data:` URI, from the bundled catalog; `buildStyle`'s default. */
const LOGO_URI = new Map(PRODUCT_CATALOG.map((p) => [p.id, p.uri]));
const LOGO_GAP = 2;

/** Side of one product logo: about half a node, never under 10px. */
export function logoSize(prefs) {
  return Math.max(10, Math.round(prefs.nodeSize * 0.45));
}

/**
 * How far a leaf's logo row reaches past its box, as `bounds-expansion`'s
 * `[top, right, bottom, left]`. The row sits above the node and is centred on
 * it, so it widens the box only when it is wider than the node.
 */
export function logoExpansion(count, prefs) {
  const size = logoSize(prefs);
  const row = count * size + (count - 1) * LOGO_GAP;
  const side = Math.max(0, Math.ceil((row - prefs.nodeSize) / 2));
  return [size + LOGO_GAP, side, 0, side];
}

/**
 * The background layers of a node that draws product logos
 * (docs/adr/0052-product-logos-on-node-labels.md): its D3FEND icon as the rule
 * that would otherwise draw it does, then one layer per logo.
 *
 * Cytoscape's background properties are per-layer lists, so the icon has to be
 * repeated here: a rule that set only the logos would replace it.
 *
 * A leaf's logos are a row centred above the node, drawn outside it
 * (`containment: over`). A container's sit right-aligned in its label band, at
 * the height of its icon.
 */
function logoLayers(ele, prefs, iconFor, logoUris) {
  const isContainer = Boolean(ele.data('isContainer'));
  const size = logoSize(prefs);
  const layers = [];
  const icon = prefs.nodeStyle === 'icon' ? iconFor(ele) : undefined;
  if (icon && isContainer) {
    const s = containerIconSize(prefs);
    layers.push({
      image: icon, fit: 'none', width: `${s}px`, height: `${s}px`,
      x: `${CONTAINER_INSET}px`, y: `${CONTAINER_INSET}px`, dx: '0px', dy: '0px',
      containment: 'inside', clip: 'none',
    });
  } else if (icon) {
    layers.push({
      image: icon, fit: 'contain', width: 'auto', height: 'auto',
      x: '50%', y: '50%', dx: '0px', dy: '0px', containment: 'inside', clip: 'node',
    });
  }
  const uris = (ele.data('products') ?? []).map((id) => logoUris.get(id)).filter(Boolean);
  uris.forEach((uri, i) => {
    const common = { image: uri, fit: 'none', width: `${size}px`, height: `${size}px`, clip: 'none' };
    if (isContainer) {
      layers.push({
        ...common, x: '100%', y: `${CONTAINER_INSET}px`,
        dx: `${-(CONTAINER_INSET + i * (size + LOGO_GAP))}px`, dy: '0px', containment: 'inside',
      });
    } else {
      const shift = (i - (uris.length - 1) / 2) * (size + LOGO_GAP);
      layers.push({
        ...common, x: '50%', y: '0%', dx: `${shift}px`, dy: `${-(size + LOGO_GAP)}px`, containment: 'over',
      });
    }
  });
  return layers;
}

/** The stylesheet rule that draws product logos; see `logoLayers`. */
function productLogoRule(prefs, iconFor, logoUris) {
  const cache = new WeakMap();
  const layersOf = (ele) => {
    // Keyed on the element's data object, which cytoscape replaces when the data
    // changes; the icon and logos are fixed for one stylesheet.
    const key = ele.data();
    if (!cache.has(key)) cache.set(key, logoLayers(ele, prefs, iconFor, logoUris));
    return cache.get(key);
  };
  const list = (field) => (ele) => layersOf(ele).map((l) => l[field]);
  return {
    selector: 'node[products]',
    style: {
      'background-image': list('image'),
      'background-fit': list('fit'),
      'background-width': list('width'),
      'background-height': list('height'),
      'background-position-x': list('x'),
      'background-position-y': list('y'),
      'background-offset-x': list('dx'),
      'background-offset-y': list('dy'),
      'background-image-containment': list('containment'),
      'background-clip': list('clip'),
      // Opacity, smoothing and the rest are left out: a layer index a list does
      // not reach takes the property's default, which is what every layer wants.
      'bounds-expansion': (ele) =>
        ele.data('isContainer') ? 0 : logoExpansion(ele.data('products').length, prefs),
    },
  };
}

/**
 * `iconSet` may be null (not yet fetched, or unreachable): every icon-mode rule
 * then resolves to no image, and the nodes stay coloured — the same fallback a
 * node whose class has no icon gets.
 */
export function buildStyle(prefs, iconSet = null, logoUris = LOGO_URI) {
  const iconMode = prefs.nodeStyle === 'icon';
  const iconFor = iconResolver(iconSet);
  const containerIcon = containerIconSize(prefs);
  // A container's gutter on all four sides. The label band is *not* in here: it is
  // extra node height above the children, applied as a `min-height` bypass by
  // graphPane.js's `applyContainerBands` (see the geometry note in graphPrefs.js).
  const sideGutter = containerSideGutter(prefs);

  const style = [
    {
      selector: 'node',
      style: {
        // Composed rather than `data(label)`: how much of a node's identity is
        // drawn is a preference, and `drawnLabel` is the one place that decides —
        // the container band and ELK's padding measure the same call's output.
        label: (ele) => drawnLabel(ele.data(), prefs),
        'background-color': (ele) => nodeColor(ele),
        color: '#212529',
        width: prefs.nodeSize,
        height: prefs.nodeSize,
        'font-size': prefs.fontSize,
        'text-valign': 'bottom',
        'text-margin-y': 4,
        'text-wrap': 'wrap',
        'text-max-width': '120',
      },
    },
  ];

  if (iconMode) {
    // A tinted glyph on a white chip outlined in the category colour, so the
    // taxonomy still reads at a glance without the solid fill.
    style.push({
      selector: 'node[typeName]',
      style: {
        shape: 'round-rectangle',
        'background-image': (ele) => iconFor(ele) ?? 'none',
        // `contain` keeps the glyph inside the node at every zoom level, as long
        // as the SVG itself declares an intrinsic size (see icons.js).
        'background-fit': 'contain',
        'background-image-containment': 'inside',
        'background-clip': 'node',
        'background-color': (ele) => (iconFor(ele) ? '#fff' : nodeColor(ele)),
        'border-width': (ele) => (iconFor(ele) ? 1 : 0),
        'border-color': (ele) => nodeColor(ele),
      },
    });
  }

  // The label goes *inside* the box, in the gutter `padding` reserves for it.
  //
  // `top-inside`/`left-inside` are not cosmetic variants of `top`/`left`: the
  // plain ones anchor the label at `y1 - padding` / `x1 - padding` and lay its box
  // out away from the node, so a container's label — 200px wide, opaque, bordered —
  // was painted above and to the left of the container, over whatever was there.
  // Nothing accounts for a parent's own label (cytoscape derives a compound's box
  // from its children; ELK is never told the parent's size at all), so that
  // overlap could not be laid out around — it had to stop happening.
  //
  // The margins are then what is left of the label's offsets once that anchor has
  // been walked back to the container's border — *two* paddings, not one. The
  // renderer measures the anchor from `node.width()/height()`, which for a compound
  // is the children's bounding box, while the box it draws is that plus a padding on
  // each side: so `left-inside` lands a padding inside the children, right next to
  // the first one, and only `2 × padding` back is the border itself.
  //
  // The label therefore starts at (containerLabelOffsetX, CONTAINER_INSET) from the
  // container's top-left corner.
  //
  // The padding walked back through is the side gutter, not the label band: the
  // band is node *height*, so the `-inside` anchor already sits at the top of it
  // and only the gutter separates that from the border.
  const fromOuterEdge = (offset) => offset - 2 * sideGutter;

  style.push({
    selector: 'node[isContainer]',
    style: {
      shape: 'roundrectangle',
      'background-opacity': 0.15,
      'border-width': 2,
      'border-color': '#495057',
      'text-valign': 'top-inside',
      'text-halign': 'left-inside',
      'text-margin-x': fromOuterEdge(containerLabelOffsetX(prefs)),
      'text-margin-y': fromOuterEdge(CONTAINER_INSET),
      // Wrapped, not ellipsized: a container's label is the id, the label and the
      // class on three lines, and cytoscape's `text-wrap: ellipsis` measures the
      // whole thing as one line and truncates it to one. (There is no
      // `text-overflow` property — the one that used to be set here was ignored.)
      'text-wrap': 'wrap',
      'text-max-width': CONTAINER_LABEL_MAX_WIDTH,
      'text-background-color': '#f8f9fa',
      'text-background-opacity': 1,
      'text-background-padding': 4,
      'text-background-shape': 'rectangle',
      'text-border-color': '#495057',
      'text-border-width': 1,
      'text-border-opacity': 1,
      'text-border-style': 'solid',
      // A single number, not a CSS-style shorthand: cytoscape's `padding` is one
      // `sizeMaybePercent`, so `'42px 20px 20px 20px'` failed to parse and the
      // property silently fell back to its default of 0 — containers hugged their
      // children exactly and every gap ELK had reserved was given away.
      padding: sideGutter,
      // Where the label band comes from. `min-height` itself is a per-container
      // bypass written by graphPane.js, since it depends on the children's
      // measured height; these two say that whatever surplus it asks for goes
      // above the children rather than being split around them.
      'min-height-bias-top': '100%',
      'min-height-bias-bottom': '0%',
    },
  });

  if (iconMode && containerIcon) {
    // A container's box is its children's bounding box, so `contain` would blow
    // the icon up to fill it: it is pinned at a fixed size in the top-left
    // corner instead, immediately left of the label.
    //
    // Every length carries an explicit `px`: cytoscape reads a bare
    // `background-position-*` as a *percentage* of the node, which would have
    // moved the icon with the container's size instead of pinning it.
    style.push({
      selector: 'node[isContainer][typeName]',
      style: {
        'background-image': (ele) => iconFor(ele) ?? 'none',
        'background-fit': 'none',
        'background-width': `${containerIcon}px`,
        'background-height': `${containerIcon}px`,
        'background-position-x': `${CONTAINER_INSET}px`,
        'background-position-y': `${CONTAINER_INSET}px`,
        'background-offset-x': 0,
        'background-offset-y': 0,
        'background-image-opacity': 1,
        'background-clip': 'none',
      },
    });
  }

  // After both icon rules, which it repeats as its first layer.
  if (prefs.productLogos && logoUris.size) style.push(productLogoRule(prefs, iconFor, logoUris));

  // A folded container stands for a whole subtree, and is drawn as a stack of
  // things rather than one: `ghost` puts an offset translucent copy of the node
  // behind it, and the clipped corners give it a silhouette that neither node
  // style's leaf has — an ellipse in colour mode, a round-rectangle in icon mode.
  //
  // It keeps its category colour and its D3FEND icon (the leaf rule's, which this
  // one deliberately does not override), since the node's class is still true of
  // it. How much it hides is on its label, from toCytoscape.js.
  //
  // Pushed after the container rules, as cytoscape takes each property from the
  // last rule that sets it.
  style.push({
    selector: 'node[folded]',
    style: {
      shape: 'cut-rectangle',
      width: Math.round(prefs.nodeSize * 1.4),
      height: Math.round(prefs.nodeSize * 1.4),
      ghost: 'yes',
      'ghost-offset-x': FOLD_GHOST_OFFSET,
      'ghost-offset-y': FOLD_GHOST_OFFSET,
      'ghost-opacity': 0.35,
      'border-width': 1,
      'border-color': (ele) => nodeColor(ele),
      'border-opacity': 1,
    },
  });

  // While directional flow focus is active, non-matching nodes are dimmed rather
  // than hidden so the graph stays legible as context.
  //
  // Dimmed hard. Everything the walk reaches is at full opacity, so this is the
  // only side of that contrast there is to set, and at 0.45 there was not enough
  // of one: on a diagram whose components have both inbound and outbound
  // relations the unreached set is a minority of the drawing, and a faint
  // majority is what makes the flow stand out of it.
  style.push({
    selector: 'node.path-focus-dim',
    style: {
      opacity: 0.2,
      'text-opacity': 0.3,
    },
  });

  style.push({
    selector: 'node.path-focus-node',
    style: {
      opacity: 1,
      'text-opacity': 1,
      'border-color': PATH_FOCUS_NODE_COLOR,
      'border-width': 2,
      'border-opacity': 1,
    },
  });

  // How far along the flow, said in the node's opacity and in its border's
  // strength. The reachable set alone is two-tone — reachable or not — which leaves
  // the order of the hops to be reassembled by eye
  // (docs/adr/00032-improve-flow-discovery.md).
  //
  // After `path-focus-node`, which sets all three of these at full strength:
  // cytoscape takes each property from the last rule that sets it.
  for (const [band, opacity, borderOpacity, borderWidth] of PATH_FOCUS_NODE_DEPTH) {
    style.push({
      selector: `node.${pathFocusDepthClass(band)}`,
      style: { opacity, 'border-opacity': borderOpacity, 'border-width': borderWidth },
    });
  }

  // A node the find bar matched, and the one it landed on
  // (docs/adr/0042-find-and-focus-node.md). The dimming of everything else is
  // `path-focus-dim` above, reused: "these are the elements in play" is one
  // thing to tell a reader, however the set was arrived at.
  //
  // Amber because it is the highlighter colour, which is precisely the metaphor,
  // and because every nearer colour is spoken for — the path-focus teals, the
  // offensive red, the selection red, the location pink. A hit is not a
  // selection and must not be mistaken for one: only the landed-on node becomes
  // the selection, and it says so in red on top of this.
  style.push({
    selector: `node.${SEARCH_HIT_CLASS}`,
    style: {
      opacity: 1,
      'text-opacity': 1,
      'border-color': SEARCH_COLOR,
      'border-width': 2,
      'border-opacity': 1,
    },
  });

  // Where the search just landed, for the two seconds viz/graphPane.js leaves it
  // on. The viewport having moved is not by itself a signal when the eye was
  // elsewhere a moment ago — the same job the editor's reveal flash does.
  style.push({
    selector: `node.${SEARCH_FOCUS_CLASS}`,
    style: {
      opacity: 1,
      'text-opacity': 1,
      'underlay-color': SEARCH_COLOR,
      'underlay-opacity': 0.35,
      'underlay-padding': 10,
    },
  });

  // Selection, last of the node rules so it wins.
  //
  // Cytoscape keeps its own default stylesheet and appends ours, and its default
  // `:selected` rule only sets `background-color` — which our unconditional `node`
  // rule overrides, so selecting a node used to change nothing at all on screen.
  // This says it with the border instead, leaving `background-color` alone so the
  // category colour and the D3FEND icon survive being selected.
  style.push({
    selector: 'node:selected',
    style: {
      // Thin on purpose: the colour carries the message, and a heavy ring on a
      // small leaf swallows the node it is marking.
      'border-width': 2,
      'border-color': SELECTION_COLOR,
      'border-opacity': 1,
    },
  });

  style.push({
    selector: 'edge',
    style: {
      // Dropping the mapping rather than blanking it: cytoscape then skips the
      // label pass entirely, which is what makes a dense graph readable.
      ...(prefs.edgeLabels ? { label: (ele) => drawnEdgeLabel(ele.data(), prefs) } : {}),
      // Cytoscape ignores newlines unless the text wraps, and `drawnEdgeLabel`
      // breaks a long predicate name at its hyphens. Harmless in `full` mode: with
      // no newline in the label and the default 9999px `text-max-width`, there is
      // nothing to wrap on.
      'text-wrap': 'wrap',
      color: '#212529',
      // How a link is routed, straight from the preference (viz/graphPrefs.js).
      //
      // `taxi-direction` is left at cytoscape's `auto`, which reads the axis off the
      // endpoints' relative positions. Pinning it to `horizontal` to match
      // `elk.direction: 'RIGHT'` (viz/layouts.js) would be wrong the moment the rotate
      // buttons turn the drawing a quarter turn, and rotation is a view control, not a
      // relayout. `taxi-radius` and `segment-radii` likewise keep cytoscape's 15: they
      // are a corner size in pixels, and deriving them from `nodeSpacing` would make
      // the spacing slider mean two things.
      'curve-style': prefs.edgeStyle,
      // An open head, which is what a link that neither reads nor changes its
      // ends is left with (docs/adr/0033-link-terminators-by-effect.md): it
      // states a direction and claims nothing about either end. Topology,
      // control flow and the tactical verbs all draw this.
      'target-arrow-shape': 'vee',
      width: 1.5,
      'font-size': Math.max(6, prefs.fontSize - 2),
      'line-color': '#adb5bd',
      'target-arrow-color': '#adb5bd',
      // Set unconditionally, so that the rules below only ever have to say
      // *whether* there is a head at the source end, never what colour it is.
      'source-arrow-color': '#adb5bd',
      'text-rotation': 'autorotate',
      'text-background-color': '#f8f9fa',
      'text-background-opacity': 1,
      'text-background-padding': '2',
    },
  });

  // A routed link (docs/adr/0047-node-placement-and-link-routing.md). The route is
  // computed from the boxes as drawn and re-computed whenever they move
  // (viz/linkRoutes.js, viz/graphPane.js), so this rule applies to a link exactly as
  // long as it is routed, whichever layout drew it.
  //
  // A link with a clear path never gets the keys, so `[segmentWeights]` leaves it to
  // the base rule above and its preference: cytoscape's `[attr]` is an existence test.
  //
  // The two ends are given as points on a side of each node, offsets from its
  // position, and the bends are measured against the line between them —
  // `edge-distances: endpoints` is what makes cytoscape read them that way. With any
  // other value the weights are taken from a different line than linkRoutes.js
  // projected them on, and every leg leaves its right angle.
  style.push({
    selector: 'edge[segmentWeights]',
    style: {
      'curve-style': 'round-segments',
      'edge-distances': 'endpoints',
      'source-endpoint': (ele) => endpointOffset(ele.data('sourceEndpoint')),
      'target-endpoint': (ele) => endpointOffset(ele.data('targetEndpoint')),
      'segment-weights': (ele) => ele.data('segmentWeights'),
      'segment-distances': (ele) => ele.data('segmentDistances'),
    },
  });

  // A relation asserted both ways between the same pair is one link with a head at
  // each end (viz/toCytoscape.js), not two arrows facing each other. Only the shape
  // is set here: the colour is the base rule's, so a two-way link of any kind is
  // coloured by the kind rules below exactly as a one-way one is.
  style.push({
    selector: 'edge[bidirectional]',
    style: {
      'source-arrow-shape': 'vee',
    },
  });

  // What the link does to the artifact on each of its ends — a second axis over
  // the link kinds, since a writing relation can be a data flow (`d3f:writes`)
  // or a tactical verb (`d3f:deletes`) and the buckets cannot say which
  // (docs/adr/0033-link-terminators-by-effect.md).
  //
  // Arrow *shape* is what says it, because it is the one channel an edge was not
  // already spending: the base rule set one constant head and the rule above set
  // the second. So a writing link keeps its kind's colour, its fold's dashes and
  // its focus halo, and says this as well.
  //
  // Three silhouettes, one per state, rather than three variations on one:
  //   - `circle` — the end is read or consumed. Not an arrow at all, which is
  //     the point: nothing about it changes.
  //   - `triangle` — the end is written, added to or modified. Solid and
  //     pointed, and the heaviest of the three, because it is the one a reader
  //     is usually looking for.
  //   - `vee` — the base rule's, for a link that does neither.
  //
  // The shape sits on the end it is true of, so an inverse predicate marks the
  // *source*: `A d3f:accessed-by B` reads A, and drawing a circle at B would say
  // the opposite of the triple. A shape at one end with a `vee` at the other is
  // therefore a one-way link whose near end is affected — told from a two-way
  // link, which carries the same shape at both ends.
  //
  // Pushed after the two rules above so these win the shapes they set, and
  // before the colour rules below, which they have nothing to do with. The
  // source rules must follow `edge[bidirectional]` for the same reason.
  style.push({
    selector: 'edge[targetEffect="reading"]',
    style: {
      'target-arrow-shape': 'circle',
    },
  });

  style.push({
    selector: 'edge[targetEffect="writing"]',
    style: {
      'target-arrow-shape': 'triangle',
    },
  });

  style.push({
    selector: 'edge[sourceEffect="reading"]',
    style: {
      'source-arrow-shape': 'circle',
    },
  });

  style.push({
    selector: 'edge[sourceEffect="writing"]',
    style: {
      'source-arrow-shape': 'triangle',
    },
  });

  // A reading link drawn as data flow (toCytoscape.js, `readsAsDataFlow`) runs from
  // the read end, which carries the circle, to the reader, which carries nothing:
  // `a o--reads-- b`.
  style.push({
    selector: 'edge[?readFlow]',
    style: {
      'target-arrow-shape': 'none',
    },
  });

  // The link kind rides on every edge from toCytoscape.js, so a tactical verb is
  // recognisable without reading its label — which the edge-label preference may
  // well have turned off. Two kinds are coloured and the rest keep the neutral grey:
  // the defensive action, and where a component sits. Both are things a reader looks
  // for before reading any label. Painting all six buckets is still more than anyone
  // can hold in their head, and the legend already names them.
  style.push({
    selector: 'edge[kind="tactical-verb"]',
    style: {
      'line-color': TACTICAL_VERB_COLOR,
      'target-arrow-color': TACTICAL_VERB_COLOR,
      'source-arrow-color': TACTICAL_VERB_COLOR,
    },
  });

  style.push({
    selector: 'edge[kind="location"]',
    style: {
      'line-color': LOCATION_COLOR,
      'target-arrow-color': LOCATION_COLOR,
      'source-arrow-color': LOCATION_COLOR,
    },
  });

  // A link inherited from inside a folded container is not a triple in the store,
  // and says so: dashed, and weighted by how many child links collapsed onto it.
  // Colour, arrow and predicate are left alone — the link's kind and direction are
  // still literally true of it, so they must read exactly as an asserted link's do.
  style.push({
    selector: 'edge[derived]',
    style: {
      'line-style': 'dashed',
      width: (ele) => derivedEdgeWidth(ele.data('foldedCount')),
    },
  });

  // A collapsed artifact path is not a triple in the store either, but it is not the
  // same non-triple a fold is: it stands for two links with two predicates rather
  // than for several links sharing one. Dotted where a fold is dashed, and after the
  // rule above so it wins the `line-style` both set. Colour and arrow are left alone
  // for the same reason: the direction it draws is the direction the data moves.
  style.push({
    selector: 'edge[collapsed]',
    style: {
      'line-style': 'dotted',
    },
  });

  style.push({
    selector: 'edge.path-focus-dim',
    style: {
      opacity: 0.08,
      'text-opacity': 0.1,
    },
  });

  style.push({
    selector: 'edge.path-focus-edge',
    style: {
      opacity: 1,
      'text-opacity': 1,
      'overlay-color': PATH_FOCUS_EDGE_COLOR,
      'overlay-opacity': 0.25,
      'overlay-padding': 3,
    },
  });

  // The same banding as the nodes, in the halo the edge says focus with. This is
  // the one that matters: the reader follows the arrows, so it is the arrows whose
  // highlight has to say how far along they are. The line, its colour and its dash
  // pattern are untouched — `tactical-verb`, `derived` and `collapsed` all say what
  // they say there.
  for (const [band, overlayOpacity, overlayPadding] of PATH_FOCUS_EDGE_DEPTH) {
    style.push({
      selector: `edge.${pathFocusDepthClass(band)}`,
      style: { 'overlay-opacity': overlayOpacity, 'overlay-padding': overlayPadding },
    });
  }

  // The links of the selected node: the same halo as a selected edge, in the same
  // colour, for the same reason — line colour, style, width and arrows are all
  // spoken for. No `opacity`, so nothing else on screen changes; `z-index` lifts
  // them over the unrelated links they cross.
  style.push({
    selector: `edge.${SELECTION_LINK_CLASS}`,
    style: {
      'overlay-color': SELECTION_COLOR,
      'overlay-opacity': 0.25,
      'overlay-padding': 4,
      'z-index': 10,
    },
  });

  // Selection, last of the edge rules so it wins — same reason as the node one.
  //
  // Said with an overlay (a translucent halo drawn behind the line) rather than by
  // recolouring it, which is the edge's version of the node keeping its background:
  // here four properties are already spoken for, and all four have to survive
  // being selected. `line-color` carries the link kind (tactical-verb green, ADR 7),
  // `line-style` says the link is derived from a fold, `width` says how many
  // child links it stands for (ADR 12), and the arrow *shapes* say what the link
  // does to each of its ends (ADR 33).
  style.push({
    selector: 'edge:selected',
    style: {
      'overlay-color': SELECTION_COLOR,
      'overlay-opacity': 0.25,
      // Wider than the line by enough to read as a halo around a 1.5px edge
      // without swallowing the neighbours of a dense one.
      'overlay-padding': 4,
    },
  });

  return style;
}

/**
 * Width of a derived edge: heavier the more child links it stands for, capped so
 * that folding a densely connected container draws an edge, not a slab.
 */
export function derivedEdgeWidth(foldedCount) {
  return 1.5 + Math.min(3, Math.max(0, (foldedCount ?? 1) - 1)) * 0.75;
}
