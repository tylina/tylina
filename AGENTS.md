# Tylina Agent Rules

Project-specific rules only. General coding hygiene is intentionally omitted.

## Read By Task

- Product and UI work: `docs/agents/product-design.md`.
- Document interaction work: `docs/agents/document-editing-model.md`.
- Compiler, renderer, provider, LSP, workspace, or persistence work: `docs/agents/architecture.md`.
- Performance, benchmark, or profiling work: `benchmarks/README.md` and the performance sections in
  `docs/agents/architecture.md` and `docs/agents/roadmap.md`.
- Priorities and acceptance: `docs/agents/roadmap.md` and `docs/agents/todos.md`.
- Unresolved feature and product choices: `docs/agents/product-decisions.md`.
- AI、ACP、Agent、MCP 或 Skills work: `docs/agents/ai-native-tylina.md`.
- External implementation research: `docs/agents/reference-projects.md`.
- Dated design decisions and archival rules: `docs/notes/README.md`.
- Read only the relevant sections. Update a contract when verified behavior changes;
  do not append implementation diaries.

## Product Invariants

- Tylina is a document-first, Typora-like Typst editor. Document is the default surface;
  Split is the explicit source surface.
- Typst source and resources are the only canonical document state.
  SVG, DOM, Monaco, overlays, and lenses are views or editing surfaces.
- Document editing uses real Typst/Tinymist compilation, source mapping, semantic targets, or LSP.
  Source editing remains free-form.
- Preserve Chinese IME, source history, last-successful preview, and responsive input while compilation is pending.

## No Shortcuts

- Never infer Typst structure from regexes, function or parameter names, brackets, line prefixes, SVG text, DOM order,
  debug spans, or visible-text matching.
- Do not add one-off behavior for a sample function, package, whitespace shape, or key sequence.
  Fix the provider/state boundary that owns the behavior.
- Placeholder anchors are preview-only or query-only.
  They never enter canonical source, history, Monaco, clipboard data, or user files.
- Do not parse or normalize paths with feature-local drive-letter, slash, or percent-encoding regexes.
  Use standard path, URL, or URI libraries, and keep native paths, virtual paths, URIs, and provider paths separate.
- Do not add SHA-256 or another hash as decorative metadata, a UI badge, a trust claim, or a speculative cache key.
  Before adding one, identify the exact invariant it enforces and why an existing revision, stable ID, byte count,
  or direct comparison is insufficient. Hashes are appropriate for byte-exact optimistic concurrency across an
  external boundary, verification of pinned downloaded artifacts, and content-addressed storage that actually
  deduplicates or verifies content. A hash is not encryption, a signature, authenticity, or user trust.
  Do not make an Agent read, calculate, store, or return a hash for a later operation; keep optimistic concurrency
  inside the host adapter behind ordinary read/edit/write tools. Expose a hash to users only when they explicitly
  need to verify a pinned external artifact.
- Prefer an existing standard format and the state owner's existing primitives. Do not add a private manifest,
  proof token, shadow catalog, duplicate metadata, compatibility layer, cache, or persisted state field until the
  concrete invariant and owner are identified and the simpler direct design is shown insufficient.
- A secret or encryption is justified only by a real authorization or confidentiality boundary with defined key
  ownership, lifetime, recovery, and rotation. Random identifiers can correlate a pending operation; they do not
  establish trust, integrity, authenticity, or encryption.
- Delete obsolete scaffold, heuristic, compatibility, and fallback paths when the current design makes them wrong.
- 不在宿主按固定消息条数或字符数截断、改写或摘要模型上下文；Web 复用 Pi 的 session、compaction
  与 overflow recovery，DSH 复用自身的 compaction 插件。只有 harness 在其能力契约内决定压缩时，宿主才投影
  结果；原始会话、工具回执和用户消息必须保持可恢复。未知模型容量不能靠猜测的窗口或隐藏上限代替。
- Keep an Agent tool's canonical value, model-facing text, and UI presentation separate. Model-facing results must be
  bounded and directly readable; do not use a full `JSON.stringify` dump as the default model or user rendering when a
  concise semantic projection is possible. Preserve structured data for programmatic consumers and optional details.
- An explicitly selected Skill is a routing decision. Read that Skill and its exact referenced local resources before
  broad package, template, repository, or Web discovery. Escalate discovery only when the selected resources are
  missing, inapplicable, or insufficient, and distinguish creative requests from fidelity-bound transcription or review.

## Work Method

- When available, use the matching Superpowers workflow for design, systematic debugging, TDD, and verification before
  completion.
- For bugs: reproduce, trace the state transition, add the smallest failing regression test, then fix the root cause.
- Keep input state synchronous. Compilation may coalesce revisions, but it must not block, drop, or reorder user edits.

## Verification

- Prefer precise state/model regression tests for behavior and state transitions.
- Mapping, targets, compilation, LSP, and incremental rendering require real Tinymist/Typst or the real sidecar;
  mocks only prove boundaries.
- UX-sensitive changes also require real-window checks for layout, caret, selection, lens, IME, scrolling, workspace,
  or templates.
- Agent and Skill changes require a real model run for each affected entrypoint. Preserve the session log, final source,
  validation receipt, and relevant rendered pages; deterministic tests prove contracts but do not prove task quality.
- Performance claims require the matching benchmark suite with a release sidecar and repeatable p50/p95 evidence.
  User-visible interaction performance also requires the real Electron suite.

## Code Shape

- Keep provider adapters, editor state, Document targets/navigation, input/IME, source lens, Source/LSP, rendering,
  workspace persistence, and templates separate.
- Source and test files stay below 1000 lines.
  When touching an oversized file, extract a focused module instead of extending mixed responsibility.
- Versioned third-party snapshots in resource directories or the Skill content repository are exempt from the
  1000-line limit.
  Keep upstream helpers intact instead of splitting them solely for repository style; Tylina-owned adapters,
  forks, and newly authored resource scripts remain subject to the limit.
- Tests follow their owning package or app; shared fixtures and cross-host tests live in root `tests`.
  Rust tests stay in their crates; performance suites stay in `benchmarks`.
- Shared assets have one source owner. Skills and authoring resources live in `integrations/tylina-skill`;
  apps consume or package them without maintaining copies.

## Release Versions

- Electron, Web/WASM, SDK, Native, DSH, VS Code, the public website and the core Skill collection share one
  version;
  major/minor follow Typst/Tinymist (`0.15.x`). The Skill collection's minimum supported Tylina version
  is an independent compatibility floor and changes only when its required host tool contract changes.
- Font asset shards are content-versioned and do not follow the core lockstep version. Keep their published version
  when font bytes, licenses, catalog, and shard partition are unchanged; bump and publish them only when those change.
- Patch numbers advance with formal releases verified by complete cross-platform CI, starting at `0.15.0`.
- After stable `0.15.P`, local development uses the next patch's `alpha.N`; after `0.15.0`, start at `0.15.1-alpha.1`.
- Root `package.json` owns the version. Use `pnpm release:version <version>` and `pnpm verify:version`.
  Prereleases use `alpha`, never stable `latest`.

## Agent Documents

- Keep current contracts in `docs/agents`, open tasks in `docs/agents/todos.md`, and dated decisions in `docs/notes`.
- Before adding a decision, search existing contracts and notes for overlap; reconcile replaced guidance in the
  same change.
  Dates establish chronology, not authority. Archived notes are historical context, not current instructions.
- Keep prose in `docs/agents/*.md` at or below 120 Unicode characters per line.
- Hard-wrap long paragraphs and list items at semantic punctuation boundaries. Prefer `。；！？：`, then `，`;
  use whitespace only when no suitable punctuation boundary exists.
- Preserve existing semantic line breaks. Do not use a formatter that rejoins paragraphs while wrapping them.
- Fenced code, Markdown tables, and an indivisible URL, path, command, or identifier may exceed the limit when
  splitting it would change meaning or break rendering.
- When editing an agent document, reflow every changed paragraph to this rule without changing its contract meaning.

## References

- Core: `vendor/tinymist`; research references: `local/typst`, `local/typst.ts`, `local/monaco-editor`.
- Product: `local/typesetter`, `local/hilbert-editor`.
- Fixtures: `local/github/compiled`.
