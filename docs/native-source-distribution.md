# Native runtime sources and rebuilding

Tylina's own source remains MIT. The two native binaries may include third-party
code under other licenses. The inventory under each binary's `licenses/`
directory identifies the original licenses, exact pinned revisions and Cargo
registry checksums. These terms continue to apply; the MIT declaration for
Tylina is not a replacement for them.

To collect all native Cargo application and dependency sources from an exact
release commit (Python 3.12+, Rust/Cargo, Git, disk space for two vendored graphs):

```sh
git submodule update --init vendor/tinymist
python3 scripts/native-source-provision.py collect . ../native-source
python3 ../native-source/native-source-provision.py verify ../native-source
```

Verify the core and Tinymist commits, lock SHA-256 hashes, recorded collector Rust/Cargo
versions and build profile in `source-manifest.json` against the release.
The collected directory includes committed application and pinned Tinymist
sources, all Cargo registry/Git packages from the two complete independent
locks, with the original source notices, and relocatable Cargo source-replacement
configuration. The verifier checks all vendored file checksums and offline locked
resolution. It does not certify all generated assets or system SDKs.

## Rebuild from the extracted source directory

Install the target's normal Rust linker and platform development SDK; use the
Rust/Cargo version used by the target binary producer when known. The manifest
records the **collection/verification** toolchain; it does not assert a separate
runner or cached binary used the same compiler. Rustup can install the toolchain
before disconnecting from the network. On Windows use the MSVC target and matching Visual
Studio C++ build tools. Run the verifier at the extraction location to generate
the two absolute-path Cargo configuration files. Use the recorded release
environment variables (PowerShell: `$env:NAME='value'`, POSIX: `export NAME=value`):

```sh
export CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1
export CARGO_PROFILE_RELEASE_LTO=thin
export CARGO_PROFILE_RELEASE_PANIC=abort
export CARGO_PROFILE_RELEASE_STRIP=symbols
```

From the source bundle, using absolute paths for the generated configs:

```sh
# At <bundle>/tylina:
cargo --config <bundle>/tylina-cargo-config.toml build --locked --offline --release -p tylina-tinymist
# At <bundle>/tylina/vendor/tinymist:
cargo --config <bundle>/tinymist-cargo-config.toml install --locked --offline --path crates/tinymist-cli --root <output-directory> tinymist-cli
```

The first executable is in `tylina/target/release`, the second in the selected
output directory's `bin`. Names have the `.exe` suffix on Windows. To test a
replacement executable, point a disposable development session at the rebuilt
runtime or stage the locally rebuilt binaries in a local package using the
normal Tylina packaging instructions. This does not require accepting restrictions
on debugging a modified library; do not overwrite the installed production app.

For modifying LGPL-covered `ansi_colours`, use a copy of the exact
`cargo-vendor/tinymist/ansi_colours-1.2.3` directory as a local path patch for
`ansi_colours` in the copy of Tinymist's Cargo workspace. Keep the original
vendor/lock intact, and retain the modified library's license and notices.
Add `ansi_colours = { path = "/absolute/path/to/modified-ansi_colours" }`
to the workspace's existing `[patch.crates-io]` table. Resolve the modified
workspace with the same source replacement configuration and
`cargo update --offline -p ansi_colours`; then build/install it using the commands
above, now against the modified lock. This is a source-level relink/rebuild
procedure, not an instruction to modify the official binary, or a claim that
local compilation recreates byte-identical signatures/installer bytes.

The source collection is intentionally separate from the earlier bounded
source-review kit and does not automatically clear release auditing. The
pinned upstream source/license notices and all terms on LGPL, EUPL, MPL and
other components are preserved. For the actual released runtime also preserve
the built binary hashes, corresponding source delivery location, applicable
third-party asset/data notices, and make the materials available alongside
the binary (or by an adequate source offer). Confirm the actual distribution
terms of generated preview HTML/WASM and any separate assets; their presence as
vendored crate files alone does not establish their preferred editable source.

## Generated preview source materials

The native Tinymist crate embeds generated browser HTML and matching renderer
WASM. The bundle also includes immutable upstream source snapshots for the
preview frontend, renderer and five runtime npm packages pinned by the
frontend's Yarn lock, their original package archives, the renderer's complete
independent locked Cargo vendor graph, and a conservative all-locked source
notice inventory. The verification checks the generated HTML/localization
hashes, the exact published renderer WASM embedded in the HTML, npm archive
integrities, and offline renderer Cargo resolution. This is source provenance
and material delivery, not proof of identical output from a fresh wasm-pack or
frontend build. The renderer package's upstream build scripts and frontend
Yarn lock identify rebuild inputs; the associated source licenses retain their
own terms.
