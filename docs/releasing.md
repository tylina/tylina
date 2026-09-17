# Building and releasing Tylina

Tylina packages native `node-pty`, the Rust document-intelligence sidecar, and the pinned Tinymist LSP. Build each distributable on its target operating system; do not treat cross-compilation from one workstation as the release path.

## Local builds

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm package
```

`pnpm package` builds the current platform. The explicit variants are `package:mac`, `package:win`, and `package:linux`; `package:dir` produces an unpacked application for a faster local smoke check. Artifacts are written to `release/`.

Before building, initialize dependencies with `git submodule update --init --recursive`.
`prepare:native-runtime` builds the release sidecar and LSP from the pinned `vendor/tinymist`
submodule, then stages both native binaries under `artifacts/native` for Desktop and npm packaging. A packaged app must never
require Cargo or a `local/` checkout. Commit and push submodule changes before updating the parent
repository pointer so clean CI checkouts can reproduce the build.

## Version preparation

The first formal release on the Typst/Tinymist 0.15 train is `0.15.0`. Prepare it with
`pnpm release:version 0.15.0`, then run `pnpm verify:version v0.15.0 --stable`. Root `package.json`
is the single version source. The command synchronizes Desktop, Web/WASM, SDK/CLI, Native, DSH,
the VS Code integration, package-manager metadata, and generated npm artifacts.

Font asset shards are versioned by their packaged content rather than the core release. Keep the existing exact
font dependency when font bytes, licenses, catalog and shard partition are unchanged; do not republish identical
font packages merely to match a core patch or prerelease.

Major/minor follow Typst/Tinymist. Each stable patch denotes a formal release that passed the complete
cross-platform matrix. After a stable release, ordinary development targets the next patch with
an `-alpha.1` suffix, then increments `alpha.N` until that patch is ready. Thus development after
`0.15.0` begins at `0.15.1-alpha.1`. Stable packages use npm's `latest` channel; prereleases use `alpha`.
DSH dependency pins and website download manifests keep identifying actual published artifacts;
update them after the corresponding packages and downloads exist.

## CI and tagged releases

Ordinary Web, integration, and documentation changes are verified locally. Reserve hosted builds for changes
that need cross-platform native binaries or a desktop release. The DSH repository keeps its Check workflow
manual; the public website retains automatic Pages deployment so verified site updates go live.

Automated CI is currently disabled to reserve hosted-runner usage for releases. Its workflow definition is retained
at `.github/disabled-workflows/ci.yml` and can be moved back to `.github/workflows/ci.yml` when automatic verification
is restored. Run the TypeScript checks, complete Rust sidecar suite, and real Tinymist LSP smoke tests locally before
releasing.

`.github/workflows/release.yml` runs native builds for every 64-bit desktop architecture supported by Tylina:

| System | Architecture | GitHub runner | Artifacts |
| --- | --- | --- | --- |
| macOS | arm64 | `macos-15` | DMG, ZIP |
| macOS | x64 | `macos-15-intel` | DMG, ZIP |
| Windows | arm64 | `windows-11-arm` | NSIS installer |
| Windows | x64 | `windows-latest` | NSIS installer |
| Linux | arm64 | `ubuntu-22.04-arm` | AppImage, DEB |
| Linux | x64 | `ubuntu-22.04` | AppImage, DEB |

Desktop builds typecheck production entrypoints with `apps/desktop/tsconfig.build.json` before
compiling native runtimes. The full `pnpm typecheck` command still checks tests; browser fixtures
require prepared WASM assets and are not prerequisites for producing a desktop installer.
The release workflow bundles Electron directly, then prepares and stages the native runtime once.
DSH and generated core npm packages follow the same release version as the core; font asset shards follow the
independent content version above.

Each native matrix job audits the installer, runtime, Skills, offline OCR and native-module payloads separately,
then runs packaged terminal and real-window MCP smoke tests against its bundled runtime before uploading installers.
The MCP check verifies external Agent authorization,
compilation, rendered images, editing, saving, revocation and Undo; Linux uses Xvfb.
The complete Agent interaction suite (`node benchmarks/electron/packaged-agent-smoke.mjs`) runs locally
before release. Platform-specific PTY, MCP/sidecar, runtime-path, installer and signature failures still
block the release on every supported target.

The matrix follows Tinymist's multi-architecture release layout, but only includes architectures for which Electron, the Rust sidecar, the Tinymist LSP, and `node-pty` can all be built natively on GitHub-hosted runners. ARM32 has no hosted native runner and is leaving Electron's supported binary set; musl, RISC-V, and LoongArch do not have a complete official Electron runtime and native-dependency toolchain.

A tag must exactly match the root package, all core workspace packages (Desktop, Web and shared modules),
and the sidecar crate version. Run `node scripts/verify-release-version.mjs` before packaging;
for example, version `0.15.0` is released by tag `v0.15.0`. The tag's commit must be part of `main`; a tag created
from another branch is rejected before any native build starts. Pushing a stable tag starts the full build-and-release workflow; prerelease tags do not trigger it. The workflow first publishes the source repository
Release, then mirrors the same installers and checksums to the public
`tylina/tylina-issues` Release used by the website.

Before tagging, run the Release workflow manually with a branch, tag, or commit in its `ref` input. This uses the complete native matrix and uploads the installers plus `SHA256SUMS.txt` as 14-day workflow artifacts, but it never creates or changes a GitHub Release. The version consistency check runs from the selected commit rather than the workflow's default checkout.

Manual runs can select one `platform` to verify or recover an individual build. Their checksums cover only
that run's artifacts; they are not a complete release manifest. Tags always build all platforms.
When assembling a release from separate runs, verify the same application source and version, collect every
supported installer, and regenerate checksums over the complete set before publication.

CI and release jobs cache the pnpm store, Cargo registry/git sources and build output, Electron archives, and
electron-builder toolsets. Electron caches live outside the repository so downloaded CommonJS tooling cannot inherit
the root package's ESM mode. The release job saves the native runtime cache immediately after preparing the sidecar and
Tinymist LSP, and saves packaging downloads even when a later installer step fails. `node_modules` is rebuilt from the
cached pnpm store so native dependencies such as `node-pty` always match the runner operating system, architecture, and
Electron ABI.

Rehearsal builds work without repository secrets. In that case, macOS bundles receive a complete
ad-hoc signature so their bundle integrity remains valid; the release job verifies that signature
and the generated DMG before uploading artifacts. Ad-hoc signatures are not trusted by Gatekeeper
for distribution, so downloaded builds still require an explicit local security override until a
Developer ID signature and notarization are configured.

Signed releases can provide
`MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`,
`APPLE_TEAM_ID`, `WIN_CSC_LINK`, and `WIN_CSC_KEY_PASSWORD` as Actions secrets. Signing and
notarization still require the corresponding Apple or Windows credentials.

Tagged publishing also requires `TYLINA_ISSUES_RELEASE_TOKEN` in the source repository's Actions
secrets. Use a fine-grained personal access token limited to `tylina/tylina-issues`, with repository
`Contents: Read and write`; it does not need access to the private source repository. The workflow
checks this secret before starting the native build matrix. Manual rehearsal runs never read it and
never create or change either Release.
