# Product logos

Logos drawn by the diagram view's *Product logos* option
([ADR 0052](../../../../../docs/adr/0052-product-logos-on-node-labels.md)).
One SVG per product, named `<id>.svg` after the `id` in
[products.json](../../products.json).

## Sources

- Files whose product has a `devicon` path come from
  [Devicon](https://github.com/devicons/devicon) at tag `v2.18.0`, fetched by
  [fetch-product-icons.mjs](../../../../scripts/fetch-product-icons.mjs).
  Devicon is under the MIT License, Copyright (c) 2015 konpa.
- `openshift.svg` and `squid.svg` are not in Devicon and are supplied by hand.

The logos are trademarks of their owners; they identify the product a node
runs and imply no endorsement.
