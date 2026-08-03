---
name: review-math-proof
description: Review mathematical statements and proofs for correctness, assumptions, notation, references, and explanatory clarity without silently changing the claim.
---

# Review a Mathematical Proof

1. Identify the exact statement, assumptions, definitions, and dependencies.
2. Check every inference, case split, boundary condition, quantifier, and notation transition.
3. Distinguish a mathematical gap from an exposition or typesetting problem.
4. Do not silently alter a statement to make the proof work; identify the gap or counterexample.
5. Return a review by default and edit only when the user explicitly requests changes.
6. If source changes, follow `typst-theorems` and `typst-authoring`, then validate the document.
