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

## Remaining decisions after the routine notice audit

The 15 review-required packages are no longer usefully addressed by copying
more generic license texts. The following checks establish provenance or
identify product choices, but do not clear a distribution review item.

### Upstream notice and metadata decisions

| Locked package | Exact evidence / remaining action |
| --- | --- |
| cmarker-typst 0.0.0 | The [pinned root LICENSE](https://github.com/SabrinaJewson/cmarker.typ/blob/9a977a59aa02f142deaa85bf71afc51009e9287c/LICENSE) is already preserved. GitHub's [license API at that ref](https://api.github.com/repos/SabrinaJewson/cmarker.typ/license?ref=9a977a59aa02f142deaa85bf71afc51009e9287c) identifies MIT and blob `6be1b0d13c2daa5dbc528d178a066301cdc6da9b`. The Cargo manifest still has no declared license; confirm the exact crate's covered terms rather than rewriting its metadata. |
| dapts 0.0.6 | The pinned [crate manifest](https://github.com/Myriad-Dreamin/dapts/blob/60251a7ba899074fd9714ca162378894d79fc4a3/dapts/Cargo.toml) explicitly declares MIT. The same commit's [root LICENSE](https://github.com/Myriad-Dreamin/dapts/blob/60251a7ba899074fd9714ca162378894d79fc4a3/LICENSE) is Apache-2.0, introduced in the repository's initial commit. Seek upstream clarification or use a genuinely clarified release. |
| convert_case 0.4.0 | The [license-file addition](https://github.com/rutrum/convert-case/commit/f72ca63c9d579fbab22e361c76e39d31d1e86a2e) is two commits after the crate's verified VCS ref, with intervening source/README changes. It is not identical-release evidence. Confirm applicability with upstream or upgrade through its dependent crate. |
| fxhash 0.2.1 | The [locked crate archive](https://static.crates.io/crates/fxhash/fxhash-0.2.1.crate) has a Rust Project Developers 2015 copyright header in `lib.rs` and Apache-2.0/MIT references. It has no VCS ref or full notice and no matching version tag was found. Preserve that attribution and recover the applicable original Rust license/copyright notices or use a reviewed dependency alternative. |
| glidesort 0.1.2 | Its [exact README](https://github.com/orlp/glidesort/blob/c4df9518ec23a424a867b3d50967f0aaafe3c0fd/README.md) states dual MIT/Apache-2.0 terms but the pinned tree has no full notice text. Confirm an applicable full notice. |
| rust_iso3166 0.1.14 | A [later explicit Apache LICENSE addition](https://github.com/rust-iso/rust_iso3166/commit/921afec5e0b26f03379ac1b8f10d446e2d02b47e) confirms upstream recognized the missing file. It is seven commits after the locked ref with code/manifest changes. Seek exact-release confirmation or upgrade via the dependent Typst crate. |
| rust_iso639 0.0.3 | The [later 0.1.0 release](https://github.com/rust-iso/rust_iso639/commit/8663698f4103d4ab162231daf37bbc452ae176ce) adds LICENSE alongside code and dependency changes, three commits after the locked ref. Do not substitute its notice for 0.0.3 without confirming applicability. |
| seahash 4.1.0 | The locked archive identifies [GitLab ref 94b632a](https://gitlab.redox-os.org/redox-os/seahash/-/tree/94b632aeac099031c373599313d5b5f0acbbaec0), but the source host was inaccessible during review. Recover the exact upstream notice or evaluate a reviewed dependency update; do not assume a mirror's license. |
| tinymist-assets 0.15.6-rc1 | The locked crate marks its VCS source dirty, but its `Cargo.toml.orig`, `src/lib.rs`, and `README.md` are byte-identical to the [published ref](https://github.com/Myriad-Dreamin/tinymist/tree/8232e3e8c7261b40181e497ad09ba4b52d0108e6/crates/tinymist-assets). The exact [root Apache LICENSE](https://github.com/Myriad-Dreamin/tinymist/blob/8232e3e8c7261b40181e497ad09ba4b52d0108e6/LICENSE) has SHA-256 `a9f29769fd3a7ee2976e6e161a93e16461fa305c088c4806242e50ec8ef86bce`, matching the already-preserved Tinymist license. The upstream [publish script](https://github.com/Myriad-Dreamin/tinymist/blob/8232e3e8c7261b40181e497ad09ba4b52d0108e6/scripts/publish.ps1) deliberately allows dirty generated files. The actual crate contains generated ~2 MB preview HTML and localization TOML; those files are not tracked at that Git ref. Reproduce/audit the exact generated assets and frontend dependency notices; do not treat the Apache root license as an asset audit. |
| tinymist-preview 0.15.6-rc1 | The [current pinned crate](https://github.com/OrangeX4/tinymist/blob/c507e9bc90c668bc53fb973bf011aee291630102/crates/typst-preview/Cargo.toml) explicitly declares MIT, names the original project, and includes a LICENSE path that is absent. The archived [original MIT license](https://github.com/Enter-tainer/typst-preview/blob/60a2350f7d0e0311eb5815ddac70ba22086d3695/LICENSE) is unchanged (blob `afcabe89e733a65d3a34635ff6a41a94d6727c0a`). [The 2024 merge](https://github.com/Myriad-Dreamin/tinymist/commit/bb9f30fcdfc788c524fc0a54a1c09f47c7d21aa0) explicitly retains MIT and is an ancestor of the current pinned fork. Recover the original notice for that code and confirm terms for subsequent contributions; the Apache ancestor alone does not resolve the current mixed-source question. |

The later-license records are useful evidence for upstream clarification,
not substitutes for exact-release notice text. The formal review gate
continues to retain every unresolved item.

### Capability choices and source/combined-work review

The current preview, SDK and desktop runtime share the native sidecar and
Tinymist CLI. Do not remove functionality merely to reduce a review count.

- **ANSI highlighting.** In the pinned
  [Tinymist library](https://github.com/OrangeX4/tinymist/blob/c507e9bc90c668bc53fb973bf011aee291630102/crates/tinymist/Cargo.toml)
  and [CLI manifests](https://github.com/OrangeX4/tinymist/blob/c507e9bc90c668bc53fb973bf011aee291630102/crates/tinymist-cli/Cargo.toml),
  `typst-ansi-hl` is an unconditional dependency. Targeted locked
  `cargo tree` confirms that `--no-default-features` still resolves it
  and its LGPL `ansi_colours` dependency. Its identified source use is
  the LSP `tinymist.exportAnsiHighlight` command, with no consumer found
  in Tylina's apps/packages. If the maintainers explicitly choose a smaller
  runtime instead of reviewing those EUPL/LGPL terms, a properly optional
  upstream feature could be evaluated. This would be a capability change,
  not a license change: preserve default behavior for users that need it,
  expose the reduced capability honestly, and test its exact locked graph.
- **Preview and DAP.** Tinymist's default CLI enables preview and DAP.
  A feature-selected graph without preview can omit `tinymist-preview`,
  but its current `no-content-hint` feature also activates it, and
  `dapts` remains unconditional even without DAP. A reduced build
  requires an explicit supported feature profile and compatibility tests,
  not just dropping default features. The generated HTML is only embedded
  by `tinymist-assets/typst-preview`; disabling that feature may narrow
  the asset review, but only after checking the actual binary/output.
- **Core MPL dependencies.** Target-filtered locked trees also show
  `option-ext` via `dirs` and Krilla/Krilla SVG via Typst PDF in the
  sidecar graph, not just the CLI. The exact Krilla notices identify
  adapted MPL resvg source. Removing the CLI does not remove their release
  review. The installed MCP preview's PDF export currently uses the
  Tinymist LSP export command, so a sidecar-only client would also lose
  that tested capability unless a separately verified export path is built.
  Keep the source archives, original notices and exact covered-source
  availability review for the existing distribution.

**Recommendation:** preserve current product capabilities; complete the
remaining upstream notice clarifications and actual source/combined-work
distribution review with the maintainers and qualified legal guidance.
Alternatively, if the maintainers explicitly choose a reduced runtime,
design a distinct supported capability profile first. Its native inventory
must use the same locked feature configuration as the build, not assume
the current conservative graph is an exact linked-object list. No license
expression should be changed to make a gate pass.

Once those decisions and source evidence are recorded, run the expanded
six-platform artifact-only candidate workflow once against the final
source/feature pins. Only then reassess publication. The private staged
macOS preview is a functional acceptance result, not grounds to ship the
current stable package while this review gate is incomplete.
