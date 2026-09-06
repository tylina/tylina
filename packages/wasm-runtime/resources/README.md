# Browser font assets

`fonts.json` pins supplementary, unmodified font files by source commit, byte length and SHA-256.
`scripts/prepare-web-runtime.mjs` additionally copies every OpenType font from the locked `typst-assets`
crate. It derives the selectable family, variant and Unicode coverage from the actual WASM compiler.
Font bytes are separate build assets; opening the catalog does not download the entire library.

- [Typst assets](https://github.com/typst/typst-assets): DejaVu Sans Mono, Libertinus Serif,
  New Computer Modern and New Computer Modern Math. Preserve the crate's `LICENSE` and `NOTICE`:
  the font licenses differ from the crate's code license. Internal PDF `.pfb` resources are not
  selectable Typst fonts and are not presented as such.
- [Noto CJK](https://github.com/notofonts/noto-cjk): Sans and Serif for JP, KR, SC, TC and HK,
  seven static weights each. Regular and Bold Sans collections also include all five Mono families.
  OTC files share regional glyph data and load only the selected weight; no font modification or
  name remapping is performed. The original SIL OFL 1.1 licenses accompany the assets.
- [IBM Plex](https://github.com/IBM/plex): Math, Mono, Sans (including Condensed variants), Serif,
  Sans Arabic, Devanagari, Hebrew, KR, Thai and Thai Looped, with every upstream static OTF variant
  in these packages. Preserve IBM's original SIL OFL 1.1 license and reserved-name notice.
  The catalog uses Typst's interpretation of each font's internal names, not filename-derived names.

These font licenses allow commercial document use; their notices and redistribution conditions
remain in the distributed application. Imported workspace fonts remain user-owned workspace resources.

To update sources, review the pinned revisions and licenses in `scripts/update-web-font-catalog.mjs`,
then run it. It verifies each download against the pinned Git blob before writing the SHA-256 manifest.
The normal runtime build only consumes that reviewed manifest; it never follows upstream branches.
Downloads are limited to four concurrent files and staged through unique temporary files.

The generated library currently contains 144 files and 210 real font faces (344,834,456 bytes total).
This is the distribution footprint, not the initial page download. `runtime.json` is compact JSON.
Workers register metadata first, request missing slots from Typst, verify downloaded bytes and retry
the compilation before publishing a preview. Cache Storage has a 256 MiB derived-data budget;
same-origin Web Locks avoid duplicate cold downloads across preview, LSP and source-tool Workers.
Cache denial does not prevent compilation. A failed download can be retried; font sample failures
also expose an explicit Retry button. Source input and durable workspace saves do not await downloads.

Validation:

```sh
pnpm test:wasm
pnpm test:wasm:browser
pnpm --filter @tylina/web exec playwright test fonts.pw.ts dependency-recovery.pw.ts
```

These cover real font metadata, collection sharing, actual Worker compilation, concurrent cold
downloads, cache reuse, failure recovery, sample retries, and durable imports. The reference project
`local/tyraria` was inspected for its hashed IndexedDB cache; its current resource loader eagerly
loads the font list. Its GPL source is not copied into these adapters.
