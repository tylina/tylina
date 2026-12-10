# Native notice/source review gate

The runtime package carries two executables, the Tylina Typst sidecar and the
Tinymist CLI. Tylina's MIT first-party license and Tinymist's own Apache-2.0
license do not replace the terms of their dependencies.

## What the inventory proves

`native.mjs` invokes `cargo metadata --locked --filter-platform <rustc host>`
for each pinned Cargo workspace and walks reachable normal/build dependency
edges (not dev-only edges). It records both lockfile SHA-256 hashes, source
revisions, original Cargo license expressions, the exact registry archive
checksums or Git revisions, and which binaries' graphs include each package.
Workspace/git crate ancestors may provide notices; registry crates use their
own unpacked source. Available notice files are copied byte-for-byte and
deduplicated by SHA-256. The registry source archive is identified even if the
crate omitted a notice; README-only and inherited notices are explicitly
distinguished. There is no automatic relicensing or assumed generic notice.

This is a conservative source-resolution inventory, not an exact linked-object
inventory. Cargo feature unification can overinclude packages; native libraries,
embedded data, fonts and build outputs also require separate review.

`node integrations/npm-sdk/verify-native-notices.mjs` verifies the generated
inventory and notice bytes; the native smoke and SDK verifier call it.
`--release` rejects unreviewed entries and dirty Cargo source trees. It is wired
into the formal release workflow. Artifact-only builds may preserve and report
unresolved evidence without claiming release approval. Do not publish until
those items have been resolved by reviewing the exact upstream terms,
preserving missing notices or changing the dependency legitimately, documenting
applicable source distribution requirements, and updating this gate based on
that evidence.

## Current evidence (macOS arm64, pinned source 0.15.3-alpha.1)

The two locked graphs contained 555 and 549 records respectively, or 662
distinct source packages. The original inventory preserved 373 distinct notice files and flagged 85
packages. The subsequent [exact upstream notice audit](native-notice-overrides/README.md)
recovered version-specific license/NOTICE evidence for 30 routine registry
entries (including Krilla, whose only packaged notice covered an ICC asset),
preserved conflicting Dapts evidence, and documented the 7 unrecovered
registry notices. It also confirmed 44 inherited MIT/Apache notice
associations. The refreshed inventory preserves 383 distinct notice files
and leaves 15 packages requiring review. Other targets can differ; read
their own inventory. This reduces routine notice gaps only; no actual
source/combined-work distribution obligations have been approved.

The remaining macOS review items are:

- Missing/full-text or conflicting notice evidence: convert_case, dapts,
  fxhash, glidesort, rust_iso3166, rust_iso639, seahash, tinymist-assets.
- Inherited or metadata ambiguity: cmarker-typst, tinymist-preview,
  typst-ansi-hl.
- Source/combined-work review: ansi_colours, option-ext, typst-ansi-hl,
  krilla, krilla-svg (the last two have upstream notices identifying
  copied/adapted MPL-licensed resvg code). The categories overlap.

Notable packages confirmed by target-filtered `cargo tree --locked` as well
as metadata (not a legal conclusion about the final binaries):

- `cmarker-typst@0.0.0`: no Cargo license metadata. Its
  [exact pinned repository license](https://github.com/SabrinaJewson/cmarker.typ/blob/9a977a59aa02f142deaa85bf71afc51009e9287c/LICENSE)
  contains MIT-style copyright and permission language and is preserved as
  ancestor evidence. Confirm the crate's covered files before clearing.
- `option-ext@0.2.0`: MPL-2.0, in both graphs. Its
  [exact crate archive](https://static.crates.io/crates/option-ext/option-ext-0.2.0.crate)
  is locked by SHA-256 `04744f49eae99ab78e0d5c0b603ab218f515ea8cfe5a456d7629ad883a3b6e7d`,
  verified against the cached official crate. Its own license notice is preserved.
- `ansi_colours@1.2.3`: LGPL-3.0-or-later, in the CLI graph through
  `typst-ansi-hl`. Its [exact crate archive](https://static.crates.io/crates/ansi_colours/ansi_colours-1.2.3.crate)
  matches locked SHA-256 `14eec43e0298190790f41679fe69ef7a829d2a2ddd78c8c00339e84710e435fe`.
  Review applicable [LGPL combined-work/relinking terms](https://www.gnu.org/licenses/lgpl-3.0.html).
- `typst-ansi-hl@0.5.0`: EUPL-1.2 in the CLI graph, with
  [pinned source](https://github.com/Myriad-Dreamin/typst-ansi-hl/tree/3867cb7229ec6b3e3c8f5b1222af96f98bba9bff)
  and preserved repository license. Review the
  [official EUPL-1.2 terms](https://interoperable-europe.ec.europa.eu/collection/eupl/eupl-text-eupl-12).
- SDK `@resvg/resvg-wasm@2.6.2` has MPL-2.0 and its
  [exact npm gitHead source tree](https://github.com/yisibl/resvg-js/tree/9ca058462ac529120c8cc84ddcd6fef644cc5406)
  and license are documented in [SDK notice supplements](license-overrides/README.md).

The exact upstream source locations above were verified to exist. Under
[Mozilla's MPL-2.0 section 3.2](https://www.mozilla.org/en-US/MPL/2.0/) and
[official FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/), executable
distribution requires providing the covered source and informing recipients
how to obtain it. Preserving an upstream source link is important but does
not establish that the exact covered source used in the distribution,
including any covered changes, is available or that all applicable terms
are met. Review the actual compiled/bundled artifacts before publication.
No license expression has been changed or third-party code relicensed here.

## Candidate installation without publication

The artifact-only native workflow builds a single SDK tarball with its
verified notices, then each native platform runner compiles and packages its
runtime with its own notice inventory. Before upload, it clean-installs the
matching local SDK/native tarballs and a private staged MCP preview. This
exercises the installed bin, real note formula/citation rendering, validation,
text fallback, and PDF output. It does not change registry pins or publish.
The optional reference AppBridge interaction remains separately runnable on
platforms with Chromium; real graphical host acceptance is not implied.

For a local trusted pair:

```sh
cd integrations/mcp-app
npm ci
npm run test:packed-install -- /absolute/path/to/tylina-sdk.tgz /absolute/path/to/matching-native.tgz
```

Use artifacts from the same Rust/SDK source revisions, not an arbitrary
download. The test verifies local tarball integrity and notice bytes, but
success does not clear the formal release notice review gate.
