---
name: typst-authoring
description: Author, refactor, diagnose, and verify Typst documents through Tylina while preserving canonical source, package versions, and visual correctness.
---

# Typst Authoring

Typst source and workspace resources are canonical; rendered pages are views.

## Commands

Invoke `tylina` with `{command, args}`. `help` lists capabilities; `help` with
`args: {command: "file.edit"}` returns one schema. Dotted names are commands.
`skill.list` discovers domains. When advertised, `editor.state` reads live selection/caret without compilation.
Standalone hosts have no live selection. Finish or discard Lens drafts before canonical edits.

## Contract

1. Read current source and relevant imports/assets before editing; captured context may be stale.
2. Preserve unrelated source, labels, references, package versions, whitespace, and established
   style. Make the smallest reviewable change.
3. Never guess a Typst or package API. Reuse a compiled workspace pattern or read one narrow,
   version-matched reference. Restrict local discovery to the current workspace, packaged Skills
   root, and the exact imported package version; never recursively search a home or temp tree.
4. Respect markup, math, and code modes. If an API accepts `content`, prefer `[content]`; use
   strings only where the real signature requires `str`. Prefer semantic structure.
5. A selection or insertion point bounds the edit. Document context does not authorize a rewrite.
6. Edit normal workspace files so History remains authoritative. Never insert preview anchors,
   placeholders, or invisible projection characters into source, history, or clipboard data;
   preserve Chinese IME text.
7. After changing source, require a successful validation receipt from
   `document.validate`. A last-successful preview does not make a failed edit valid.
   Do not substitute a shell `typst compile`: it bypasses Tylina's current-main, verifier, and
   preview state while duplicating work.
8. For layout changes, use `render.summary`, then inspect only affected pages with
   `render.page`; use an overview to locate them. Check overflow, clipping,
   collisions, contrast, missing content, and pagination.
9. Export inside the workspace only after validation; overwrite only when explicit. Review-only
   requests do not modify files unless requested.

## Workflow

1. Run `workspace.info`; read the current target and only the dependencies needed for the task.
   For selection or caret requests, query `editor.state` when advertised before asking the user to paste text.
2. Apply the workspace and mutation gate below.
3. Identify the exact target, selected mode, syntax mode, and existing local convention.
4. Read the focused reference needed for uncertain syntax, packages or workflows.
5. Prefer `file.edit` with the current SHA-256 for small replacements. Its offsets refer to the
   original file in UTF-16 code units. Use `file.write` for new files or deliberate full replacement.
6. Validate through Tylina; fix structured diagnostics at their real source ranges.
7. Render affected pages for visual work, then export only when requested. Report incomplete verification.

## Workspace and Mutation Gate

An empty current main does not prove that the workspace is empty. Classify before writing:

- **Truly blank draft**: no authored source or materialized scaffold. A sufficient creation brief
  may start from scratch; use the template workflow when a template is relevant.
- **Selected scaffold**: stored materialization provenance or a coherent template-owned entrypoint
  and file set establishes that its files exist. An explicit user choice identifies which template
  to apply, but does not prove materialization. Never infer a scaffold from a filename alone.
  Preserve its contract, author the intended entrypoint, switch with
  `document.setMain({file: "relative/path.typ"})`, and validate the newly current main.
- **Populated document**: classify the request as in-place continuation, explicit overwrite,
  distinct new artifact, or multi-file work. Preserve by default. Ask one concise question only
  when continuation versus overwrite is genuinely ambiguous and materially changes the result.

Apply these target rules:

1. A selection, insertion point, or explicit current-document edit stays at that target.
2. Replace current authored source only when overwrite is explicit.
3. A distinct new artifact beside a populated document uses a conflict-free `.typ` file. Keep
   the previous file, switch through `document.setMain({file: "relative/path.typ"})`, then
   validate the new current main.
4. A selected scaffold keeps its examples and assets; author its intended main or a conflict-free
   equivalent rather than replacing the scaffold blindly.
5. Use multiple files only when the requested structure benefits; keep one validated entrypoint.

Creating a file alone does not authorize changing main; a distinct new document normally does.
Changing main never authorizes deleting the old document. Creation needs a sufficient brief;
transformation and review need existing or supplied source. Otherwise ask for the missing material.

## High-Frequency Typst Boundaries

In markup and content blocks, enter code with `#`. Function argument lists, `{...}`, bindings,
conditions, and loops are already code mode, so nested calls do not take another `#`:

```typst
#figure(
  table(columns: 2, [Item], [Value]),
  caption: [Measured values],
)
```

Treat `content` and `str` as different types. Use `[reader-visible content]` when the API accepts
content; keep strings for real `str` parameters. Use `#(...)` or `#{...}` to enter code from markup
when a boundary is needed, and `[...]` to return content from code. Read
`_shared/docs/typst/language-modes.md` before changing an uncertain boundary.

## Math Integrity Gate

Every formula must use real math content. MiTeX is the default for newly authored formulas. Use
native `$...$` only when already fluent in Typst math, certain of every native spelling before
editing, and expecting the first authored expression to validate; then inspect its notation and
rendered result. A short or simple formula alone is not a reason to choose native math. Preserve
verified native math already established by the document. If confidence is lower, use MiTeX from
the start instead of probing native syntax. Never put LaTeX commands inside native `$...$` math.

Never represent an equation with ordinary text, a quoted string, `#raw(...)`, code styling, or
Unicode math lookalikes outside real math content. For example:

```typst
// Wrong: visually imitates math but has no math semantics.
#raw("Attention(Q,K,V) = softmax((QKᵀ)/√dₖ)V")

// Right: real inline math from LaTeX source.
#mi(`\operatorname{Attention}(Q,K,V) =
  \operatorname{softmax}(QK^\top / \sqrt{d_k})V`)
```

MiTeX backtick arguments are raw input to a real math renderer; a visible `#raw(...)` block is not.
Before final validation, inspect every newly authored mathematical expression for this distinction.

Use these minimal patterns:

```typst
#import "@preview/mitex:0.2.7": *

Euler's identity is #mi(`e^{i\pi} + 1 = 0`).

#mitex(`\int_{-\infty}^{\infty} e^{-x^2} \, dx = \sqrt{\pi}`)

// In code mode, omit the markup escape:
#let energy = mitex(`E = mc^2`)
```

Use raw backticks, not quoted LaTeX strings. Before adding MiTeX, read
`_shared/packages/mitex/README.md` and its `demo.typ`. Compilation proves syntax, not mathematical
correctness; compare the formula with its source and inspect the rendered notation.

## Common Package Discovery

- Math: **MiTeX** (`amsmath`-style input), **Theorion** (`amsthm` / `thmtools`).
- Algorithms/code: **Lovelace** (`algorithm2e`), **Codly** or **Zebraw** (`minted` / `listings`).
- Tables/tasks: **Tablem** (`booktabs` / `tabularx`), **Cheq** (`enumitem`-style tasks).
- Charts/diagrams: **Lilaq** (`pgfplots`), **Gribouille** (grammar of graphics),
  **Merman** (Mermaid/TikZ-adjacent diagrams).
- Layout/utilities: **Pinit** (`tikzmark`), **Shadowed** (`tcolorbox` shadows), **Numbly**
  (counters), **Tiaoma** (`qrcode`), and **Cuti** (`xeCJK` synthetic styles).

These are discovery hints, not API compatibility claims. When a capability is relevant, read
`_shared/packages/index.json`, select one entry, then load only its `readme_path` and `demo_path`
under `_shared/packages/`. Existing workspace imports win; never recall versions from memory or
add a package merely because it is listed.

## Modes

- `author`: create or refactor semantic, maintainable Typst.
- `continue`: preserve surrounding purpose, voice, terminology, hierarchy, labels, and references.
- `improve`: improve clarity and flow without changing claims, facts, structure, or unrelated source.
- `summarize`: preserve attribution while reporting supported ideas, evidence, decisions, and limits.
- `organize-notes`: preserve facts, attribution, tasks, unresolved items and non-duplicate material.
- `report`: distinguish evidence, interpretation, recommendations and limits.
- `assignment`: establish learner, objectives, artifact type, prompts, solutions, hints, and rubric;
  read `typst-authoring/references/assignment.md` before selecting an exam or worksheet template.
- `diagnose`: validate, explain the owning boundary, apply the smallest safe fix unless the user
  requested diagnosis only, then validate again.

## Progressive Resources

- Syntax pattern uncertain: `typst-authoring/references/syntax-patterns.md`.
- Markup/code/math boundary uncertain: `_shared/docs/typst/language-modes.md`.
- Assignment, worksheet, or exam: `typst-authoring/references/assignment.md`.
- New package or template selection/application:
  `typst-authoring/references/templates-and-packages.md`.
- Official Typst or Touying behavior: route through `_shared/docs/index.json` to one narrow page.
- Package capability/API: route through `_shared/packages/index.json` to one README and demo.

All paths above are relative to Tylina's Skills root and readable with
`skill.read`. Resolve executable or binary resources from `skillsRoot` returned by
`workspace.info` or `runtime.prepare`; never import a packaged Skill path from final
Typst source.
