# 49. Strip the first Font Awesome icon from labels

Date: 2026-12-22

## Status

Accepted

## Context

Mermaid labels can carry Font Awesome icons, for example
`web[fa:fa-network-wired Web d3f:Server]`. The mermaid preview renders them.
The d3sign graph view draws its own D3FEND-based icons, so the `fa:fa-…` text
appears as noise in the d3sign node label.

## Decision

`extractLabelTokens()` in `app/src/parser/nodeParser.js` removes the first
`fa:fa-x` token of each node label, `@{label: …}` attribute, subgraph title and
template label. Further icons in the same label stay. The rule is the
`FA_ICON_RE` constant; it has no `g` flag, so `String.replace` removes one match.

Edge labels are unaffected: they carry a predicate, not displayed text.

## Consequences

- A label that uses one leading icon reads as plain text in d3sign.
- A label with several icons keeps all but the first.
- To strip every icon, add the `g` flag to `FA_ICON_RE` and update the test in
  `app/test/parser.test.js`.
