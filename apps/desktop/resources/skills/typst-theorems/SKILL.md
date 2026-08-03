---
name: typst-theorems
description: Create and review semantic theorem, definition, lemma, example, equation, and proof structures in Typst without changing mathematical meaning.
---

# Typst Theorems and Proofs

Compose this Skill with Typst Authoring.

Before writing reader-visible text as a string, verify the API type. Prefer `[content]` when
the parameter accepts content; keep strings only where the signature actually requires `str`.

## Entry Modes

- `write-proof`: draft or improve a statement, derivation, or proof while preserving its
  intended claim and established notation.
- `review-proof`: check assumptions, quantifiers, cases, inference steps, notation, and
  references. Do not silently change a statement to make its proof work.
- `write-theorem`: create or improve semantic definition, lemma, theorem, corollary, example,
  and proof blocks while reusing the workspace's theorem system.

## Workflow

1. Identify the precise statement, assumptions, notation, dependencies, and intended proof.
2. Reuse the workspace's theorem definitions or imported package. Never replace a working
   theorem system merely because another recipe is bundled.
3. If no theorem system exists, prefer native semantic structure for one-off content. Use a
   package only when reusable numbering, styles, localization, or cross-references justify it.
4. For Theorion, read the pinned recipe at
   `${TYLINA_SKILLS_ROOT}/_shared/packages/theorion/README.md` and its `demo.typ` before use.
5. Keep labels on the semantic statement they identify and preserve existing references.
6. Validate the document and visually inspect statements, equations, proof endings,
   numbering, page breaks, and references.

## Mathematical Safety

- Do not invent a missing argument, silently strengthen an assumption, weaken a claim, or
  present an unverified derivation as a proof.
- In `review-proof` mode, identify gaps and counterexamples separately from typesetting changes.
- Preserve established notation. Distinguish inline and display math using actual Typst mode.
- Use the workspace's math approach. Do not add MiTeX merely because the source resembles
  LaTeX, and do not rewrite valid native Typst math without a reason.
