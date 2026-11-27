# 45. Draw reading links as data flow

Date: 2026-10-14

## Status

Accepted

Amends [ADR 0015](0015-graph-visualization-preferences.md) and
[ADR 0033](0033-link-terminators-by-effect.md).

Amended by [ADR 0047](0047-node-placement-and-link-routing.md) R-C9: the
preference now defaults to on, and control-flow links that read (`invokes`,
`queries`) are no longer flipped.

## Context

A reading predicate is drawn subject→object, with a circle on the end that is
read (ADR 0033):

```text
b d3f:reads a .   →   b ---reads---o a
b d3f:writes c .  →   b ---writes--> c
```

The reader sits upstream of what it reads. A reader who follows the data sees
`a` feeding `b`, and the drawing puts `a` downstream.

"Orient links along the flow" (`orientByFlow`) does not cover this. It follows
the request, so it keeps `reads` as written, and it relabels a flipped link with
an inverse name (`read-by`).

## Decision

Add a view preference, `readsAsDataFlow`, off by default. When it is on, every
link whose `effectRole.effect` is `reading` (rdf/predicateEffect.js) is drawn
from the read end to the reader:

```text
a o--reads-- b --writes--> c
```

- The label stays as written.
- The circle stays on the read end, which is now the source.
- The target carries no arrowhead (`edge[?readFlow]` in viz/graphStyle.js).
- `READING_FROM_SUBJECT` predicates (`accessed-by`, …) already run this way and
  are unchanged.
- For reading links, the preference overrides the `s` swap and `orientByFlow`.

The rule lives in viz/toCytoscape.js and reads the edge's `effectRole`, so the
view still names no predicate (ADR 0014). The RDF, flowPolarity.js and
predicateEffect.js are unchanged.

## Consequences

- Which links count as reading is decided by `READING_ONTO_OBJECT` and
  `READING_FROM_SUBJECT` in predicateEffect.js. Commenting a predicate out there
  (as `d3f:accesses` is today) also removes it from this view.
- A reading link loses its `s` swap while the preference is on.
- Like `orientByFlow`, it changes which elements exist, so toggling it rebuilds
  the drawing (viz/mountGraphView.js).
