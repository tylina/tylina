# Preparing native distribution source evidence

This is an **internal review kit**, not a release asset, an assertion of
license compliance, or a complete corresponding-source bundle. Keep the
native notice release gate enabled. The source archive and the packaged
runtime must correspond to the same source revision and Cargo locks.

From a clean checkout of the candidate commit, initialize the pinned
Tinymist submodule and run:

```sh
git submodule update --init vendor/tinymist
python3 scripts/collect-native-review-sources.py . ../tylina-native-review
```

The script takes the version, registry checksum or exact Git revision from
both committed Cargo lockfiles. It retains the original crates.io archives
and validates their SHA-256, captures tracked Tylina/Tinymist and named
Git dependency sources at their exact commits, and writes a manifest of
archive hashes, source trees, locks and gitlinks not included in the
archives. It never modifies dependency declarations, approves notices or
posts artifacts. The review collection is a bounded subset of both locks;
it can include entries not selected for a particular target.

## Complete native Cargo source provision

The separate [native source distribution procedure](native-source-distribution.md)
collects both complete locked Cargo vendor graphs and the exact application
sources; release CI verifies the materials offline and includes the source
archive with the matching stable release. It separately records exact pinned license/attribution supplements and verifies
same-run source delivery before treating reviewed material gaps as supplied.
The original review flags remain visible in the inventory; unrecognized or
missing evidence still blocks publication. This is material verification, not
an assertion of legal clearance.

## Next steps toward corresponding-source distribution

- Preserve the exact original license and attribution evidence for the
  selected source records. The current [review ledger](../integrations/npm-sdk/NATIVE_NOTICE_REVIEW.md)
  distinguishes the remaining records. Never substitute a different
  version's license file or relicense a dependency. Check generated
  assets and third-party data separately.
- For a final candidate, collect the complete build inputs (not merely
  these selected review records) and the relevant submodules, native
  libraries, fonts and generated asset provenance. A reproducible source
  bundle or durable source offer needs review of the *actual* compiled
  artifacts. Check both Cargo lockfiles and target/feature selection.

- The native build entrypoint is `node scripts/prepare-native-runtime.mjs`.
  It builds the pinned Tinymist CLI with `cargo install --locked --path`
  and the Tylina native sidecar with `cargo build --locked --release`.
  See `scripts/runtime-build-profile.mjs` for the release profile.
  Preserve the exact toolchain, build scripts and runtime hashes from
  the final build. Test that recipients can rebuild and, where applicable,
  relink a modified library; source availability alone does not establish
  that the combined-work requirements of EUPL/LGPL have been met.
- Obtain an appropriate review of actual source-distribution and
  combined-work obligations before any public distribution. Neither this
  script nor its manifest changes the release review status.

## Candidate observations

At main `e8d6406de124284a1f93e0137c3405857994f9d5` and pinned Tinymist
`c507e9bc90c668bc53fb973bf011aee291630102`, the collector verified 17
distinct lock records across the 15 named review packages (one registry
and one Git source for `typst-ansi-hl`, and both a registry source and a
workspace source for `tinymist-assets`). This is a source-lock count,
not a count of linked libraries.

The exact locked `rust_iso3166` and `rust_iso639` READMEs identify
external data sources including Wikipedia and standards registries.
The latter archive's library source includes a literal Wikipedia
footnote marker in a language name. Review the data provenance and
required attribution separately from the Apache-2.0 declaration for
the Rust crate. Do not assume all data is licensed under the crate's
code license.

Upgrading Tinymist wholesale is not a shortcut for these review items:
the upstream v0.15.14 lock still references the same `dapts`, `fxhash`,
`glidesort`, `rust_iso3166`, `rust_iso639`, `seahash`,
`ansi_colours`, `option-ext`, `krilla`, `krilla-svg`, and the same
pinned `typst-ansi-hl` Git revision. An engine upgrade requires its own
compatibility tests; it does not qualify the existing distribution.
