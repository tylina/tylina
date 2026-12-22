# Exact native source notice evidence

This directory records the review of **routine notice preservation**, not a
legal approval of the binaries. No dependency license has been changed.
The build does not fetch upstream files, guess a license or copy a generic
license text when the original is absent.

## Registry crates

`registry.json` matches the exact name, version, declared license,
repository and Cargo.lock SHA-256. The official cached crates.io archive was
hashed against that lock and its `.cargo_vcs_info.json` and
`Cargo.toml.orig` read from the archive. For clean GitHub-origin archives,
the exact Git commit tree was inspected. The original manifest Git blob
matches the upstream one byte-for-byte, except the six MiTeX manifests where
only CRLF versus LF differs. Each recovered license/NOTICE file is from that
exact tree and is stored unmodified by SHA-256; the Git blob SHA-1 is also
recorded. The upstream URL in the generated inventory links to its pinned
commit. The nested Git attributes preserve those bytes on every platform.

`confirmed-notice` means the recovered source notice is consistent with the
crate's own declared terms. It does not establish that all source,
copyright, asset, combined-work or other distribution obligations are met.
`ambiguous` and `unresolved` retain review flags. In particular:

- `dapts@0.0.6` declares MIT but its exact repository LICENSE is Apache-2.0;
  the Apache evidence is preserved, not substituted for its declared MIT.
- `krilla@0.8.2` previously had only an ICC asset notice; its upstream root
  MIT and Apache licenses and NOTICE are now recovered, as they are for
  `krilla-svg@0.8.1`. Both exact NOTICE files identify code adapted from
  MPL-licensed resvg. Review the affected source/distribution obligations.
- `convert_case@0.4.0`, `glidesort@0.1.2`, `rust_iso3166@0.1.14`, and
  `rust_iso639@0.0.3` have no standalone upstream notice at the verified
  crate commit. README license statements are evidence, not full text.
- `fxhash@0.2.1` lacks locked crate VCS metadata and no exact version tag
  was found; `seahash@4.1.0` identifies an upstream GitLab commit but the
  host could not be accessed; `tinymist-assets@0.15.6-rc1` marks its
  published source dirty in VCS metadata. Retain the existing flags.

## Corroborating evidence for unresolved crates

The following evidence does not remove the existing review flags. We downloaded
the official archives and matched their SHA-256 checksums to the candidate
Cargo.lock. None contains a standalone notice.

- **fxhash 0.2.1.** The locked registry archive's original manifest, library
  source, benchmark and README match the bytes at the
  [identified Android import](https://android.googlesource.com/platform/external/rust/crates/fxhash/+/9894bf9e4f2ab90f91ab39649f425d3c527e38fa/).
  [Android's later notice commit](https://android.googlesource.com/platform/external/rust/crates/fxhash/+/c49a8a5fee0eb3e95af3e792733aa782c047d3eb)
  is downstream Apache notice evidence, not a change to the crate's terms.
  The Rust-derived source notice has corroborating
  [historical Rust Project attribution](https://github.com/rust-lang/rust/blob/1.15.0/COPYRIGHT).
  The published fxhash archive still does not identify its VCS revision.
- **glidesort 0.1.2.** The archive identifies c4df9518ec23a424a867b3d50967f0aaafe3c0fd.
  Track the existing [upstream notice request](https://github.com/orlp/glidesort/issues/13),
  and verify that any notice recovered applies to the locked source.
- **seahash 4.1.0.** [Debian's original archive](https://deb.debian.org/debian/pool/main/r/rust-seahash/rust-seahash_4.1.0.orig.tar.gz)
  is byte-for-byte identical to the published, locked crate archive (SHA-256
  `1c107b6f4780854c8b126e228ea8869f4d7b71260f962fefb57b996b8959ba6b`).
  [Debian's version-specific copyright record](https://metadata.ftp-master.debian.org/changelogs/main/r/rust-seahash/rust-seahash_4.1.0-1_copyright)
  distinguishes the upstream source from Debian packaging and provides MIT
  text. Treat it as downstream attribution for the exact source, not as
  evidence of recovery from the GitLab revision named in the archive.

## Tinymist generated browser assets (unresolved)

The locked registry tinymist-assets 0.15.6-rc1 archive matches SHA-256
`8505c5ffb28397ca948a0317648b544c954aaf2f8a61ef424413a3a70354c620`.
It has nine files, no standalone notice, and identifies a dirty checkout at
[8232e3e8](https://github.com/Myriad-Dreamin/tinymist/tree/8232e3e8c7261b40181e497ad09ba4b52d0108e6).

- `src/typst-preview.html`: 2,046,840 bytes, SHA-256
  `f93f3fdd222375ad6bff70a4b349cdb866bbb58282994e6df138994057d7db6a`.
  It has one inline base64 WASM asset, whose decoded 1,278,260 bytes match
  the renderer npm archive's `pkg/typst_ts_renderer_bg.wasm` exactly
  (SHA-256 `b6947e0293db377ada7b8e74f8ac756552a248c8d86c85927df1eff58ecd3f62`).
- `src/tinymist-rt.toml`: 3,178 bytes, SHA-256
  `4d6b1e52fe099d9a9c3aee5a7da26999cdeb0035608132a70180fd1076e6ce12`.
  The generated localization source remains to be reviewed.

Verified renderer and typst.ts 0.8.0-rc3 and RxJS 7.8.2 tarballs against
the exact Tinymist Yarn lock integrities. The renderer and typst.ts registry
metadata identify [typst.ts e1974e56](https://github.com/Myriad-Dreamin/typst.ts/tree/e1974e566ba63dcf8ecdd6730cff25de26c7dbd2).
The renderer archive declares Apache-2.0 but contains no standalone notice.
The typst.ts package LICENSE matches the exact upstream root license bytes
(SHA-256 `06292ffcdd7d313747999255a8411e14933df33e24427a46d169cc5ff845227c`).
The renderer [build script](https://github.com/Myriad-Dreamin/typst.ts/blob/e1974e566ba63dcf8ecdd6730cff25de26c7dbd2/packages/renderer/package.json)
specifies wasm-pack target web, no default features, feature web. These
source and artifact links are established, but the WASM dependency graph,
the inlined JS module membership, the localization inputs, and their
distribution notices still require review. The Rust CLI's host-target Cargo
inventory is not a substitute for this browser-target source graph.

## Inherited notices

`inherited.json` records matching MIT/Apache crate declarations or explicit
workspace license inheritance, the exact pinned Git/workspace source and
normalized-LF manifest/notice SHA-256 values. The checked-out manifest and
notice were compared with their tracked Git blobs. The generator confirms
these bytes and the preserved ancestor notice before clearing the narrow
inherited-notice flag. Tylina's own first-party crate is matched by its
explicit MIT declaration and root MIT license, rather than pinning one
irrelevant packaging-only commit. Nested third-party asset notices are
preserved separately and do not stand in for the crate-level terms.

No inherited evidence is asserted for cmarker (missing Cargo metadata),
Tinymist Preview (MIT declaration versus Apache ancestor), or EUPL
`typst-ansi-hl`. MPL, LGPL and EUPL distribution reviews remain open.
