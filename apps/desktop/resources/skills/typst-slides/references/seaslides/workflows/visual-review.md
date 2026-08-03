# Visual Review Workflow

## Trigger

After Step 7.1-7.2 compilation in the main pipeline (compile + quality check pass), before delivering final output to the user. This corresponds to Step 7.3 in SKILL.md.

## Process

1. Compile project to PDF + PNG slides + overview grid (`--all`)
2. Run `typst_quality_checker.py`; require a complete audit with zero blocker diagnostics (H9), then disposition every review diagnostic against source and render
3. Read overview grid image for rapid full-deck scan
4. Apply rubric from `references/visual-review.md` — check Hard rules first, then Soft rules
5. Fix any Hard rule violations (edit `main.typ`, recompile)
6. Fix clustered Soft rule violations (3+ issues on one page)
7. Recompile if fixes were made, re-verify
8. Repeat up to 3 iterations maximum
9. Document any remaining known issues or escalations

## Inputs

- Compiled PNG slides in `<project_path>/output/pngs/`
- Overview grid in `<project_path>/output/overview.png`
- Quality checker output from `typst_quality_checker.py`
- Design spec: `<project_path>/content_design_spec.md`
- Theme file: `<project_path>/template.typ` (read-only reference for palette/components)

## Outputs

- Fixed `main.typ` (if issues found and correctable)
- Recompiled output — PDF, PNGs, overview (if fixes applied)
- Review status: pass / fixed / needs_human

## Decision Table

| Review Result | Action |
|--------------|--------|
| All Hard rules pass, <3 Soft issues per page | Status: **pass** — proceed to export |
| Hard violations found and fixed within 3 iterations | Status: **fixed** — proceed to export |
| Hard violation requires Don't-Touch change | Status: **needs_human** — report to user with suggested fix |
| 3 iterations exhausted with remaining Hard violations | Status: **needs_human** — report to user for guidance |

## Fast Mode

When Fast Mode is active, this workflow is **skipped entirely**. Compilation (7.1) and quality check (7.2) still run, but visual review (7.3) is bypassed to save tokens.

## Related

- `references/visual-review.md` — Full rubric with Hard/Soft rules and quantified thresholds
- `references/executors/canvas.md` — P0-P3 quality checklist (canvas-specific subset)
- `references/shared-standards.md` — TCS rules and Typst technical constraints
