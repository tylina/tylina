# Scenario: Academic Poster (peace-of-posters)

> When the user's request is about creating a **poster** (academic poster, conference poster, research poster), use the `peace-of-posters` Typst package instead of the standard Touying slide pipeline.

## Contents

- [Pipeline mapping](#pipeline-mapping)
- [Source intake](#step-a-source-intake)
- [Project initialization](#step-b-project-init)
- [Design confirmations](#step-c-design-confirmations-simplified)
- [Figure handling](#step-d-figure-handling-conditional)
- [Compile and visual review](#step-e-compile--quality-check--visual-review)
- [Package, concepts, and setup](#package)
- [Layouts, themes, and API](#available-layouts)
- [Content organization and balancing](#content-organization-patterns)
- [Complete example and separation](#complete-example-conference-poster)
- [Quality requirements and pitfalls](#p0--absolute-requirements-violating-any--unusable-poster)
- [YOLO defaults](#yolo-mode-defaults)

## Pipeline Mapping

This scenario reuses Steps from the main SKILL.md pipeline in a simplified form:

| Main Pipeline Step | Poster Equivalent | Notes |
|-------------------|-------------------|-------|
| Step 1: Source Processing | **Step A: Source Intake** | Paper PDF/LaTeX/abstract parsing |
| Step 2: Project Init | **Step B: Project Init** | Standard `project_manager.py init` |
| Step 4: Strategist | **Step C: Design Confirmations** | Simplified — 5 confirmations |
| Step 5: Images | **Step D: Figure Handling** | User-provided research figures |
| Step 7: Compile + Review | **Step E: Compile + Quality + Visual Review** | Standard compile pipeline |

---

## Step A: Source Intake

**GATE**: User has provided research content (any form: paper PDF, LaTeX source, abstract, Markdown notes, or verbal description).

| User Provides | Action |
|---------------|--------|
| Paper PDF | `python3 ${SKILL_DIR}/scripts/source_to_md/pdf_to_md.py <file> --images all` |
| LaTeX / .tex source | `python3 ${SKILL_DIR}/scripts/source_to_md/doc_to_md.py <file>` |
| DOCX (paper draft) | `python3 ${SKILL_DIR}/scripts/source_to_md/doc_to_md.py <file>` |
| Markdown / abstract | Read directly |
| Verbal description | Ask structured questions (see below) |

### Structured Information Gathering

If the user provides insufficient information, gather:

**Required:**
- Title
- Author(s) and affiliation(s)
- At least a clear description of: problem, method, results

**Standard academic poster sections:**
- Introduction / Background / Motivation
- Methods / Approach
- Results / Findings (tables, figures, key numbers)
- Conclusions / Discussion
- References (key citations)
- Acknowledgments (funding, collaborators)

**Also ask:**
- Conference name and deadline (affects paper size requirements)
- Logo files (institution, lab, sponsor)
- Figures/charts to include (file paths)

**Source content ready -> Step B**

---

## Step B: Project Init

**GATE**: Source content is ready.

```bash
python3 ${SKILL_DIR}/scripts/project_manager.py init <project_name>
```

If user provided source files:
```bash
python3 ${SKILL_DIR}/scripts/project_manager.py import-sources <project_path> <source_files...>
```

Copy any figures, logos, or images to `<project_path>/assets/`.

**Project structure created -> Step C**

---

## Step C: Design Confirmations (Simplified)

**GATE**: Project directory ready.

BLOCKING: Present all 5 confirmations as a single bundle, then STOP and WAIT for user response.

### 1. Paper Size & Orientation

| Size | Dimensions | When |
|------|-----------|------|
| A0 Portrait (default) | 36in x 48in | Most conferences |
| A0 Landscape | 48in x 36in | Some engineering venues |
| A1 Portrait | 24in x 36in | Smaller conferences, workshops |
| Custom | User-specified | Venue-specific requirements |

### 2. Column Layout

| Layout | When |
|--------|------|
| 2 columns (default) | Standard research poster |
| 3 columns | Dense content, multiple experiments |
| Asymmetric (e.g., 2fr + 3fr) | Methods-heavy or results-heavy posters |

### 3. Color Theme

Present options based on context:
- **Match institution colors** — Ask for university/lab brand colors
- **Built-in themes**: `default`, `uni-fr`, `psi-ch`, `uq`
- **Custom theme** — Professional academic colors (recommend: dark header + white body)

### 4. Typography

| Element | Recommendation |
|---------|---------------|
| Body font | `"Arial"`, `"Helvetica"`, or `"Noto Sans"` |
| Heading font | Same as body (sans-serif for readability at distance) |
| Body size | Controlled by layout preset (A0: 33pt, A1: 27pt) |

### 5. Content Density

- **Standard** (recommended) — Full content coverage with large figures, generous internal padding (`inset: 1.2em`+), and NO empty gaps. "Standard" does NOT mean sparse — the page must still be filled top-to-bottom.
- **Dense** — More text, smaller figures, comprehensive detail (for content-heavy papers)
- **Minimal** — Maximum figures, minimal text, "billboard" approach

> **Regardless of density choice**: The poster must NEVER have ragged/uneven bottom whitespace. All available page area must be used. Adjust content volume, figure sizes, leading, and inset to fill the page completely.

**Design confirmations received -> Step D**

---

## Step D: Figure Handling (Conditional)

**GATE**: Design confirmed. User has research figures/charts to include.

> Skip to Step E if no figures are needed (rare for academic posters).

1. **Inventory figures**: Use `python3 ${SKILL_DIR}/scripts/source_inventory.py <project_path>` to list assets
2. **Analyze images**: `python3 ${SKILL_DIR}/scripts/analyze_images.py <project_path>/assets` — understand dimensions and content
3. **Plan placement**: Map figures to poster sections (Results typically gets most figures)
4. **Format check**: Ensure figures are high-resolution (at poster print sizes, 150+ DPI minimum)

If user needs AI-generated diagrams or illustrations:
```bash
python3 ${SKILL_DIR}/scripts/image_gen.py --check-available
python3 ${SKILL_DIR}/scripts/image_gen.py "prompt" --aspect_ratio 16:9 --image_size 1K -o <project_path>/assets
```

**Figures ready (or skipped) -> Step E**

---

## Step E: Compile + Quality Check + Visual Review

**GATE**: `main.typ` generated (see Generation section below).

### E.1 — Compile

```bash
python3 ${SKILL_DIR}/scripts/typst_compiler.py <project_path> --all
```

Produces:
- `output/slides.pdf` — The poster PDF (single page)
- `output/pngs/slide_01.png` — PNG preview
- `output/overview.png` — Same as slide_01 for single-page poster

**⚠️ P0 — Page Count Validation**: After compilation, check that `output/pngs/` contains **exactly 1 PNG** (`slide_01.png` only). If there is `slide_02.png` or more, the poster content has **overflowed** onto multiple pages — this is a critical failure. Fix by: reducing content, decreasing font sizes/inset, reducing figure sizes, or increasing page margins. A poster MUST be exactly 1 page.

### E.2 — Quality Check

```bash
python3 ${SKILL_DIR}/scripts/typst_quality_checker.py <project_path>
```

Check for: text overflow (boxes exceeding page bounds), unknown fonts, image path errors.

### E.3 — Visual Review

Read `<project_path>/output/slide_01.png` and verify:

| Check | What to Look For |
|-------|-----------------|
| **Overflow** | Text or figures cut off at box/page boundaries |
| **Readability** | Body text large enough for 1-2m viewing distance |
| **Hierarchy** | Title > Section headings > Body text, clear visual flow |
| **Balance** | Columns roughly equal height, no massive empty spaces |
| **Figures** | High resolution, properly captioned, appropriately sized |
| **Flow** | Logical reading order (top-left to bottom-right within columns) |
| **Completeness** | All sections present, references included, logos visible |

**If issues found**: Fix -> re-compile -> re-review (max 3 iterations).

### E.4 — Final Export

PDF at `<project_path>/output/slides.pdf`. This is the print-ready file.

---

## Package

```typst
#import "@preview/peace-of-posters:0.6.0": *
```

## Core Concepts

A poster is a **single-page** document with a structured layout of boxes:

- **title-box** — Main heading with title, authors, institutes, logo, background
- **column-box** — Content sections (Introduction, Methods, Results, etc.)
- **bottom-box** — Footer (contact info, acknowledgments)
- **common-box** — Generic box (heading-only or body-only)

## Setup Pattern

```typst
#import "@preview/peace-of-posters:0.6.0": *

// Page setup (typically A0 portrait for conferences)
#set page(width: 36in, height: 48in, margin: 1.5in, fill: white)
#set text(font: "Arial", fill: black)

// Layout (controls font sizes for different elements)
#set-poster-layout(layout-a0)

// Theme (controls box colors, strokes, fills)
#set-theme(uni-fr)  // or define a custom theme dict

// Spacing (must set in 3 places)
#let box-spacing = 1.2em
#set columns(gutter: box-spacing)
#set block(spacing: box-spacing)
#update-poster-layout(spacing: box-spacing)
```

## Available Layouts

| Layout | Paper | Body Size | Heading Size | Title Size |
|--------|-------|-----------|--------------|------------|
| `layout-a0` | A0 | 33pt | 50pt | 75pt |
| `layout-a1` | A1 | 27pt | 41pt | 61pt |
| `layout-a2` | A2 | 20pt | 31pt | 47pt |
| `layout-a3` | A3 | 14pt | 22pt | 32pt |
| `layout-a4` | A4 | 8pt | 12pt | 18pt |

## Theme Structure

A theme is a dictionary controlling box styling:

```typst
#let my-theme = (
  "body-box-args": (inset: 1.2em, width: 100%, fill: white, stroke: none),
  "body-text-args": (fill: black),
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1d154d"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1d154d")),
  "title-text-args": (fill: white, weight: "bold"),
)
#set-theme(my-theme)
```

Built-in themes: `default`, `uni-fr`, `psi-ch`, `uq`

### Color Theme Gallery (6 Academic Themes)

```typst
// Theme 1: Classic Navy (STEM, General)
#let theme-navy = (
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1a365d"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "body-box-args": (inset: 1.2em, width: 100%, fill: white, stroke: none),
  "body-text-args": (fill: black),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1a365d")),
  "title-text-args": (fill: white, weight: "bold"),
)

// Theme 2: Forest Green (Biology, Environmental Science)
#let theme-forest = (
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1a4d2e"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "body-box-args": (inset: 1.2em, width: 100%, fill: rgb("#f0fdf4"), stroke: 0.5pt + rgb("#86efac")),
  "body-text-args": (fill: rgb("#14532d")),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1a4d2e")),
  "title-text-args": (fill: white, weight: "bold"),
)

// Theme 3: Burgundy (Humanities, Social Science)
#let theme-burgundy = (
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#7f1d1d"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "body-box-args": (inset: 1.2em, width: 100%, fill: rgb("#fef2f2"), stroke: 0.5pt + rgb("#fca5a5")),
  "body-text-args": (fill: rgb("#1c1917")),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#7f1d1d")),
  "title-text-args": (fill: white, weight: "bold"),
)

// Theme 4: Charcoal/Indigo (CS, AI, Engineering)
#let theme-charcoal = (
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1e1b4b"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "body-box-args": (inset: 1.2em, width: 100%, fill: rgb("#f5f3ff"), stroke: 0.5pt + rgb("#a78bfa")),
  "body-text-args": (fill: rgb("#1f2937")),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#1e1b4b")),
  "title-text-args": (fill: white, weight: "bold"),
)

// Theme 5: Teal (Health Sciences, Medicine)
#let theme-teal = (
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#134e4a"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "body-box-args": (inset: 1.2em, width: 100%, fill: rgb("#f0fdfa"), stroke: 0.5pt + rgb("#5eead4")),
  "body-text-args": (fill: rgb("#1c1917")),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#134e4a")),
  "title-text-args": (fill: white, weight: "bold"),
)

// Theme 6: Warm Gold (Economics, Business, Policy)
#let theme-gold = (
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#78350f"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "body-box-args": (inset: 1.2em, width: 100%, fill: rgb("#fffbeb"), stroke: 0.5pt + rgb("#fcd34d")),
  "body-text-args": (fill: rgb("#1c1917")),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#78350f")),
  "title-text-args": (fill: white, weight: "bold"),
)
```

### Box Decoration Options

Five body-box style variations to choose from:

```typst
// Style 1: Clean (no border, white fill) — default
"body-box-args": (inset: 1.2em, width: 100%, fill: white, stroke: none)

// Style 2: Rounded with subtle shadow (card-style, elevated)
"body-box-args": (inset: 1.2em, width: 100%, fill: white, stroke: 1pt + luma(230), radius: 8pt)

// Style 3: Bordered with subtle fill
"body-box-args": (inset: 1.2em, width: 100%, fill: rgb("#fafbfc"), stroke: 1pt + rgb("#d1d5db"), radius: 4pt)

// Style 4: Minimal rules (top+bottom borders only)
"body-box-args": (
  inset: 1.2em, width: 100%, fill: none,
  stroke: (top: 0.5pt + luma(200), bottom: 0.5pt + luma(200), rest: none)
)

// Style 5: Accent-top (colored top border, light stroke elsewhere)
"body-box-args": (
  inset: 1.2em, width: 100%, fill: white,
  stroke: (top: 3pt + rgb("#2563eb"), rest: 0.5pt + luma(220))
)
```

## Key API

### title-box

```typst
#title-box(
  "Poster Title Here",
  subtitle: "Optional Subtitle",
  authors: "Author One#super('1'), Author Two#super('2')",
  institutes: "#super('1')University A, #super('2')University B",
  keywords: [keyword1, keyword2, keyword3],
  logo: image("assets/logo.png", width: 5cm),
)
```

> The title-box background color comes from `title-box-args.fill` in the theme dict. No need to pass a separate `background` parameter for solid colors.

> **Important**: For title-box backgrounds, you can either rely on the `title-box-args` fill in the theme (recommended — simplest approach), or pass `background: block(fill: ..., width: 100%, height: 100%)`. Do NOT use `rect()` which doesn't fill properly. **Warning**: If using the `background` parameter with `height: 100%`, it may expand to full page height in some versions. The safest approach is to omit `background` entirely and let `title-box-args.fill` handle the coloring.

### column-box

```typst
#column-box(heading: "INTRODUCTION")[
  #set par(justify: true)
  Your content here. Supports all Typst content: equations, figures, tables, etc.
]
```

### Multi-column layout

```typst
#columns(2, [
  #column-box(heading: "LEFT SECTION")[Content left]
  #colbreak()
  #column-box(heading: "RIGHT SECTION")[Content right]
])
```

### Variable-width columns

```typst
#grid(
  columns: (2fr, 3fr),
  gutter: box-spacing,
  box(width: 100%)[#column-box(heading: "Narrow")[...]],
  box(width: 100%)[#column-box(heading: "Wide")[...]],
)
```

### bottom-box

```typst
#bottom-box(
  logo: image("assets/uni-logo.png", width: 8cm),
)[
  *Contact:* email\@university.edu | https://mysite.com
]
```

### stretch-to-next

Fill remaining vertical space:

```typst
#column-box(heading: "Stretch", stretch-to-next: true)[
  This box stretches to fill remaining vertical space.
]
```

## Content Organization Patterns

### Three-Line Table (Academic Style)

Academic posters use three-line tables (top rule, header separator, bottom rule) rather than full-grid borders. Define a reusable function:

```typst
#let three-line-table(..args) = table(
  stroke: none,
  align: center + horizon,
  inset: (x: 12pt, y: 8pt),
  table.hline(stroke: 1.5pt),
  table.hline(y: 1, stroke: 0.75pt),
  ..args,
  table.hline(stroke: 1.5pt),
)
```

Usage:

```typst
#figure(
  three-line-table(
    columns: 4,
    [*Method*], [*Accuracy*], [*F1 Score*], [*Latency (ms)*],
    [Baseline], [78.2%], [0.762], [45.3],
    [Method A], [82.1%], [0.814], [38.7],
    [*Ours*], [*85.7%*], [*0.843*], [*32.1*],
  ),
  caption: [Performance comparison on the benchmark dataset.],
)
```

Alternative: use `@preview/tablem:0.3.0` for markdown-syntax three-line tables:

```typst
#import "@preview/tablem:0.3.0": three-line-table

#figure(
  three-line-table[
    | *Method* | *Accuracy* | *F1 Score* | *Latency* |
    | :------: | :--------: | :--------: | :-------: |
    | Baseline | 78.2%      | 0.762      | 45.3 ms   |
    | *Ours*   | *85.7%*    | *0.843*    | *32.1 ms* |
  ],
  caption: [Comparison results.],
)
```

### Key-Finding Highlight Box

Use a colored highlight block to draw attention to primary results:

```typst
#let key-finding(body) = block(
  width: 100%,
  inset: 12pt,
  radius: 4pt,
  fill: rgb("#e8f4fd"),
  stroke: 1pt + rgb("#2563eb"),
)[#set text(weight: "bold"); #body]
```

Usage inside a column-box:

```typst
#column-box(heading: "RESULTS")[
  Our method achieves state-of-the-art performance:

  #key-finding[
    85.7% accuracy (+7.5% over baseline) with 29% faster inference
  ]

  Detailed comparison in Table 1 below.
]
```

### Result-Number Callout

Large KPI-style numbers for immediate visual impact:

```typst
#let result-number(value, label) = align(center, stack(
  spacing: .8em,
  text(size: 72pt, weight: "bold", fill: rgb("#2563eb"), value),
  text(size: 24pt, fill: luma(100), label),
))
```

Usage as a metrics row:

```typst
#column-box(heading: "KEY RESULTS")[
  #grid(
    columns: (1fr, 1fr, 1fr),
    gutter: 1em,
    result-number[85.7%][Accuracy],
    result-number[0.843][F1 Score],
    result-number[32ms][Latency],
  )
]
```

### Bullet vs Flowing Text Guidance

| Section | Recommended Format | Rationale |
|---------|-------------------|-----------|
| Introduction | Flowing paragraphs | Sets context narratively |
| Methods | Mixed: paragraphs + numbered steps | Describes process |
| Results | Bullets + tables + highlight boxes | Quick scanning |
| Conclusions | Numbered list (enum) | Distinct takeaways |
| Acknowledgments | Single paragraph | Brief, compact |
| References | Numbered list, small font | Dense but scannable |

## Full-Canvas Balancing (P0 — MANDATORY)

> **A poster with uneven or ragged bottom whitespace is UNACCEPTABLE.** The page must feel completely filled from top to bottom, and both columns must meet the same lower boundary above the footer.

### Give Stretch to Height-Owning Regions

In `peace-of-posters` 0.6.0, `stretch-to-next: true` expands a box toward the next available boundary. Use it on the **final box in each column**, but choose final boxes that can legitimately own variable height: Methods, Results, Conclusions, or a major figure region. Do not stretch compact References or Acknowledgments into large empty panels merely because they happen to be last.

If compact metadata would otherwise be last, move it into the full-width bottom band or recompose the columns so a semantically rich region is last:

```typst
#columns(2, [
  #column-box(heading: "INTRODUCTION")[...]
  #column-box(heading: "METHODS", stretch-to-next: true)[
    // Method diagram, workflow, or experimental setup owns the flexible height.
    ...
  ]

  #colbreak()

  #column-box(heading: "RESULTS")[...]
  #column-box(heading: "CONCLUSIONS", stretch-to-next: true)[
    // Key findings and next-step visual own the flexible height.
    ...
  ]
])

#bottom-box()[
  #grid(
    columns: (1fr, 1fr),
    gutter: 1em,
    [*References* — compact citations],
    [*Acknowledgments* — compact funding and credits],
  )
]
```

### Content Balancing Techniques

When the source-grounded content fills unevenly:

1. Move complete sections between columns until their natural heights are close.
2. Let a meaningful figure, table, workflow, or results region grow within its readable range.
3. Make the final height-owning box in each column stretch to the shared lower boundary.
4. Keep References, Acknowledgments, affiliations, and contact details compact in a metadata band.
5. If the paper format or column count is wrong for the material, change the layout rather than fabricating content.

Set global margin and `box-spacing` for legibility and consistent rhythm. Do not inflate padding, paragraph leading, font size, or prose solely to consume empty height.

## Complete Example (Conference Poster)

```typst
#import "@preview/peace-of-posters:0.6.0": *
#import "@preview/mitex:0.2.7": *

#set page(width: 36in, height: 48in, margin: 1.5in, fill: white)
#set text(fill: black, font: "Montserrat")
#set-poster-layout(layout-a0)

#let theme = (
  "body-box-args": (inset: 1.2em, width: 100%, fill: white, stroke: none),
  "body-text-args": (fill: black),
  "heading-box-args": (inset: 1.2em, width: 100%, fill: rgb("#2c3e50"), stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "title-box-args": (inset: 1.2em, width: 100%, fill: rgb("#2c3e50")),
  "title-text-args": (fill: white, weight: "bold"),
)
#set-theme(theme)

#set text(size: layout-a0.at("body-size"))
#let box-spacing = 1.2em
#set columns(gutter: box-spacing)
#set block(spacing: box-spacing)
#update-poster-layout(spacing: box-spacing)

// --- Reusable Patterns ---

#let three-line-table(..args) = table(
  stroke: none,
  align: center + horizon,
  inset: (x: 12pt, y: 8pt),
  table.hline(stroke: 1.5pt),
  table.hline(y: 1, stroke: 0.75pt),
  ..args,
  table.hline(stroke: 1.5pt),
)

#let key-finding(body) = block(
  width: 100%,
  inset: 12pt,
  radius: 4pt,
  fill: rgb("#e8f4fd"),
  stroke: 1pt + rgb("#2563eb"),
)[#set text(weight: "bold"); #body]

#let result-number(value, label) = align(center, stack(
  spacing: .8em,
  text(size: 72pt, weight: "bold", fill: rgb("#2563eb"), value),
  text(size: 24pt, fill: luma(100), label),
))

// --- Poster Content ---

#title-box(
  "Your Research Title: A Study of Something Important",
  authors: "Jane Smith#super('1'), John Doe#super('2')",
  institutes: [#super("1")Department of CS, University A #h(2em) #super("2")Lab of AI, University B],
  keywords: [Machine Learning, NLP, Evaluation],
)
// Deliberate poster-level separation between the title band and column canvas.
#v(0.5in)

#columns(2, [
  #column-box(heading: "INTRODUCTION")[
    #set par(justify: true)
    Background and motivation for your research. Explain the problem
    and why it matters to the community.
  ]

  #column-box(heading: "METHODS", stretch-to-next: true)[
    #set par(justify: true)
    Describe your methodology, experimental setup, and key design choices.

    #mitex(`f(x) = \sum_{i=1}^n w_i \cdot x_i + b`)
  ]

  #colbreak()

  #column-box(heading: "RESULTS")[
    #set par(justify: true)

    #key-finding[
      85.7% accuracy (+7.5% over baseline) with 29% faster inference
    ]

    #figure(
      three-line-table(
        columns: 3,
        [*Model*], [*Accuracy*], [*F1*],
        [Baseline], [78.2], [0.76],
        [Ours], [*85.7*], [*0.84*],
      ),
      caption: [Performance comparison on benchmark dataset.],
    )
  ]

  #column-box(heading: "CONCLUSIONS", stretch-to-next: true)[
    #set par(justify: true)
    + *Contribution 1*: We propose a novel approach achieving state-of-the-art
    + *Contribution 2*: Significant efficiency gains over prior work
    + *Future work*: Extension to multi-modal settings
  ]

])

#bottom-box()[
  #stack(spacing: .8em,
    grid(
      columns: (1fr, 1fr),
      gutter: 1em,
      [#set text(size: 28pt) *References* — [1] Author et al. (2024). _Title_. Conference.],
      [#set text(size: 28pt) *Acknowledgments* — Supported by Grant \#12345.],
    ),
    align(center, text(size: 36pt)[*Contact:* jane.smith\@university.edu | github.com/janesmith]),
  )
]
```

## Template-Content Separation for Posters

> [!CAUTION]
> Even though posters use `peace-of-posters` (not Touying), the **Template-Content Separation** principle STILL applies. Benchmark analysis shows ALL models put theme colors inline as `rgb("...")` in main.typ — this is a violation.

**Poster TCS architecture:**

| File | Contains | Does NOT Contain |
|------|----------|------------------|
| `template.typ` | `palette` dictionary, helper functions (`three-line-table`, `key-finding`, `result-number`), theme dictionary | Slide content, section text |
| `main.typ` | `#import "template.typ": *`, content in `column-box[...]`, figures, text | Raw `rgb("...")` calls, ad-hoc styled blocks, helper function definitions |

**Example `template.typ` for posters:**

```typst
// template.typ — Poster theme definition
#let palette = (
  primary: rgb("#2c3e50"),
  secondary: rgb("#34495e"),
  accent: rgb("#3498db"),
  paper: white,
  text: black,
)

#let theme = (
  "body-box-args": (inset: 1.2em, width: 100%, fill: palette.paper, stroke: none),
  "body-text-args": (fill: palette.text),
  "heading-box-args": (inset: 1.2em, width: 100%, fill: palette.primary, stroke: none),
  "heading-text-args": (fill: white, weight: "bold"),
  "title-box-args": (inset: 1.2em, width: 100%, fill: palette.primary),
  "title-text-args": (fill: white, weight: "bold"),
)

#let three-line-table(headers, ..rows) = { /* ... */ }
#let key-finding(body) = { /* ... */ }
#let result-number(value, label) = { /* ... */ }
```

**Example `main.typ`:**

```typst
#import "@preview/peace-of-posters:0.6.0": *
#import "template.typ": *

#set page(width: 36in, height: 48in, margin: 1.5in, fill: palette.paper)
#set text(fill: palette.text, font: "Montserrat")
#set-poster-layout(layout-a0)
#set-theme(theme)

// Content uses palette references and imported helpers — NO inline rgb()
```

## P0 — ABSOLUTE REQUIREMENTS (violating any = unusable poster)

These are non-negotiable. Every generated poster MUST satisfy all P0 rules:

0. **EXACTLY 1 PAGE.** After compilation, `output/pngs/` must contain only `slide_01.png`. If `slide_02.png` exists, content has overflowed — reduce content/fonts/figures/inset until everything fits on a single page. Multi-page posters are UNUSABLE.

1. **NO uneven bottom whitespace.** The poster MUST fill the page completely from top to bottom. Columns must meet the same lower boundary with no visible gap above the bottom-box. Rebalance source-grounded sections and figures, then use `stretch-to-next: true` on a semantically rich final box in BOTH columns. Keep compact metadata in the bottom band; never fabricate prose or inflate inset, leading, or font size solely to fill space.

2. **NO tiny text.** All body text must use at least the layout-preset body-size (33pt for A0). Tables must use `inset: (x: 16pt, y: 12pt)` minimum. Heading boxes must use `inset: 1.2em` minimum. Body boxes must use `inset: 1.2em` minimum. If in doubt, go LARGER. **NEVER use inset values below 1.0em for any poster box.**

3. **Content fills every section.** Each column-box should feel dense and purposeful. A compact section must remain compact: merge it with a related section, move it to the metadata band, or let a richer adjacent region own the stretch. Never turn one short sentence into a giant panel or invent unsupported content.

4. **Title background fills completely.** Use `block(fill: ..., width: 100%, height: 100%)` — never `rect()`.

5. **Relevant images accounted for.** Include user-required and content-relevant figures. Record why other assets are intentionally excluded instead of forcing irrelevant images into the poster.

## P1 — HIGH PRIORITY (violating = poor quality)

1. **Table inset must be generous.** Always use `inset: (x: 16pt, y: 12pt)` minimum for three-line-tables. Cramped tables are unreadable at poster viewing distance.

2. **Box heading inset: 1.2em minimum.** The heading text should never touch the box edges. Values like 0.7em or 0.8em are TOO SMALL for poster scale.

3. **Body box inset: 1.2em minimum.** Content must have breathing room inside boxes. **NEVER use inset below 1.0em** — values of 0.5em-0.8em create cramped, unreadable content at poster viewing distance. Even inline blocks within column-boxes should use `inset: 1.0em` minimum.

4. **box-spacing: 1.2em minimum.** The gap between boxes must provide clear visual separation. Set all three spacing locations: `columns(gutter:)`, `block(spacing:)`, AND `update-poster-layout(spacing:)` to the same value.

4. **Visual hierarchy is obvious.** Title > Section headings > Body text, with clear size contrast between each level.

5. **Figures are large.** Research figures should use `width: 90-100%` of their column. Small figures at poster scale become unreadable.

6. **Key results use callout patterns.** Use `key-finding` blocks and `result-number` callouts to make primary findings scannable from 2 meters away.

## P2 — STANDARD QUALITY

1. Use `#set par(justify: true)` inside boxes for clean text alignment
2. Use `#set text(size: 28pt)` locally for references only (never for main body)
3. Figures work normally inside column-box bodies
4. Poster is always a single page — no page breaks
5. Always define `three-line-table` at the top of the file and use it for all data tables
6. Use `key-finding` blocks to highlight primary results for viewers scanning from a distance
7. QR codes can be added with `#image("assets/qr.png", width: 3cm)` in the bottom-box
8. Use `block(fill: ...)` for title-box backgrounds, never `rect(fill: ...)`

## Common Pitfalls

| Issue | Cause | Fix |
|-------|-------|-----|
| **Ragged bottom whitespace** | Columns end at different heights | Rebalance real sections and figures; make a semantically rich final box in BOTH columns use `stretch-to-next: true` |
| Title background not filling | Using `rect()` instead of `block()` | Replace with `block(fill: ..., width: 100%, height: 100%)` |
| Text too small at print | Using wrong layout preset | Match `layout-*` to actual paper size |
| Columns uneven height | Content imbalance or the wrong box owns stretch | Recompose the columns, then stretch a height-owning final box in BOTH columns |
| Figures blurry | Low-resolution source | Ensure 150+ DPI at poster dimensions |
| Box spacing inconsistent | Not setting all 3 spacing locations | Set `columns(gutter:)`, `block(spacing:)`, AND `update-poster-layout(spacing:)` |
| Tables have full grid borders | Using `stroke: 0.5pt` on table | Use `three-line-table` function with `stroke: none` + `table.hline()` |
| Key results not prominent | Uniform text styling | Use `key-finding` highlight boxes and `result-number` callouts |
| One column much shorter | Unbalanced content distribution | Move a complete section or meaningful figure, then let the final rich region own the remaining height |
| **Tables feel cramped** | `inset` too small | Use `inset: (x: 16pt, y: 12pt)` minimum |
| **Heading text touches edges** | `inset` in heading-box-args too small | Use `inset: 1.2em` minimum |
| **Body content cramped** | `inset` in body-box-args below 1.0em | Use `inset: 1.2em` for body boxes; NEVER below 1.0em |
| **Inline blocks cramped** | Custom blocks inside column-box use tiny inset (0.3em-0.6em) | Use `inset: 1.0em` minimum for ALL blocks, including inline ones |
| **Sparse boxes** | Compact metadata was stretched or isolated | Keep it compact in the footer, or merge it with a related section without inventing content |

## YOLO Mode Defaults

When the user triggers YOLO mode for poster generation:
- Size: A0 Portrait (36in x 48in)
- Layout: 2 columns
- Theme: Custom dark navy header + white body (body-box inset: 1.2em, heading-box inset: 1.2em)
- Font: Arial or Liberation Sans
- Structure: Title -> [Introduction + Methods(stretch) | Results + Conclusions(stretch)] -> compact References + Acknowledgments + Contact footer
- Figures: Include relevant and user-required assets at width: 90-100%; record intentional exclusions
- Tables: Always use `three-line-table` with `inset: (x: 16pt, y: 12pt)` — academic style
- Layout filling: `stretch-to-next: true` on a semantically rich final box in BOTH columns; compact metadata stays in the footer
- **P0 check**: NO bottom whitespace. Page must be filled top-to-bottom with source-grounded content; recompose sections and figures rather than padding or prose inflation.
