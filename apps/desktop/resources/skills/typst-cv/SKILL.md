---
name: typst-cv
description: Create or improve truthful, editable professional resumes and academic CVs in Typst using reviewed templates, real source material, and document-level visual and extraction checks.
---

# Typst CV

Compose this Skill with Typst Authoring. A CV is a print document, not a slide deck.

## Entry Mode

- `write`: create or improve a professional resume, student resume, research-industry CV, or
  academic CV. Run the shared workspace intent gate first. Preserve existing authored content by
  default; a populated source may be continued, explicitly overwritten, or left intact while a
  distinct entry is created and selected through `tylina_set_main_file`.

## Workflow

1. Establish the target role or application, document type, allowed length, language, and supplied
   evidence. Never invent dates, credentials, metrics, publications, affiliations, or skills.
2. Read
   `typst-slides/references/seaslides/references/scenarios/cv.md` for the detailed workflow.
   In that upstream reference, resolve `templates/scenarios/cv` as `_shared/scenarios/cv`.
3. Read `_shared/scenarios/cv/index.json`. Choose a reviewed entry from its declared metadata,
   then call `tylina_list_templates` with category `cv` and inspect the exact
   `tylina:scenario/cv/...` spec. Do not infer a template API from its name or screenshot.
4. Materialize the selected template with `tylina_materialize_template`. Use its returned
   destination and entrypoint; do not transcribe the demo or claim that inspection applied it.
5. Replace sample facts with verified user material while preserving the package's documented API
   and design language. Keep editable facts and ordering in Typst source, not YAML or generated
   code. Do not add hidden keywords or invisible text.
6. Validate the selected entry, render every page, inspect links and page flow, and check extracted
   PDF text order when export is available. Report unresolved facts, fonts, packages, page count,
   and checks actually completed.

If a SeaSlides helper is useful, the upstream reference's scripts directory means
`<skillsRoot>/typst-slides/scripts`. Read `typst-slides/scripts/TYLINA.md` first and use the
current workspace only. Tylina MCP validation, rendering, main-file selection, and export remain
primary.

## Non-negotiables

- Keep `.typ` files as the editable source of truth; do not default to a YAML-first CV system.
- Preserve approved personal data and source truth. Never add fabricated or hidden content.
- Prefer a clear logical reading order unless the application explicitly favors a visual layout.
- Compile and inspect every page; compilation alone does not prove readable layout or extraction.
