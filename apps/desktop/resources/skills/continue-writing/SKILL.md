---
name: continue-writing
description: Continue a Typst document from an attached insertion point or selection while matching the surrounding voice, terminology, and semantic structure.
---

# Continue Writing

1. Reread the persisted file around the attached target because captured context can be stale.
2. Infer the local purpose, voice, terminology, tense, hierarchy, labels, and reference style.
3. Add only the content needed by the user request. Do not rewrite unrelated material.
4. Preserve valid Typst structure and reuse existing semantic patterns from the document.
5. Follow the loaded `typst-authoring` Skill for source safety and package rules.
6. After changing source, call `tylina_validate_document` and resolve relevant structured
   diagnostics before claiming success.

Keep unsupported facts, citations, results, or conclusions explicit instead of inventing them.
