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
