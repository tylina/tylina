---
name: typst-diagnostics
description: Diagnose Typst failures from real structured compiler evidence, trace the owning source boundary, and make only the smallest requested fix.
---

# Typst Diagnostics

1. Call `tylina_validate_document` before diagnosing.
2. Use structured severity, message, hints, file, and source range; never parse error strings
   to guess a file or range.
3. Reread the owning source and inspect package or provider boundaries relevant to the failure.
4. Explain the root cause and distinguish syntax, semantic, resource, package, and layout issues.
5. Do not rewrite unrelated source or guess a Typst or package API.
6. If the user asks for a fix, follow `typst-authoring`, apply the smallest change, and validate again.
7. When pagination or layout changes, also inspect the rendered summary and affected pages.
