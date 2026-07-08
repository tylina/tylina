# Tylina Agent Rules

Short project-specific rules. General coding hygiene is not repeated here.

## Read The Project

- Before behavior changes, read the relevant parts of `docs/agents/roadmap.md`, `todos.md`, `document-editing-model.md`, and `backend-readiness.md`.
- Treat docs as direction, not frozen truth. If verified implementation changes the plan, update `docs/agents`.
- Core references that Tylina will rely on: `local/tinymist`, `local/typst.ts`, `local/monaco-editor`.
- Product references for similar Typst IDE/editor experience: `local/typesetter`, `local/hilbert-editor`.
- Typst example corpus: `local/github/compiled`.

## Use The Right Process

- Use superpowers skills when they apply: brainstorming for design, systematic debugging for bugs, TDD for behavior changes, verification-before-completion before success claims.
- Bugs need root cause first: reproduce, trace data flow, add a failing regression test, then fix.

## Product Architecture

- Tylina is a Typora-like Typst editor. Document mode is the default experience; Typst source is the only canonical state.
- Rendered SVG is only a visual, hit-test, caret/selection, and lens surface. It is not a document model.
- Real editing must use Typst/Tinymist-aware providers, real Typst compilation, real source mapping, or real Tinymist LSP.
- Source/Split is free-form source editing. It must not become a fallback excuse for missing Document behavior.

## No Shortcuts

- Do not infer Typst structure with regex, function names, parameter names, line prefixes, bracket matching, frontend scans, SVG text, DOM order, debug spans, semantic text layers, or visible text matching.
- Do not add one-off logic for cases like `#let`, `figure`, `caption`, `rect`, spaces, newlines, or a specific key sequence.
- Delete or rewrite old code/tests that protect scaffold behavior, fake caret, heuristic mapping, DOM mapping, or wrong UX.
- Placeholder anchors are preview-only or mapping-query-only. They must never enter canonical source, history, Source editor text, clipboard output, or user files.

## Document Editing

- While Document is active, state must resolve to exactly one feedback target: text caret, visible structure selection, invisible-source lens/code area, provider-coarse lens, or placeholder anchor.
- Target priority is `text span > visible structure / invisible source > placeholder anchor`.
- `#`, `$`, `@`, and attachable `<label>` should open source-lens drafts when direct editing would break compilation or require source context.
- Lens draft success may update preview. Only confirmation writes source/history. Failed drafts keep the last successful preview.
- Document-only and Split-right Document must share the same input, IME, arrows, selection, deletion, Enter, lens, and invisible-parts behavior.
- Do not regress Chinese IME. Changes to Document input bridge, lens, Source editor, compile queue, anchors, or focus handling must preserve composition, candidate confirmation, and post-IME normal typing.

## Code Shape

- Keep these responsibilities separated: provider adapters, editor state, Document target/navigation, input bridge/IME, source lens, source editor/LSP, renderer overlays, workspace persistence, template gallery.
- Do not add new source or test files over 1000 lines.
- When touching oversized files, extract focused modules or tests instead of adding more mixed responsibility.

## Verification

- Prefer precise state/model regression tests for Document target, navigation, selection, lens, placeholder, source patch, workspace, and persistence behavior.
- UX-sensitive work also needs real-window proof: Electron/CDP/Playwright, screenshots, or equivalent checks for caret, selection, lens, IME, scroll, SVG, workspace, and templates.
- Source mapping, Document target, LSP, compilation, and incremental SVG should use real Tinymist/Typst or the real sidecar. Mocks only prove boundaries.
