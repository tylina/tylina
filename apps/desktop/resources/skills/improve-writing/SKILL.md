---
name: improve-writing
description: Improve selected or current Typst writing for clarity, flow, grammar, and tone without changing its supported meaning or document structure.
---

# Improve Writing

1. Reread the current source and treat the attached target as the primary scope.
2. Preserve the author's claims, terminology, labels, references, facts, and intended tone.
3. Improve clarity, paragraph flow, grammar, concision, and reader-facing transitions.
4. Do not broaden the edit, invent support, or normalize unrelated Typst source.
5. Follow the loaded `typst-authoring` Skill for semantic markup and editing safety.
6. After changing source, call `tylina_validate_document` and resolve relevant structured
   diagnostics before claiming success.
