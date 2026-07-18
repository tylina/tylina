# Building and releasing Tylina

Tylina packages native `node-pty`, the Rust document-intelligence sidecar, and the pinned Tinymist LSP. Build each distributable on its target operating system; do not treat cross-compilation from one workstation as the release path.

## Local builds

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm package
```

`pnpm package` builds the current platform. The explicit variants are `package:mac`, `package:win`, and `package:linux`; `package:dir` produces an unpacked application for a faster local smoke check. Artifacts are written to `release/`.

Before Electron Builder runs, `prepare:desktop-runtime` builds the release sidecar and the Tinymist LSP fixed in `crates/tylina-tinymist/Cargo.toml`, then stages both native binaries under Electron resources. A packaged app must never require Cargo or a `local/` checkout.

## CI and tagged releases

`.github/workflows/ci.yml` runs TypeScript tests/typechecking, the complete Rust sidecar suite, and real Tinymist LSP smoke tests on pushes and pull requests.

`.github/workflows/release.yml` runs native builds for every 64-bit desktop architecture supported by Tylina:

| System | Architecture | GitHub runner | Artifacts |
| --- | --- | --- | --- |
| macOS | arm64 | `macos-15` | DMG, ZIP |
| macOS | x64 | `macos-15-intel` | DMG, ZIP |
| Windows | arm64 | `windows-11-arm` | NSIS installer |
| Windows | x64 | `windows-latest` | NSIS installer |
| Linux | arm64 | `ubuntu-22.04-arm` | AppImage, DEB |
| Linux | x64 | `ubuntu-22.04` | AppImage, DEB |

The matrix follows Tinymist's multi-architecture release layout, but only includes architectures for which Electron, the Rust sidecar, the Tinymist LSP, and `node-pty` can all be built natively on GitHub-hosted runners. ARM32 has no hosted native runner and is leaving Electron's supported binary set; musl, RISC-V, and LoongArch do not have a complete official Electron runtime and native-dependency toolchain.

A tag must exactly match the desktop package version, for example package version `0.1.0` is released by tag `v0.1.0`. The tag's commit must be part of `main`; a tag created from another branch is rejected before any native build starts. Push the tag to publish automatically, or run the Release workflow manually with an existing tag to rebuild it. A successful run publishes all installers and `SHA256SUMS.txt` in one GitHub release. Re-running the workflow for an existing release replaces its assets.

CI and release jobs cache the pnpm store, Cargo registry/git sources and build output, Electron archives, and electron-builder toolsets. `node_modules` is rebuilt from the cached pnpm store so native dependencies such as `node-pty` always match the runner operating system, architecture, and Electron ABI.

Unsigned builds work without repository secrets. Signed releases can provide `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `WIN_CSC_LINK`, and `WIN_CSC_KEY_PASSWORD` as Actions secrets. Signing and notarization still require the corresponding Apple or Windows credentials.
