# Tylina performance benchmarks

The benchmark system separates compiler/provider work, SVG DOM work, and real-window
interaction. A fast mock or isolated function is not evidence that Document editing is
responsive, so changes that affect visible interaction should use all relevant layers.

## Suites

| Suite | Environment | What it measures |
| --- | --- | --- |
| `sidecar` | Real long-lived Rust sidecar | Cold/warm compile + IPC, mapping, target, prefix, context, selection boxes, generated semantic hits, structural copy, and select-all ladder queries |
| `renderer` | Real sidecar + production renderer/Node models | Incremental frame/DOM phases and large workspace/LSP/sidebar models |
| `electron` | Real Electron window driven through CDP | Canonical input acceptance, visible preview, selection, viewport behavior, renderer phases, and sidecar phases |

## Continuous Document navigation

After preparing the release sidecar and building Electron, run the real-window matrix:

```sh
node benchmarks/electron/document-interaction-matrix-smoke.mjs
```

It compares Document and Split-right outcomes for 75 operations per layout, including text and
structure edits, selections, partial copy and exact cross-page drag endpoints. To also traverse
continuously through the fixture's nested blocks, grid, table, caption and generated theorem body:

```sh
TYLINA_BENCH_FIXTURE=tests/fixtures/performance/document-interaction-matrix.typ \
TYLINA_BENCH_EDIT_MARKER='Matrix paragraph alpha' \
TYLINA_BENCH_END_MARKER='Cross page focus omega' \
node benchmarks/electron/document-navigation-traversal-smoke.mjs
```

Repeat with `TYLINA_DOCUMENT_TRAVERSAL_MODE=split-right`. The default phases are Down, Up,
Right and Left; `TYLINA_DOCUMENT_TRAVERSAL_PHASES=right,left` selects a subset. Traversal checks
provider-backed feedback, progress toward the endpoint and unchanged canonical source. It can
cross Document and source-lens surfaces according to the editor's existing navigation contract.
The matrix's cross-page drag holds the pointer at the lower viewport edge until the next-page
endpoint becomes visible, then checks exact source endpoints, boxes on both pages and stopped
scrolling after release. Only positioning the initial anchor uses programmatic scrolling.
Run just this check with `TYLINA_DOCUMENT_MATRIX_TARGETS=cross-page-autoscroll`.
Use `TYLINA_DOCUMENT_MATRIX_TARGETS=cross-page-autoscroll-up` for the reverse drag from the
later page to the earlier page, holding the pointer at the upper edge. The explicit
`cross-page-drag` target retains the programmatic destination-scroll variant. These drag checks
dismiss the Slides suggestion through its button before positioning the pointer, so the
suggestion cannot intercept a document hit.
The component regression `preview-page-drag.test.tsx` separately checks queued-frame cleanup
and restarting a drag after `pointercancel`; it does not simulate operating-system cancellation.
This fixed fixture does not cover arbitrary packages or physical IME input.
Run these GUI suites serially, with no concurrent builds or other interaction benchmarks.

## Web stability checks

After `pnpm prepare:web-runtime`, run the real browser checks with:

```sh
pnpm --filter @tylina/web exec playwright test compiler-recovery.pw.ts page-layout-stability.pw.ts slides-stability.pw.ts
pnpm --filter @tylina/web exec playwright test slides-stability.pw.ts --repeat-each=5
```

Aurora Borealis uses both bundled template variants, real WASM, a formatting edit, rapid clicks,
double-clicks and drags, followed by immediate Document input, navigation and Backspace.
Each run attaches Worker request timings, including queue time; compare p50/p95 and the slowest selection.
A separate rich-template case delays actual hit receipts by 500ms to exercise stale double-click/Lens
activation followed by immediate input. Its injected delays prove input ordering and recovery, not
interaction performance; the normal canvas/rich runs retain the selection latency budget. Bounded
input/focus traces report whether the Document handler was enabled when the browser delivered input.
The recovery suite terminates a real Worker without emitting an error or response, then checks workspace
switching, main-file switching, and automatic recovery without losing edits. An exact double-click
query is also terminated silently; subsequent clicks and native Document input must work in the same
workspace, without switching to Source or refreshing the page.

The opt-in browser Skill audit calls a real DeepSeek Flash model and is skipped unless both live
environment variables are present. Load the local test key from macOS Keychain without placing it in
a file or command output:

```sh
TYLINA_WEB_LIVE_AGENT=1 \
TYLINA_WEB_LIVE_API_KEY="$(security find-generic-password \
  -s tylina-local-web-test -a deepseek -w)" \
pnpm --filter @tylina/web exec playwright test agent-skills-live.pw.ts --workers=1
```

The audit selects an id containing `flash` from the real `/models` response and refuses another model
when none is returned. Its tracked inventory reuses canonical Electron cases for music, charts,
pseudocode, editable diagrams, slides, CV, and poster work; it also covers a long-form handbook,
an exam scaffold, citation audit, science, linguistics, office, thesis, tables, QR cards,
Typed Scores, Fretwork, and blank and existing-document IEEE template variants.
The default suite is a bounded cross-path smoke set;
use `TYLINA_WEB_LIVE_SUITE=full` for every tracked domain or select exact cases with
`TYLINA_WEB_LIVE_CASES=<comma-separated ids>`. The complete inventory and exact
evidence layout are documented in [Real Agent benchmark assets](agent/README.md).
The audit checks compilation, every persisted text file, local Skill-resource reads, semantic tool-card
summaries, bounded model/tool attempts, durable image-delivery receipts, renderer-owned page-count agreement,
and the product's bounded session-log export.
It also records content-free per-request cost and reasoning telemetry. The log and final source are not anonymized,
so keep the ignored evidence local unless it has been reviewed for intentional sharing.
Tracing and automatic screenshots are disabled so credentials cannot enter Playwright artifacts;
retained screenshots contain only the Document preview. Evidence is kept under
`.benchmarks/web-agent-skills-live/<UTC>--<model>--<browser>--<profile>--<run>/<case>/`, outside Playwright's
routinely cleaned output tree.
Each per-page PNG uses the renderer-owned SVG page identity instead of the transparent Document interaction layer.
The capture temporarily fits one complete page into the visible paint window, restores the SVG viewport afterward,
and keeps fixed Web chrome out of the page image.
The layout suite checks actual screenshot pixels through Split/Slides changes, divider dragging, and
page-break paste/Undo/Redo. A successful compile or an SVG element alone does not prove visible paint.
The `repository-interaction.pw.ts` regression opens the public undergradmath repository with lazy dependencies,
repeats clicks, double-clicks and drags, then checks exact persisted input and Backspace after navigation.
It records full Worker query arguments and receipts; compare cold semantic-index hits separately from warm hits.
These complement the release sidecar and real Electron interaction suites; they do not replace them.

`agent-recovery.pw.ts` also runs against the public deployment. Animation geometry uses an existing
Chinese document whose fonts have already compiled. A separate cold-font case delays the real font
response beyond the animation planning budget and verifies cleanup, resource/text Undo, and subsequent
human Document input. Font download time is not an animation or input latency measurement.

`node apps/desktop/tests/integrations/electron-symbol-palette.mjs` repeats five fresh desktop sessions,
restores an empty Draft after typing/Backspace, then inserts ten symbols per session.
The setup checks canonical source length and the actual insertion point; workspace metadata revisions
are not text-edit counts. Failures retain the last rendered state transitions under `.benchmarks/symbol-palette`.

File lifecycle checks use the same production builds:

```sh
TYLINA_WEB_PRODUCTION=1 pnpm --filter @tylina/web exec playwright test file-tree-history.pw.ts resource-history.pw.ts mainless-source.pw.ts --workers=1
node apps/desktop/tests/integrations/electron-file-tree-history.mjs
TYLINA_FILE_TREE_DRAFT=1 node apps/desktop/tests/integrations/electron-file-tree-history.mjs
node apps/desktop/tests/integrations/electron-resource-history.mjs
node apps/desktop/tests/integrations/electron-mainless-workspace.mjs
```

Run GUI suites serially, after builds finish. File-tree checks exercise actual rename, delete and drag/move
controls, preserve earlier human Undo, compare binary bytes, and recompile after restoring main paths.
Both native variants create an empty folder, Undo/Redo it and check the actual disk after each step.
The Draft variant also restarts Electron and checks its single recent identity, user title, moved main and empty folders.
Both native variants drop actual file-picker File objects, confirm the import, and Undo/Redo text, binary and zero-byte
resources together while comparing destination bytes and preserving external originals.
Import checks also reject a real duplicate destination, inspect the visible sidebar error and continue operations;
Electron verifies unchanged bytes and working Undo/Redo, while Web retries with a new file name.
The Web fixture rejects reads of an unrelated file; its Draft check also covers empty-folder creation Undo and reload.
These checks do not prove whole-directory move, rename or deletion Undo.

The compiler recovery suite also cancels a stopped engine through the actual 1000ms notice,
checks queued presentation is cleared without losing newer edits, and resumes pointer/keyboard input.
`language-service.pw.ts` verifies a cancelled real WASM LSP reinitializes with current source.
`node apps/desktop/tests/integrations/electron-engine-cancellation.mjs` pauses a release sidecar with SIGSTOP,
cancels it through the shared UI, then edits, compiles and saves again (Unix fault injection).
These are recovery checks, not evidence of faster individual compiler queries.
`fonts.pw.ts` holds real font downloads to verify bounded overlap and actual slow-task loading feedback.
Worker timing observers count only final query receipts, excluding progress and dependency-file messages.

## Web deployment acceptance

Verify the exact compiled archive installed into the website, not just the Web development server.
The website's `npm test` checks its manifest, archive integrity, retained assets and public routes.
With that combined site's preview running on port 4190, replace `FULL_SOURCE_REVISION` with the
archive manifest's revision and run:

```sh
TYLINA_DEPLOYMENT_URL=http://127.0.0.1:4190/app/ TYLINA_WEB_EXPECTED_REVISION=FULL_SOURCE_REVISION pnpm --dir apps/web exec playwright test --config playwright.deployment.config.ts
pnpm --dir apps/web exec playwright test --config playwright.upgrade.config.ts
```

Run the suites serially. The deployment suite checks actual WASM editing, complex Slides, embedded SDK
save receipts and Undo, Agent conversations, remote projects, exports, recovery and website navigation.
Its controlled model responses verify Agent integration, not real-provider compatibility.
The upgrade suite keeps editors from both retained releases open while changing the serving directory
to the new site, then loads a previously unused language, edits, saves and exports without a reload.

After publishing the verified archive and deploying the website manifest, repeat the deployment suite
with `TYLINA_DEPLOYMENT_URL=https://tylina.github.io/app/` and the same expected source revision.
Static website deployment does not require a cross-platform Native runtime build.

## Filesystem watcher resources

On macOS with Node 24, `node benchmarks/workspace/admitted-watcher-resources.mjs` audits the
supplemental native file watcher against 10,000 unopened Git entries and eight admitted files.
It measures subscription p50/p95 and actual open descriptors through deletion and disposal over five rounds.
Override `TYLINA_WATCH_UNOPENED_FILES`, `TYLINA_WATCH_ADMITTED_FILES` or `TYLINA_WATCH_ROUNDS` for larger fixtures.
This filesystem-only audit does not measure compiler or visible editor performance.

## Package footprint

`node apps/desktop/tests/integrations/electron-external-connection.mjs` verifies the desktop Agent
sidebar's external connection button against the real release sidecar and stdio MCP process.
Only OS dialog responses are supplied by the test: the actual UI click, IPC, private configuration,
canonical edit/save, revocation and user Undo run through production owners, without an internal AI session.
The test removes the exported credential file after completion and saves window screenshots separately.

After producing an unpacked application with `pnpm package:dir`, audit its component sizes and ASAR contents:

```sh
pnpm audit:desktop-package
```

Release CI adds `--require-artifact`. The audit budgets ASAR, unpacked runtime, native runtime, Skills,
total Resources, and each current-platform installer separately. It also rejects source maps and known
renderer/build-only packages in ASAR, so a dependency classification change cannot silently copy the full
Monaco, ONNX, React, or icon packages beside their already bundled renderer assets.

The sidecar suite records page-summary duration, response bytes, and page count after
an edit. It rejects summary items that contain SVG, so a metadata-only MCP path cannot
silently regress into full rendered-page serialization.

The generated-semantics sidecar fixture also measures the first and repeated exact hit on package-generated
geometry. The first sample includes the lazy source semantic index; the warm sample must reuse it.
It verifies the complete source call, not merely a non-empty hit. Ordered source atoms must survive
realized wrapper atoms, and a clicked column must not resolve to a disjoint semantic surface.
The same fixture times a nested code-fragment copy query and requires a strictly larger standalone
Typst structure candidate.

Happy DOM does not model Chromium layout, style, paint, or compositing cost. Use it to
isolate renderer algorithms, then use the Electron suite for user-visible conclusions.

## Electron interaction contracts

The Electron suite measures both timing and bounded work in a real production window.
Each action starts from an observed canonical revision and checks the resulting editor
state, rather than treating a DOM mutation as proof that an edit succeeded.

- ordinary input, Backspace, and keyboard selection measure one user action at a time;
- a compiled soft-wrap boundary must expose both provider caret edges but paint exactly one caret
  for that occurrence. Clicking the downstream row and returning with Left then Right must preserve
  the canonical offset while changing physical affinity to the upstream row in Document and Split;
- the fixed-seed WYSIWYG stress trace mixes click, double-click, four-way navigation,
  pointer selection, input, Backspace/Delete, Enter, source-aware copy/paste, Chromium IME,
  Source Lens, Preamble, Undo, and Redo in both Document-only and Split-right. Every step
  requires visible feedback, an ordered canonical revision ledger, a successful matching
  Document plan, and exact one-step Undo restoration for canonical edits;
- rapid Shift+Arrow, Enter, and printable input must open the exact selection Lens
  without changing canonical source before target and rendered geometry settle;
- the selection-ladder fixture expands through paragraph, content slot, complete structure,
  and file without parser-only delimiter or argument shells; it exercises the platform shortcut,
  the visible toolbar action, reverse history, rendered boxes, and an unchanged canonical revision;
- the input burst sends four key pairs without waiting between pairs, then requires
  exactly four new source revisions and the exact four-code-unit caret movement;
- compilation may coalesce intermediate burst revisions, but canonical input may not be
  dropped, merged, or reordered;
- the small fixture inserts two default paragraph breaks. Each Enter first accepts a safe
  canonical pending source, then publishes the validated exact newline source as a second
  revision in the same Undo group. It requires a rendered caret after each Enter, deletes
  and restores only the adjacent break, then undoes both Enter actions; every persisted
  source snapshot must match the exact canonical newline sequence;
- external `text/plain` paste dispatches the provider-planned Document clipboard path,
  requires one canonical revision, and verifies that the exact inserted UTF-16 range
  remains selected; every Document clipboard format uses the same final workspace
  validation instead of bypassing it through a trusted MIME fast path; invalid optional
  format candidates may not reject a separately validated plain candidate;
- the persisted-Draft smoke copies the Touying README Full Example fixture as a GitHub-style
  highlighted code block carrying plain, HTML, and Markdown representations. Provider-detected
  Typst must persist byte-for-byte, compile into real slides, and return to the empty Draft with one Undo;
- the same smoke opens the active Draft recent menu and requires rename, info, default-open,
  copy-full-path, and reveal actions to remain inside the real viewport;
- Chromium IME composition measures preedit preview and commit separately: preedit must
  keep the canonical revision unchanged, while commit advances it exactly once and keeps
  the rendered preedit caret; an active inline-markup projection must survive commit
  without an intermediate canonical compile request;
- the inline-markup fixture requires the provider-confirmed `inline-markup-source`
  compile input, a preview revision exactly one above canonical, and real in-flow marker
  rendering while the canonical fixture source remains unchanged;
- its marker boundary cycle also requires exact external File autosave after a same-directory
  File/Folder switch, with no conflict, missing, read-only, or generic save notice;
- the focused Source Lens suite measures real layout and Monaco focus, successful draft
  preview, cancel restoration, commit, focus return, and one canonical Undo;
- Lens open must not compile or change canonical source; each draft, cancel, commit, and
  Undo must enqueue exactly one matching compile request without a late stale preview;
- every source action records retained previous-preview states while compilation is
  pending, but fails if an older artifact is published after the final matching preview;
  matching uses compile input variant, source revision, and a newer render generation;
- pointer drag has burst, single-move, and paced variants; every variant requires bounded
  hit and selection-box requests, with settled semantic inspection at most once;
- generated semantic targets must keep an exact visible selection after a single click,
  without opening Lens or changing canonical source; only explicit double-click
  activation may open Lens. The driver scrolls provider geometry into view and then
  recomputes client coordinates before interacting;
- Document copy must retain exact Typst source after a real system-clipboard round trip even when
  the platform strips custom MIME. Cross-cell and heading-plus-partial-quote selections must both
  offer a provider-complete structure. Choosing either representation rewrites the system clipboard,
  immediately dismisses the temporary picker, and returns Document focus;
- a partial selection inside a source-styled table must expose the visual table editor. Cell edits
  preserve every surrounding figure/table option byte-for-byte; provider-confirmed row, column,
  merge, and split operations stay available without preset conversion. Commit plus Undo each form
  one successful source revision;
- the Mermaid smoke opens a provider-confirmed raw block in the OpenFlowKit canvas, requires all
  eight families, decoded real Typst preview, visible toolbar and property inspector, and a
  viewport-safe node context menu. A semantic node insertion must produce compilable Mermaid,
  commit exactly one canonical revision, and persist through the real workspace writer;
- Slides Mode sends repeated arrows across physical pages. Direct rendered navigation
  must change the canonical range and cross a page while a visible input owner keeps
  keyboard focus. If semantic navigation reaches invisible source and opens Source Lens,
  the focused Lens is a valid terminal handoff;
- the Touying Slides smoke opens the real thumbnail context menu and also drives Chromium's
  native drag pipeline. Both paths move one provider-owned logical slide, wait for canonical
  compile and thumbnail-order convergence, retain the active physical ordinal inside an animated
  or overflow group, then Undo to the original source-backed order;
- the same smoke opens the new-slide menu synchronously, waits for a document-defined
  custom constructor to pass LSP discovery and real compile probing, inserts one physical
  page, then uses Undo and requires the original page count to return;
- its bottom add action appends after the final provider-owned logical slide, while the context
  action inserts after the selected slide. Constructor discovery is single-flight per insertion
  point, and the smoke rejects extra requests across both paths;
- the smoke scrolls between independently rasterized physical pages, requires every visible thumbnail
  to decode before and after an Outline/filmstrip remount, records scroll-end readiness,
  and checks per-page dimensions and discrete PPI metadata;
- the Slides real-window smoke sends a wheel step, an inertia tail, and another deliberate step;
  the stage must advance two physical pages without turning one tail into an immediate extra page;
- when a provider-owned animated logical slide has one speaker note, the real-window smoke visits
  every physical page in the group and requires the same editable or read-only note on each page;
- the external-edit smoke enters Slides Mode with outline-generated duplicate mappings and requires
  successive source-backed reveal ranges to visit distinct physical pages, including the terminal page,
  instead of leaving the viewport on an earlier generated occurrence;
- the Touying Electron suite records renderer heap and process-tree RSS before Slides Mode,
  after opening, after structure actions, and after each of three settled open/exit cycles.
  Forced-GC checkpoints distinguish bounded thumbnail/LSP initialization from monotonic retention;
- pointer cleanup happens after the measured action and its sidecar samples are discarded.

The CDP IME scenario exercises Chromium's real composition event boundary and Tylina's
real input bridge. It does not replace the separate macOS system-IME matrix for candidate
window placement, selection, cancellation, or post-commit platform behavior.

Native Electron menu accelerators are outside the renderer-only CDP input boundary.
Feature-specific menu and modal workflows belong in their dedicated real-window smoke
tests and must not block the Document performance suite before measurement begins.
The production-preview Electron suite therefore measures Symbol Picker once in an
isolated empty Draft, opening it through the visible blank-line Quick Insert control.
This still loads real Tinymist resources and verifies repeated canonical insertions and
matching previews. The dev-mode process benchmark omits that second isolated launch so
its retained Vite module graph belongs to one unambiguous editor session.

Paced pointer events are sent through awaited CDP calls. Their dispatch wall time includes
CDP round trips and is not a literal model of hardware pointer latency. Use that scenario
to validate work bounds and application response after each move; use Chromium trace
segments to investigate handler, style, layout, paint, and compositing cost.

Phase metrics use `Total:<phase>` for the cumulative time spent in a phase during one
measured action and `Samples:<phase>` for the number of phase observations in that action.
The count matters: a small individual query can still be expensive when stale work repeats.
Paste also records per-action sidecar totals so a cold package, font, or glyph compile is
distinguishable from renderer, feedback, and repeated-request cost.

## Running

Build the release sidecar and run the default sidecar and renderer suites:

```sh
pnpm bench
```

Run a focused comparison:

```sh
pnpm bench -- --fixtures=paper,paper-generated --samples=10
```

Build the desktop app and run a real Electron window:

```sh
pnpm bench:electron -- --fixtures=paper,touying --samples=8
```

Compare the same Document edit loop with no Agent session, an idle visible
Agent, a visible long transcript that is still streaming, the same stream
running behind a hidden dock, and the settled long transcript:

```sh
pnpm bench:electron:agent -- --fixtures=small --samples=10
```

The Agent comparison uses a deterministic local ACP fixture. Each mode repeats
four-character input and Backspace bursts, keyboard selection, and Chromium IME
preedit/commit. Every burst must advance exactly four canonical revisions and
every mode must preserve the normal caret, selection, preview, and stale-result
contracts. Modes with an Agent session also require keyboard selection to expose
a removable composer context without changing the prompt or sending a user
message, then remove that context when the selection collapses. Run it at least
twice before making a performance claim; compare
p50/p95 across modes rather than treating one maximum as a regression.
The report records both the bounded session message length and the smaller
rendered Markdown window, so a fast result cannot silently replace the long
transcript fixture with a short response. It also requires the settled fixture
to overflow and remain at the followed bottom, so skipped transcript layout is
not accepted as a performance optimization.

Measure the real Source Lens lifecycle independently from the longer default
Electron suite:

```sh
pnpm bench:electron:lens -- --fixtures=small --samples=10
```

Each sample opens a code Lens twice. The first path compiles a transient draft
and first drags all four resize edges, requiring horizontal and vertical axes
to remain independent with the opposite edge fixed, then cancels it.
The second compiles the same draft, commits one canonical
WorkspaceEdit, and undoes it. The suite requires measured viewport placement,
Monaco-owned focus, Document focus return, exact revision and caret deltas,
bounded compile requests, and no late stale preview. Lens draft preview does
not require a Document feedback query because the active Lens owns the caret.

Run the same lifecycle with a Typst-native math Lens:

```sh
pnpm bench:electron:lens -- --fixtures=small --samples=10 --lens-kind=math
```

This path enters `$`, inserts `alpha + beta` through Monaco's native input,
and requires the exact `$alpha + beta$` commit and one-step Undo deltas.

Verify that a persisted empty Draft survives repeated autosave windows without
a false save issue, then accepts an external delete-and-rewrite without a click,
stale overwrite, or stalled transition:

```sh
pnpm test:electron:external-edit
```

Verify the provider-backed selection ladder in a real window, including the
platform shortcut, toolbar action, paragraph/content/structure/file ranges,
visible boxes, and reverse shrink history:

```sh
pnpm test:electron:selection-ladder
```

Run the deterministic mixed-operation WYSIWYG stress trace in both Document-only
and Split-right:

```sh
pnpm test:electron:document-stress
```

Run the complete navigation, selection, Delete, Backspace, and Enter matrix in
both Document-only and Split-right:

```sh
pnpm test:electron:document-matrix
```

The matrix covers a paragraph spanning multiple source lines, nested and
multi-content structures, table cells, a figure caption and label, and a theorem.
It also verifies cross-page pointer selection, provider selection ladders, partial
structural copy, one-step Undo, and an identical result fingerprint in both modes.

For a cold first-click and high-frequency direction-key check against a complex
external document, provide the complete workspace and a unique rendered marker:

```sh
TYLINA_BENCH_FIXTURE=/path/to/workspace/demo.typ \
TYLINA_BENCH_WORKSPACE_ROOT=/path/to/workspace \
TYLINA_BENCH_PROJECT_ROOT=/path/to/workspace \
TYLINA_BENCH_EDIT_MARKER='Unique rendered text' \
TYLINA_BENCH_SAMPLES=5 \
pnpm test:electron:document-navigation
```

Each isolated launch measures the first Document point feedback before any hit-target
coverage is warm. It then checks settled and burst Up/Down/Left/Right navigation without
allowing a source change, compile error, Lens takeover, missing feedback, or primary
caret/selection jump to another rendered page.

`TYLINA_DOCUMENT_STRESS_SEED` selects the unsigned 32-bit seed.
`TYLINA_DOCUMENT_STRESS_MODES` accepts `document-only`, `split-right`, or both as a
comma-separated value. `TYLINA_DOCUMENT_STRESS_PREFIX` replays only the first N
operations. A trace failure prints one `TYLINA_DOCUMENT_STRESS_FAILURE` object with
the first failing step, the shortest already-proven prefix, replay values, current
canonical source, renderer state, and a bounded Electron log tail.

Verify provider-backed Nodes argument editing in a real window, including
single-click/double-click disambiguation, named and positional values, invalid
draft rollback, successful commit, Escape cancellation, and no duplicate
Document input:

```sh
pnpm test:electron:nodes
```

Verify configured ACP connection management, a real handshake, and the
minimum-size Settings layout:

```sh
pnpm test:electron:agent-settings
```

Verify that blank-line Quick Insert opens a visible, editable Agent Skill draft
with an exact insertion-point attachment and does not send it automatically:

```sh
pnpm test:electron:agent-quick-insert
```

Audit selected built-in Skills through production Electron, the release sidecar,
an authenticated system Codex through the packaged ACP adapter, and real Tylina MCP tools:

```sh
pnpm test:electron:agent-skills-real --skills=quick-slides,write-cv
```

This audit deliberately fixes the profile to `GPT-5.6-Luna / Medium` and rejects
Sol, so a frontier model cannot hide weak Skill discovery or workflow contracts.
It verifies persisted Typst, real compilation, selected domain resources, template
materialization, retained main-file switches, rendering receipts, permissions,
and forbidden shell-compile or unsolicited-export paths. Each case writes its
events, final source, response, screenshot, UI state, and Electron log to the
printed temporary audit root. Omit `--skills` only for an intentional full 24-case
run; it consumes authenticated model tokens, so ordinary iteration should rerun
only affected Skill ids. The `engrave-music` case reproduces the real blank-workspace
“写一个小星星乐谱” request: it requires the selected music Skill and bundled Scoryst
recipe and example, forbids package search, compiles the result, and retains visual evidence.

Verify external Codex with the standalone SDK CLI/stdio gateway and the independently installed
`tylina-skill`, using an isolated project and the currently staged SDK/native npm tarballs:

```sh
TYLINA_REAL_EXTERNAL_AGENT=1 node apps/desktop/tests/integrations/external-codex-sdk.mjs
TYLINA_REAL_EXTERNAL_AGENT=1 TYLINA_EXTERNAL_AGENT_TASK=tables node apps/desktop/tests/integrations/external-codex-sdk.mjs
```

This is an opt-in model test, not a default CI check. It uses existing Codex authentication and ignores
the user's Codex config for this invocation. The prose case checks precise edits, preserved facts,
actual image responses and PDF/PNG/SVG files; the tables case also requires reading the packaged table
Skill. Both independently recompile the resulting source and check its one-page layout.
The core Skill arrives in MCP initialization, so ordinary prose work need not request it again.
The optional domain resources are copied from staged Web assets without installing browser font shards;
this checks standalone commands, not a complete Web assets installation. Inspect the exported page
visually as well. JSONL events, stderr and artifacts remain in the printed temporary directory.
This does not establish live selection, another Agent client's compatibility, or cross-platform behavior.

Verify external Codex against a running Electron editor's real Document selection:

```sh
TYLINA_REAL_EXTERNAL_AGENT=1 node apps/desktop/tests/integrations/external-codex-live.mjs
```

This starts an isolated Electron profile and a temporary document with the current release sidecar.
A controlled ACP handshake obtains the app-generated, session-scoped MCP launch grant. The test
independently installs the staged SDK tarball and writes the grant as a private MCP JSON configuration;
external Codex connects through `tylina mcp --connection` and executes actual document commands,
without a mock document service.
The test types and selects through Document, explicitly focuses the enabled chat composer, and checks
the model's selection receipt, exact edit offsets, real rendered image, disk save and user Undo/Redo.
Only the private file's path enters the Codex configuration; the credential file is removed after
cleanup. The model log, before/after screenshots and independent assertions are retained
at the printed temporary path. This proves the live protocol flow on the current host, not a complete
user-facing connection/setup workflow or another Agent client's compatibility.

Package the app for the current host and run the same Agent workflow through
the packaged executable and bundled sidecar:

```sh
pnpm test:electron:packaged-agent
```

Verify the real packaged application's external Agent connection: its UI exports
a usable MCP grant, exposes only the `tylina` tool, compiles and renders through
the bundled runtime, edits and saves canonical source, revokes reads and writes,
and preserves Undo after revocation. Only OS dialog responses are automated;
the application, renderer owner, IPC and MCP processes are real. This reuses the
development-build connection acceptance rather than a separate fake control server:

```sh
pnpm test:electron:packaged-mcp
```

Set `TYLINA_PACKAGED_EXECUTABLE` and `TYLINA_PACKAGED_RESOURCES` when checking
an existing packaged directory outside the default `release` path.

List every option and fixture id without starting a suite:

```sh
pnpm bench -- --help
```

The generic Node entry point assumes its required sidecar and desktop artifacts already
exist. Prefer the package scripts above when starting from a clean checkout.

The top-level runner prints a compact metric summary and writes the complete protocol
payload to the JSON report. Child-suite protocol records are not copied into terminal
output. When a child process fails, the runner preserves a bounded diagnostic tail instead
of flooding the terminal with an entire trace or report.

### External local workspaces

Exploratory sidecar and Electron runs can use a local multi-file project without adding it
to the tracked fixture catalog. Invoke the suite runner directly and set:

- `TYLINA_BENCH_FIXTURE` to the absolute main `.typ` path;
- `TYLINA_BENCH_EDIT_MARKER` to text that occurs exactly once at an editable rendered target;
- `TYLINA_BENCH_WORKSPACE_ROOT` to the absolute project root;
- optional `TYLINA_BENCH_PROJECT_ROOT` to copy only the active project subtree while recreating
  the rest of a large workspace as empty structural placeholders;
- optional `TYLINA_BENCH_FIXTURE_NAME` and `TYLINA_BENCH_SAMPLES`.

The Electron runner opens the copied root as a real folder workspace and pins the copied main
file. It excludes `.git`, `node_modules`, and `target`, and never edits the original. It rejects
symlinks inside the active project. With `TYLINA_BENCH_PROJECT_ROOT`, it copies the active project
contents, skips unrelated symlinks, and materializes only names and directory shape elsewhere.
External runs are local diagnostics and never update the default fixture catalog or a tracked
baseline.

The renderer workspace-model benchmark also accepts `TYLINA_BENCH_WORKSPACE_ROOT`.
It reports scan and sidebar-model p50/p95 under the neutral `external-workspace` id,
records only the directory basename and a hash of relative entry paths, and never writes
the absolute local path into source, fixtures, or reports.

## Web font and editor lifetimes

Build the actual Web editor, start its production preview, and run the browser benchmark serially:

```sh
pnpm build:web
pnpm --filter @tylina/web preview --host 127.0.0.1 --port 4181 --strictPort
# In another terminal, with no other GUI suite or build running:
node benchmarks/web/font-lifecycle.mjs
```

The default five rounds mount an embedded editor, switch between Latin, CJK and math/Plex documents,
perform 45 real Source edits, validate them with the real compiler, then dispose the editor.
It verifies every disposal returns the Worker count to the empty host baseline, and subsequent rounds
reuse downloaded fonts. `TYLINA_WEB_BENCHMARK_URL`, `TYLINA_WEB_BENCHMARK_ROUNDS` (at least five),
and `TYLINA_WEB_BENCHMARK_OUTPUT` select the preview, repetition count and report path.
The default report is `.benchmarks/web-font-lifecycle.json`, with a final editor screenshot beside it.

RSS sampling currently supports macOS and Linux. Chromium reports its own process IDs; `ps` measures
only those processes. Reports retain per-role RSS, Worker counts and p50/p95 summaries plus individual
cold/warm opening times and logical font requests. Summed RSS can double-count shared memory and is
not a JavaScript leak measurement. Reports measure dedicated Worker isolates separately from the host
heap, retaining isolate IDs, used/total heap and ArrayBuffer/external-string backing storage. These
figures are not total WASM memory; backing storage also includes non-WASM buffers and strings.
CPU counters retain each Chromium PID, role and cumulative CPU seconds alongside the sampling time.
Compare matching PIDs over a time interval; these are not instantaneous percentages, and processes that
retire between samples have no final counter. Host GC runs only after iframe disposal, not during editing. The instrumentation regression
(`node --test benchmarks/web/isolate-memory.test.mjs`) checks a real Worker with an 8 MiB buffer
and confirms terminated Workers disappear from the measurements.
These lifecycle diagnostics do not replace the real Electron interaction or long-document suites.

## Lazy Web workspace memory

With the same production preview running, use `node benchmarks/web/lazy-workspace.mjs`.
Five paired rounds open identical documents from real temporary disk workspaces. One additionally
contains a sparse 1 GiB unrelated file and 10,000 entries under `.git`. The production embedded
editor compiles an include and SVG dependency, accepts a real Source edit, validates it, and disposes.
The host adapter rejects unrelated content reads and enumeration of unopened directories. It records
all requested paths and byte counts, serialized snapshot size, host heap, Worker isolate memory,
and host heap after disposal/GC. Fixtures are removed after the run, including on failure.

The report is `.benchmarks/web-lazy-workspace.json`. The same URL, rounds and output environment
variables as the font lifecycle benchmark apply. This checks the shared embedded FS boundary with
real disk and WASM, not DSH transport memory or Browser Draft persistence. The sparse file's logical
size is not allocated memory. Opening order is fixed; inspect raw cold/warm samples separately.
Do not interpret uncollected heap growth or backing-storage totals as retained leaks or total WASM memory.

## Local browser workspace memory

Run `node benchmarks/web/local-workspace-memory.mjs` against the production preview.
It imports four local ZIP workspaces through the application, each with an unreferenced 2 MiB
binary resource. Five rounds switch via the recent-workspace sidebar, append exact Source text,
wait for IndexedDB persistence and actual WASM compilation, and sample host and Worker isolates.
The final round checks resource SHA-256 values, then reloads the app and checks the last saved
source and resource again. Closing the page must retire all dedicated Workers. All browser storage
belongs to a fresh isolated test context. File-chooser automation handles are released after import;
DevTools can still retain chooser nodes, so use retaining paths rather than detached-node counts
alone to attribute application retention.

`TYLINA_WEB_BENCHMARK_ROUNDS=10` extends the run. URL and output overrides match the preceding
benchmarks; the default report is `.benchmarks/web-local-workspace-memory.json`.
The report separates natural host heap, host heap after requested GC, backing storage and Worker
isolates. GC occurs only at measurement boundaries. These timings are not interaction latency
baselines, and neither isolate measurements nor a flat resource-storage curve prove a total-process
memory budget or absence of leaks. Local archive workspaces exercise browser persistence; they do
not replace fresh Draft creation, imported image editing, DSH or Electron acceptance.

Set `TYLINA_WEB_HEAP_SNAPSHOTS=1` to save first-round, last-round and post-reload V8 heap
snapshots beside the report in `<output>.heaps/`. This mode adds diagnostic work and must not
be compared as a timing benchmark. Compare node shallow sizes and counts with:

```sh
node benchmarks/web/heap-snapshot-summary.mjs BEFORE.heapsnapshot AFTER.heapsnapshot
```

The summary separates code, strings, ordinary objects and native nodes. It is not a retained-size
or dominator analysis; growth alone does not identify a leak. Heap snapshots contain source and
runtime data, so keep them local and use only the benchmark's fresh browser context.

## Reports and baselines

An ordinary run writes `.benchmarks/current.json`. This directory is ignored because
traces, screenshots, and exploratory reports are machine-local diagnostics.

`pnpm bench:update` writes
`benchmarks/results/<platform>-<architecture>-<profile>.json`. Updating a tracked
baseline is always explicit. A report records:

- commit, branch, and dirty-worktree state;
- OS, CPU, memory, Node, V8, profile, suite, and environment;
- fixture source hash and dimensions;
- sample count, p50, p95, minimum, maximum, and metric unit.

The real Electron result also samples the launched process tree before editing and after
input, paste/IME, pointer, and viewport phases. It reports process count, total tree RSS,
and RSS grouped into launcher/dev-server, Electron main, renderer, GPU, utility, sidecar, LSP,
and other roles. These are repeatable p50/p95 snapshots of resident memory, not heap-only
estimates and not the host machine's total-memory field.
Generated-content fixtures also record named before/after semantic-interaction checkpoints,
so their query cost is not conflated with the later sustained-edit phase. These checkpoints
collect renderer garbage first, then record both live renderer heap fields and role-specific
process RSS; repeated Lens cycles distinguish one-time Monaco/LSP loading from retained state.
Preview runs consume the production output built by the matching `prebench` command and
start Electron with `--skipBuild`, so a retained Vite/Rollup build graph is not mislabeled
as editing memory. Dev-mode runs intentionally retain the real Vite module graph and
therefore measure the complete `pnpm dev` process tree.

Comparisons require the same suite variant, profile, and fixture source hash. This avoids
presenting a changed fixture or a debug/release mismatch as a performance delta. Reports
are diagnostic and do not create noisy fixed-threshold CI failures.

Correctness and bounded-work invariants are different: the benchmark command fails when
an edit loses or reorders canonical revisions, moves the caret incorrectly, cannot produce
the required rendered state, or exceeds the documented pointer request bounds.

Before updating a baseline:

1. use a release sidecar and a plugged-in, thermally stable machine;
2. close other CPU-heavy applications;
3. run the focused command at least twice and inspect p50 and p95 stability;
4. verify correctness tests and the visible interaction before accepting a faster result;
5. use at least ten samples for a baseline unless the fixture is prohibitively expensive.

## Fixtures

Fixtures live in `tests/fixtures/performance` and are catalogued in
`benchmarks/fixtures.json`. They cover:

- a small document and a compact multi-page document;
- a linear paper with a large rendered-selection stress target;
- repeated generated content;
- a Touying deck with reusable SVG definitions;
- Lilaq charts and Fletcher diagrams.

Every fixture has one explicit edit marker. A stress-selection marker is optional.
Markers only choose repeatable benchmark positions; production behavior must still use
real Typst/Tinymist mapping and never inspect fixture text.

The Electron suite resolves a marker's explicit source offset through the real document
intelligence provider and rendered source mapping before clicking the page. A fixed visual
grid is only a benchmark-driver fallback when no rendered position is available; it is
never a production semantic path.

The renderer suite measures ordinary ASCII edits and a separate sequence of unique CJK
characters. The latter forces new glyph definitions through incremental frames instead
of repeatedly exercising an already-cached glyph.

When adding a fixture, keep it deterministic, commit all required resources, and state
its minimum page count and mapping shape. Do not depend on `local/` checkouts.

## Profiling

Capture a Chromium trace from the Electron suite:

```sh
pnpm bench:electron -- --fixtures=touying --samples=5 --trace
```

The trace is written under `.benchmarks/traces` by default and can be loaded in Perfetto.
Trace capture changes timing, so trace reports are intentionally not compared with
ordinary baselines.

Use suite phases to narrow the owner before changing code:

- high sidecar compile/query time: inspect Tinymist/Typst session and provider indexes;
- low sidecar time but high `applyFrame`: inspect frame merge, SVG parse/patch, incoming
  definition synchronization, and page decoration;
- low renderer phases but high Electron preview latency: inspect scheduling, browser
  layout/paint, detached roots, and stale-result handling;
- rapid pointer interactions: verify latest-only UI request queues so the sequential
  sidecar cannot accumulate obsolete hover or drag queries.

`fullReferenceAudit` deliberately scans the whole rendered SVG and is only a diagnostic
measurement. Production input must preserve existing definition nodes and synchronize
definitions carried by the incoming frame; it must not run a document-wide reference
audit or export a full-session SVG for every new glyph.

Do not optimize a single maximum in isolation. Confirm a repeatable p50/p95 change and
retain a state or correctness regression test for every behavioral fix.
