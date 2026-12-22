/**
 * The layout algorithms offered by the graph pane's dropdown, plus the pure
 * geometry behind its rotate buttons.
 *
 * Only algorithms bundled with cytoscape core or cytoscape-elk are listed, so
 * switching layouts never pulls in another dependency and works offline.
 * `hierarchical: true` marks the ones that honour compound (container) nodes;
 * the others flatten them, which is fine but worth knowing when a diagram uses
 * containers. None of them *guarantee* that a node stays out of a container that
 * does not hold it — the flat ones position children on a global grid with no
 * knowledge of their parent, and `cose` treats it as a repulsive force — so
 * viz/separateSiblings.js enforces that afterwards, whichever ran.
 *
 * Spacing is not baked in: `layoutOptions(id, prefs)` derives it from the view
 * preferences (viz/graphPrefs.js), so the "node spacing" slider means the same
 * thing whichever algorithm is running. Every entry is a pure function of its
 * arguments, so this module stays testable without a browser.
 */

import {
  DEFAULT_PREFS,
  containerLabelBand,
  containerLabelBandFor,
  containerSideGutter,
  drawnLabel,
  estimatedLabelLines,
} from './graphPrefs.js';

/** The spacing the sliders are calibrated against; ratios below are relative to it. */
const BASELINE_SPACING = DEFAULT_PREFS.nodeSpacing;

/**
 * The gutter one container reserves, as ELK's `ElkPadding` string.
 *
 * Unlike cytoscape, ELK really does take four numbers, and it has to be given the
 * four cytoscape draws or a neighbour is laid out inside the container's box. What
 * cytoscape draws is the side gutter on every side, plus — on top only — the label
 * band, which reaches the drawing as extra node height rather than as padding
 * (see the geometry note in graphPrefs.js).
 */
export function elkPaddingFor(prefs, lines) {
  const side = containerSideGutter(prefs);
  const top = side + containerLabelBandFor(prefs, lines);
  return `[top=${top},left=${side},bottom=${side},right=${side}]`;
}

/** The widest gutter any container can need, for the root graph's own margin. */
export function elkPadding(prefs) {
  const side = containerSideGutter(prefs);
  const top = side + containerLabelBand(prefs);
  return `[top=${top},left=${side},bottom=${side},right=${side}]`;
}

function elkSpacing(prefs) {
  const spacing = prefs.nodeSpacing;
  return {
    'elk.spacing.nodeNode': spacing,
    'elk.spacing.edgeEdge': Math.round(spacing / 3),
    'elk.spacing.edgeNode': Math.round(spacing / 3),
    // `layered` separates connected components by default, and then it is this
    // spacing — not nodeNode — that keeps an unrelated node away from a
    // container that shares no edge with it.
    'elk.spacing.componentComponent': spacing,
    // The root graph's own margin, not any container's: those are set per node
    // below. The worst case costs nothing here.
    'elk.padding': elkPadding(prefs),
  };
}

/**
 * Per-node ELK options: each container's own padding, matching what the
 * stylesheet draws around it.
 *
 * cytoscape-elk sets the options object on the root graph only, and ELK documents
 * inheritance for `hierarchyHandling` alone — so without this a nested container
 * falls back to ELK's default padding of 12 while cytoscape draws a much larger
 * gutter, and its children's box overflows it. It is doubly needed now that the
 * gutter differs per container: there is no one value the root could carry.
 */
function elkNodeOptions(prefs, view) {
  const { rootId, tiers } = view;
  return (node) => {
    const options = node.isParent()
      ? {
          'elk.padding': elkPaddingFor(
            prefs,
            estimatedLabelLines(drawnLabel(node.data(), prefs), prefs.fontSize),
          ),
        }
      : {};
    // The node the reading starts from, pinned to the leftmost layer
    // (docs/adr/0035-improve-flow-discovery.md). Merged rather than substituted:
    // a container can be the root too, and it still needs its padding. Only
    // `layered` has layers, and every other algorithm ignores the key.
    if (rootId && node.id() === rootId) {
      options['elk.layered.layering.layerConstraint'] = 'FIRST';
    }
    // Which tier the node was computed to be in (viz/tierLayers.js). Partitioning is what
    // states it: `elk.layered.layering.layerChoiceConstraint` reads like the right option
    // and is inert here, since ELK only evaluates it inside the interactive layout visitor
    // that cytoscape-elk never runs.
    //
    // Emitted for a container as well as for a leaf. A partitioned graph holding one
    // unpartitioned node is not partly partitioned: ELK puts that node where its edges
    // lead and moves its neighbours out of their tiers to suit
    // (app/test/elk-partitioning.test.js).
    const tier = tiers?.get(node.id());
    if (tier !== undefined) options['elk.partitioning.partition'] = tier;
    return Object.keys(options).length ? options : undefined;
  };
}

/**
 * Which edges ELK's greedy cycle breaker may not sacrifice.
 *
 * cytoscape-elk skips any edge this returns a non-nil value for, so an edge
 * that states an order survives a cycle formed with anything else: reversing
 * one to break a cycle would draw a sequence running backwards.
 *
 * Which links those are is a fact about the vocabulary, so it arrives on the
 * element as `sequence` (rdf/flowPolarity.js → rdf/graphModel.js →
 * viz/toCytoscape.js) rather than being looked up here. That is what keeps this
 * module pure geometry, and it is the same route `kind` and the effect keys
 * already take to the stylesheet.
 */
function sequencePriority(edge) {
  return edge.data('sequence') ? 1 : null;
}

function elkLayout(algorithm, extra = () => ({})) {
  return (prefs, view = {}) => ({
    name: 'elk',
    nodeDimensionsIncludeLabels: true,
    nodeLayoutOptions: elkNodeOptions(prefs, view),
    priority: sequencePriority,
    elk: {
      algorithm,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      ...elkSpacing(prefs),
      ...extra(prefs, view),
    },
  });
}

/**
 * The two root options a tiered drawing needs, or nothing at all when no tier was
 * computed — so every other layout, and `layered` without tiers, is laid out exactly as
 * before.
 *
 * `separateConnectedComponents: false` is not a preference. Restricting the layering input
 * to the flow links leaves a node like a standby replica in a component of its own, and
 * `layered` splits components *before* the partition preprocessor runs — so each component
 * would be given its own column 0 and the tiers would not line up across them.
 */
function partitioningOptions(view) {
  if (!view.tiers?.size) return {};
  return {
    'elk.partitioning.activate': true,
    'elk.separateConnectedComponents': false,
  };
}

/** Cytoscape's own layouts take a single multiplier instead of explicit gaps. */
function spacingFactor(prefs) {
  return prefs.nodeSpacing / BASELINE_SPACING;
}

export const LAYOUTS = [
  {
    id: 'elk-layered',
    label: 'ELK layered',
    hierarchical: true,
    options: elkLayout('layered', (prefs, view) => ({
      ...partitioningOptions(view),
      // ELK's own default for `layered`, so this changes no drawing. It is
      // written down because the flow orientation and the layer-0 root both
      // assume left-to-right, and a silent default is a poor thing for two
      // features to rest on. Rotation remains the general orientation control
      // (docs/adr/0013-graph-view-controls.md); this adds none.
      'elk.direction': 'RIGHT',
      'elk.layered.spacing.nodeNodeBetweenLayers': Math.round(prefs.nodeSpacing * 1.33),
      'elk.layered.spacing.edgeNodeBetweenLayers': Math.round(prefs.nodeSpacing * 0.66),
    })),
  },
  { id: 'elk-mrtree', label: 'ELK tree', hierarchical: true, options: elkLayout('mrtree') },
  { id: 'elk-stress', label: 'ELK stress', hierarchical: true, options: elkLayout('stress') },
  { id: 'elk-force', label: 'ELK force', hierarchical: true, options: elkLayout('force') },
  { id: 'elk-radial', label: 'ELK radial', hierarchical: true, options: elkLayout('radial') },
  {
    id: 'cose',
    label: 'Force (cose) - Data Flows',
    hierarchical: true,
    options: (prefs) => ({
      name: 'cose',
      nodeDimensionsIncludeLabels: true,
      animate: false,
      padding: 20,
      idealEdgeLength: prefs.nodeSpacing,
      nodeRepulsion: 400000 * spacingFactor(prefs),
    }),
  },
  {
    id: 'breadthfirst',
    label: 'Breadth-first',
    hierarchical: false,
    options: (prefs, view = {}) => ({
      name: 'breadthfirst',
      nodeDimensionsIncludeLabels: true,
      directed: true,
      // Where the walk starts (viz/tierLayers.js `layoutRoots`). Left off entirely when
      // there is nothing to say, since an empty list would read as "no roots at all"
      // rather than as "choose them yourself".
      ...(view.roots ? { roots: view.roots } : {}),
      // `maximal` — push each node below all of its incomers — is the obvious next thing
      // to try here and must not be: it warns and abandons the adjustment half-done on a
      // cycle, and `acyclic: true` removes the guard that stops it looping forever. A
      // diagram of services that call each other is routinely cyclic.
      spacingFactor: 1.2 * spacingFactor(prefs),
      padding: 20,
    }),
  },
  {
    id: 'concentric',
    label: 'Concentric',
    hierarchical: false,
    options: (prefs) => ({
      name: 'concentric',
      nodeDimensionsIncludeLabels: true,
      spacingFactor: spacingFactor(prefs),
      padding: 20,
    }),
  },
  {
    id: 'circle',
    label: 'Circle',
    hierarchical: false,
    options: (prefs) => ({
      name: 'circle',
      nodeDimensionsIncludeLabels: true,
      spacingFactor: spacingFactor(prefs),
      padding: 20,
    }),
  },
  {
    id: 'grid',
    label: 'Grid',
    hierarchical: false,
    options: (prefs) => ({
      name: 'grid',
      nodeDimensionsIncludeLabels: true,
      spacingFactor: spacingFactor(prefs),
      padding: 20,
    }),
  },
];

export const DEFAULT_LAYOUT_ID = 'elk-layered';

/**
 * Whether a layout can start the reading from a chosen node.
 *
 * `layered` pins it to the leftmost layer and `breadthfirst` walks out from it; the rest
 * silently ignore both the layer constraint and the roots, and silence is the wrong answer
 * to a keystroke, so the caller says so instead
 * (docs/adr/0035-improve-flow-discovery.md).
 */
export function supportsFlowRoot(id) {
  return id === 'elk-layered' || id === 'breadthfirst';
}

/**
 * Whether a layout can be told which tier each node belongs to.
 *
 * Partitioning is a `layered` feature, and the caller needs to know before it walks the
 * graph — the walk is wasted otherwise, and the edge filter that goes with it would hide
 * links from a layout that was never going to honour the tiers anyway.
 */
export function supportsTierLayering(id) {
  return id === 'elk-layered';
}

/**
 * Whether a layout routes the links as well as placing the nodes, so the links can be
 * drawn along its routes (viz/linkRoutes.js `fitLayoutRoute`). Only ELK
 * layered draws orthogonal edge sections; the other ELK algorithms draw straight
 * ones and the cytoscape layouts none.
 */
export function supportsLayoutRoutes(id) {
  return id === 'elk-layered';
}

/**
 * Centres a node's box on the coordinate the layout produced for it.
 *
 * Every layout here runs with `nodeDimensionsIncludeLabels`, so what each one
 * reserves room for is the node's *label-inclusive* box, centred on the position
 * it hands back — an ELK slot, a grid cell, a point on a cose ring. But cytoscape
 * reads that position as the node's own centre, and a leaf draws its label
 * underneath itself, so the box actually drawn there is *not* centred on it: it
 * overflows downwards by half the label and leaves the same slack above. That is
 * why gaps a layout had reserved came out smaller on screen, and why a container —
 * whose box cytoscape derives from its children's label-inclusive boxes — grew past
 * the room kept clear around it.
 *
 * Moving the node up by half its label puts the box back where the layout meant
 * it. Cytoscape applies this to every non-parent node, which is exactly the set
 * any layout positions.
 */
export function labelAnchorTransform(node, position) {
  const reserved = node.layoutDimensions({ nodeDimensionsIncludeLabels: true });
  // Horizontally a leaf's label is centred on it, so only the vertical extent
  // disagrees. A row of product logos above the node (`bounds-expansion`, ADR
  // 0052) is part of the reserved box too, so the node sits that much lower.
  return { x: position.x, y: position.y + node.outerHeight() / 2 - reserved.h / 2 + topExpansion(node) };
}

/** The top entry of a node's `bounds-expansion`, 0 when unstyled. */
function topExpansion(node) {
  const values = node.pstyle?.('bounds-expansion')?.pfValue;
  return Array.isArray(values) ? (values[0] ?? 0) : 0;
}

function layoutEntry(id) {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS.find((l) => l.id === DEFAULT_LAYOUT_ID);
}

/**
 * Cytoscape layout options for a dropdown id, falling back to the default.
 *
 * `view` carries what the *drawing* asks of the layout rather than what the
 * preferences do: `rootId` is the node the reading starts from
 * (docs/adr/0035-improve-flow-discovery.md). Only the ELK entries read it; the
 * cytoscape-native ones take their single spacing multiplier and ignore it,
 * which is why it is passed to `options` rather than merged in here.
 */
export function layoutOptions(id, prefs = DEFAULT_PREFS, view = {}) {
  // Applied here rather than per entry: it corrects how cytoscape reads any
  // layout's output, so no entry may be without it.
  return { ...layoutEntry(id).options(prefs, view), transform: labelAnchorTransform };
}

/** Normalizes any integer number of quarter turns to 0..3. */
export function normalizeSteps(steps) {
  return ((steps % 4) + 4) % 4;
}

/**
 * Columns and rows for `count` drawings in the split view: as square as it gets,
 * filled row by row (docs/adr/0046-split-view-by-graph.md).
 */
export function gridShape(count) {
  const cols = Math.max(1, Math.ceil(Math.sqrt(count)));
  return { cols, rows: Math.max(1, Math.ceil(count / cols)) };
}

/**
 * Rotates `point` around `center` by `steps` quarter turns clockwise on screen
 * (y grows downwards, so a clockwise quarter turn maps (dx, dy) to (-dy, dx)).
 */
export function rotatePoint(point, center, steps) {
  let dx = point.x - center.x;
  let dy = point.y - center.y;
  for (let i = normalizeSteps(steps); i > 0; i -= 1) {
    [dx, dy] = [-dy, dx];
  }
  return { x: center.x + dx, y: center.y + dy };
}
