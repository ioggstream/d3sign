# Product logos

Logos drawn by the *Product logos* view option
([ADR 0052](../../../../../docs/adr/0052-product-logos-on-node-labels.md)).
One SVG per product, named `<id>.svg` after the `id` in
[products.json](../../products.json).

## Sources

- Files whose product has a `devicon` path come from
  [Devicon](https://github.com/devicons/devicon) at tag `v2.18.0`, fetched by
  [fetch-product-icons.mjs](../../../../scripts/fetch-product-icons.mjs).
  Devicon is under the MIT License, Copyright (c) 2015 konpa.
- `openshift.svg`, `squid.svg` and `wildfly.svg` are not in Devicon and are
  supplied by hand. WildFly publishes no SVG logo on wildfly.org or in its site
  repository; a JBoss EAP node matches it too, since EAP is built from WildFly.

The logos are trademarks of their owners; they identify the product a node
runs and imply no endorsement.
