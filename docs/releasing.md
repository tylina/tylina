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
is the single version source. The command synchronizes source manifests for Desktop, Web/WASM,
SDK/CLI, Native, DSH, the VS Code integration, the public website and the core Skill collection. It
also updates the sidecar version and npm lock metadata owned by the VS Code, website and Skill
submodules. Generated npm artifacts read the root version when they are built; they are not edited
in place.

The website's `web-app.json`, stable update metadata and download manifests identify artifacts that
already exist. Version preparation never changes them; update them only after the matching Web build,
installers and release notes have been published and verified.

Font asset shards are versioned by their packaged content rather than the core release. Keep the existing exact
font dependency when font bytes, licenses, catalog and shard partition are unchanged; do not republish identical
font packages merely to match a core patch or prerelease.

Major/minor follow Typst/Tinymist. Each stable patch denotes a formal release that passed the complete
cross-platform matrix. After a stable release, ordinary development targets the next patch with
an `-alpha.1` suffix, then increments `alpha.N` until that patch is ready. Thus development after
`0.15.0` begins at `0.15.1-alpha.1`. Stable packages use npm's `latest` channel; prereleases use `alpha`.
DSH dependency pins and website download manifests keep identifying actual published artifacts;
update them after the corresponding packages and downloads exist.

Install the independent Skill repository's dependency and run the complete local release gate before
committing a stable version:

```sh
npm ci --prefix integrations/tylina-skill
pnpm verify:release-contracts v0.15.0 --stable
```

The gate checks every lockstep version and publish channel, the SDK's Node/browser boundary, Skill
metadata and release archive, and real Typst compilation of all curated package, scenario, chart and
icon examples. `typst` must be available on `PATH` (or selected with `TYPST_BIN`) and use the same
major/minor train. The shared compiler adapter forces `TYPST_IGNORE_SYSTEM_FONTS=true`, so local and
Ubuntu gates see the same font set. Tylina-owned examples must provide portable fallbacks; unavoidable
warnings from a pinned upstream package require an exact message-and-source allowlist. Formal CI
installs Typst 0.15.0 exactly.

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

Before any platform build starts, one `release-contracts` job runs the same version, SDK boundary and
complete Skill compilation gate against the exact selected commit. A failure prevents all six expensive
native jobs. Native-only repair builds still initialize every version-owning submodule and run the shared
version verifier, but do not repeat the full Skill compilation matrix.

The core Skill repository has its own stable-tag workflow because its ZIP and compatibility index are
published independently. That workflow installs the pinned Typst compiler and runs the same complete
Skill gate before creating a release. Prerelease tags do not publish a stable Skill archive.

Each native matrix job audits the installer, runtime, Skills, offline OCR and native-module payloads separately,
then runs packaged terminal and real-window MCP smoke tests against its bundled runtime before uploading installers.
The MCP check verifies external Agent authorization,
compilation, rendered images, editing, saving, revocation and Undo; Linux uses Xvfb.
The complete Agent interaction suite (`node benchmarks/electron/packaged-agent-smoke.mjs`) runs locally
before release. Platform-specific PTY, MCP/sidecar, runtime-path, installer and signature failures still
block the release on every supported target.

### Windows installer acceptance

Release CI opens the packaged Windows app in a temporary profile, visits each Settings section,
and checks that a configured Agent can complete a deterministic handshake. The unpacked app can
be checked locally, or the same smoke can be pointed at the installed executable:

```powershell
$env:TYLINA_PACKAGED_EXECUTABLE = 'C:\path\to\installed\Tylina.exe'
node benchmarks/electron/agent-settings-smoke.mjs --packaged
node benchmarks/electron/packaged-agent-smoke.mjs
Remove-Item Env:TYLINA_PACKAGED_EXECUTABLE
```

After building the desktop app and native sidecar, run
`node benchmarks/electron/monaco-locale-smoke.mjs` to verify Simplified Chinese and English
menu labels in the real Split source pane after a renderer restart.

This is not an installer, screen-reader, font-rendering, or external-model test. Before tagging,
check each Windows architecture with the actual installer on a clean test account or VM. Record
the candidate commit, Windows version and system type, installer filename, and result for each path.

| Check | What to verify |
| --- | --- |
| Install and upgrade | Correct architecture, default per-user installation, Start shortcut, and launch. Upgrade from the last stable release with disposable documents; reopen them and confirm they are unchanged. |
| Editing and storage | Create an unsaved document, edit visually and in Split, use Chinese IME, paste a screenshot, Undo, save to a path with spaces/non-ASCII text, close, and reopen. |
| Settings and accessibility | Navigate Settings, change editor and Agent text size, and use the editor and Settings at 150%. With Narrator on, confirm controls are announced and the document stays responsive. |
| Terminal and localization | Select an installed Nerd Font and check prompt symbols in PowerShell. In Simplified Chinese, right-click the Split source pane and verify menu text and commands. |
| Agent | Send a harmless prompt with the current disposable document attached using a configured model. Verify the response and that failures leave the editor usable. Do not substitute a mock for this check. |
| Preview and export | Open sample slides in Slides and Presenter modes, and open the exported PDF and PPTX rather than relying on an export success toast. |

Do not change endpoint security settings to make an installer pass. Record unexplained failures and
do not mark a workflow as verified on a platform where it did not run.

The matrix follows Tinymist's multi-architecture release layout, but only includes architectures for which Electron, the Rust sidecar, the Tinymist LSP, and `node-pty` can all be built natively on GitHub-hosted runners. ARM32 has no hosted native runner and is leaving Electron's supported binary set; musl, RISC-V, and LoongArch do not have a complete official Electron runtime and native-dependency toolchain.

A tag must exactly match the root package, all core workspace packages (Desktop, Web and shared modules),
and the sidecar crate version. Run `node scripts/verify-release-version.mjs` before packaging;
for example, version `0.15.0` is released by tag `v0.15.0`. The tag's commit must be part of `main`; a tag created
from another branch is rejected before any native build starts. Pushing a stable tag starts the full build-and-release workflow; prerelease tags do not trigger it. The workflow publishes installers, checksums and native sources only to the canonical public
`tylina/tylina` Release. The website download page links there directly.
Afterward the workflow creates a link-only release at the matching tag in
`tylina/tylina-issues` so already-installed desktop builds can still open the
release notes permitted by their existing URL allowlist. Historical releases
and their assets stay intact; no new installers are duplicated. The website
update manifest retains its legacy `releaseNotesUrl` for those builds and adds
`canonicalReleaseNotesUrl` for clients that support it.

Create one stable tag from the verified `main` commit and let the tag-triggered Release workflow build and
publish the complete six-platform matrix. Do not create a second tag or manually assemble artifacts from
separate workflow runs. If a platform job fails, re-run the failed jobs for that same workflow run; the
workflow's concurrency key and tag/commit checks keep retries on the original release identity.
A publishing retry accepts an existing canonical release only if it is a complete stable release
with exactly the same asset names, sizes and SHA-256 digests. It never overwrites published assets.
A partial draft or a differing asset set requires explicit maintainer recovery with the original
verified tag and artifacts; do not retag or overwrite the published release.

The workflow-dispatch path is for non-publishing rehearsal or a narrowly selected platform check only. Its
artifacts are not a release and must not be mixed into the tagged run. A rehearsal can be run against a
branch, tag, or commit with the `ref` input and never creates or changes either GitHub Release.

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

Canonical publishing uses the source repository's built-in GitHub token. Tagged publishing
also requires `TYLINA_ISSUES_RELEASE_TOKEN` in the source repository's Actions secrets,
solely to create the legacy release-note links for older installed clients. Use a fine-grained
personal access token limited to `tylina/tylina-issues`, with repository `Contents: Read and write`;
it does not need access to the main source repository. The workflow checks this secret before
starting native builds. Manual rehearsal runs never read it and never create or change either Release.
