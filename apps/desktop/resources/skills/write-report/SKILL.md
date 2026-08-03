---
name: write-report
description: Create or improve a coherent Typst report with evidence-aware sections, preserved attribution, and conclusions supported by the supplied material.
---

# Write Report

1. Establish the report's purpose, audience, scope, evidence, and required deliverable.
2. Separate observations, findings, interpretation, recommendations, and unresolved questions.
3. Preserve source attribution and never invent measurements, evidence, citations, or outcomes.
4. Reuse the workspace's document structure and follow the loaded `typst-authoring` Skill.
5. Keep reusable styles separate from one-off content and preserve unrelated resources.
6. Call `tylina_validate_document`, then `tylina_render_summary` after any source change.
7. Inspect affected pages with overview and page rendering for overflow, collisions, contrast,
   missing content, and unexpected pagination.
