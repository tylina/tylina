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

`.github/workflows/release.yml` runs native builds for macOS arm64, macOS x64, Windows x64, and Linux x64. A tag must exactly match the desktop package version, for example package version `0.1.0` is released by tag `v0.1.0`. The matrix produces DMG/ZIP, NSIS, AppImage, and DEB artifacts, then publishes them together in one GitHub release.

Unsigned builds work without repository secrets. Signed releases can provide `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, `WIN_CSC_LINK`, and `WIN_CSC_KEY_PASSWORD` as Actions secrets. Signing and notarization still require the corresponding Apple or Windows credentials.
