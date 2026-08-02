# Scenario: CV / Resume (RenderCV)

> When the user's request is about creating a **CV**, **resume**, **curriculum vitae**, or **个人简历**, use the RenderCV approach — a YAML-driven CV generator that outputs professional Typst/PDF documents.

## Contents

- [Pipeline mapping](#pipeline-mapping)
- [Source intake](#step-a-source-intake)
- [Project initialization](#step-b-project-init)
- [Design confirmations](#step-c-design-confirmations-simplified)
- [Photo handling](#step-d-photo-handling-conditional)
- [Compile and visual review](#step-e-compile--quality-check--visual-review)
- [Package and YAML input](#package)
- [Design customization](#design-customization)
- [Complete Typst output](#complete-typst-output-example)
- [Icon strategy and tips](#icon-strategy-for-cv-headers)
- [YOLO defaults](#yolo-mode-defaults)

## Pipeline Mapping

This scenario reuses Steps from the main SKILL.md pipeline in a simplified form:

| Main Pipeline Step | CV Equivalent | Notes |
|-------------------|---------------|-------|
| Step 1: Source Processing | **Step A: Source Intake** | PDF/DOCX/LinkedIn parsing |
| Step 2: Project Init | **Step B: Project Init** | Standard `project_manager.py init` |
| Step 4: Strategist | **Step C: Design Confirmations** | Simplified — 4 confirmations, not 9 |
| Step 5: Images | **Step D: Photo Handling** | Headshot only |
| Step 7: Compile + Review | **Step E: Compile + Quality + Visual Review** | Standard compile pipeline |

---

## Step A: Source Intake

🚧 **GATE**: User has provided CV content (any form: existing PDF, DOCX, LinkedIn URL, Markdown, or verbal description).

| User Provides | Action |
|---------------|--------|
| PDF (existing CV) | `python3 ${SKILL_DIR}/scripts/source_to_md/pdf_to_md.py <file>` → extract structured info |
| DOCX / Word CV | `python3 ${SKILL_DIR}/scripts/source_to_md/doc_to_md.py <file>` → extract structured info |
| LinkedIn URL | `python3 ${SKILL_DIR}/scripts/source_to_md/web_to_md.py <URL>` → extract profile data |
| Markdown / plain text | Read directly |
| Verbal description | Ask structured questions (see below) |

### Structured Information Gathering

If the user provides no source document, gather these fields interactively (in one consolidated ask when possible):

**Required:**
- Full name
- Contact info (email, phone, location — at minimum one)
- At least one section of content (education OR experience OR skills)

**Optional (ask if not provided):**
- Headline / tagline
- Website / portfolio URL
- Social networks (GitHub, LinkedIn, etc.)
- Photo / headshot file
- Target role or purpose (helps with ordering and emphasis)

**Section types to collect** (only those relevant):
- Education (institution, degree, area, dates, highlights)
- Experience (company, position, dates, location, highlights)
- Skills (label + details pairs)
- Publications (title, authors, venue, date, DOI)
- Projects (name, dates, highlights)
- Awards / Certifications
- Languages
- References

**Source content ready → Step B**

---

## Step B: Project Init

🚧 **GATE**: Source content is ready (structured data extracted or gathered).

```bash
python3 ${SKILL_DIR}/scripts/project_manager.py init <project_name>
```

If user provided a source file:
```bash
python3 ${SKILL_DIR}/scripts/project_manager.py import-sources <project_path> <source_files...>
```

If user provided a headshot photo, copy it to `<project_path>/assets/photo.jpg` (or appropriate extension).

**Project structure created → Step C**

---

## Step C: Design Confirmations (Simplified)

🚧 **GATE**: Project directory ready.

⛔ **BLOCKING**: Present all 4 confirmations as a single bundle, then **STOP and WAIT** for user response.

Unlike the main pipeline's Nine Confirmations, CVs need only four design decisions:

### 1. Theme Selection

| Theme | Best For | Visual Style |
|-------|----------|--------------|
| `classic` | Academic CV, faculty positions | Traditional, formal |
| `moderncv` | General professional | LaTeX moderncv-inspired |
| `sb2nov` | Tech industry, startups | Clean single-column |
| `engineeringresumes` | ATS optimization, job apps | Minimal, machine-readable |
| `engineeringclassic` | Engineering + academia hybrid | Balanced |
| `opal` | Modern professional | Teal accents, contemporary |
| `ink` | Design / creative roles | Bold typography, minimalist |
| `harvard` | Senior academic, formal CV | Traditional prestige |
| `ember` | Warm professional tone | Approachable, modern |

**Recommendation heuristic:**
- Academic position → `classic` or `harvard`
- Tech resume / job application → `engineeringresumes` or `sb2nov`
- Creative / design role → `opal` or `ink`
- General / uncertain → `moderncv`
- Senior leadership → `harvard` or `classic`

### 2. Page Size & Margins

| Option | When |
|--------|------|
| US Letter (default) | North America |
| A4 | Europe, Asia, most other regions |

Margins: default `0.7in` all sides. Only adjust if user requests denser/sparser layout.

### 3. Color Scheme

Present the theme's default accent color and offer to customize:
- **Name color** (the user's name in the header)
- **Section title color**
- **Link color**

Default: `rgb(0, 79, 144)` (professional blue). Alternatives: match company brand, use dark gray for conservative industries, use teal/green for creative roles.

### 4. Content Strategy

Based on the target role or purpose:
- **Section ordering** — What goes first? (Recent grads: Education first. Experienced: Experience first.)
- **Emphasis** — Which achievements to highlight? How many bullets per entry?
- **Length target** — 1 page (early career), 2 pages (mid-career), 3+ pages (full academic CV)
- **Language** — English, Chinese, bilingual

**Design confirmations received → Step D**

---

## Step D: Photo Handling (Conditional)

🚧 **GATE**: Design confirmed. User has (or wants) a headshot photo.

> Skip to Step E if no photo is needed or provided.

If user provided a photo:
1. Copy to `<project_path>/assets/photo.jpg`
2. In the YAML/Typst output, reference as `photo: "assets/photo.jpg"`
3. Set `photo_position: left` or `right` based on theme defaults

If user wants a photo but hasn't provided one:
- Inform them of the expected format: square crop, professional headshot, JPG/PNG
- Provide the path where they should place it: `<project_path>/assets/photo.jpg`
- Generate the CV without photo; it can be added later with zero code changes

**Photo ready (or skipped) → Step E**

---

## Step E: Compile + Quality Check + Visual Review

🚧 **GATE**: `main.typ` generated (see Generation section below).

### E.1 — Compile

```bash
python3 ${SKILL_DIR}/scripts/typst_compiler.py <project_path> --all
```

Produces:
- `output/slides.pdf` — The final CV PDF
- `output/pngs/slide_*.png` — PNG preview of each page
- `output/overview.png` — All pages in grid

### E.2 — Quality Check

```bash
python3 ${SKILL_DIR}/scripts/typst_quality_checker.py <project_path>
```

Check for: text overflow (content exceeding margins), unknown fonts, compilation warnings.

### E.3 — Visual Review

Read `<project_path>/output/overview.png` and verify:

| Check | What to Look For |
|-------|-----------------|
| **Overflow** | Text cut off at page boundaries |
| **Alignment** | Dates right-aligned, content blocks consistent |
| **Spacing** | Even vertical rhythm, no cramped sections |
| **Typography** | Name prominent, section titles clear, body readable |
| **Balance** | Content fills pages without excessive whitespace |
| **Completeness** | All user-provided information present |

**If issues found**: Fix → re-compile → re-review (max 3 iterations).

### E.4 — Final Export

PDF is already at `<project_path>/output/slides.pdf`. Rename or provide to user.

---

## Package

```typst
#import "@preview/rendercv:0.3.0": *
```

## YAML Input Structure

### Header Fields (all optional except name)

```yaml
cv:
  name: John Doe              # Full name (required)
  headline: ML Engineer       # One-line tagline
  location: San Francisco, CA
  email: john@example.com     # Can be a list for multiple
  phone: "+14155551234"
  website: https://johndoe.dev
  photo: assets/photo.jpg     # Path to headshot
  social_networks:
    - network: LinkedIn       # GitHub, LinkedIn, etc.
      username: johndoe
  custom_connections:
    - placeholder: Book a call
      url: https://cal.com/johndoe
      fontawesome_icon: calendar-days   # ⚠ Requires Font Awesome font installed
```

> **Icon Warning**: The `fontawesome_icon` field in `custom_connections` relies on Font Awesome font files installed on the system. If these fonts are absent, icons render as blank/tofu. When generating custom Typst output (rather than using `rendercv`'s built-in `connections()` function), use bundled icon packages instead — see the [Icon Strategy](#icon-strategy-for-cv-headers) section below.

### Entry Types

#### ExperienceEntry
```yaml
- company: Acme Corp
  position: Senior Engineer
  start_date: 2020-01
  end_date: present
  location: San Francisco, CA
  summary: Led platform engineering team
  highlights:
    - Reduced deployment time by 80%
    - Migrated monolith to microservices
```

#### EducationEntry
```yaml
- institution: MIT
  area: Computer Science
  degree: PhD
  start_date: 2015-09
  end_date: 2020-05
  location: Cambridge, MA
  highlights:
    - "Thesis: Efficient Transformers"
    - NSF Fellowship recipient
```

#### PublicationEntry
```yaml
- title: "Attention Is All You Need"
  authors:
    - "*J. Doe*"
    - A. Smith
  journal: NeurIPS 2017
  doi: 10.1234/example
  date: 2017-06
```

#### NormalEntry (projects, awards, certifications)
```yaml
- name: Open Source Compiler Project
  start_date: 2022-01
  end_date: present
  location: Remote
  highlights:
    - 5000+ GitHub stars
    - Used by 200+ companies
```

#### OneLineEntry (skills, languages)
```yaml
- label: Programming
  details: Python, Rust, Go, TypeScript
```

#### BulletEntry
```yaml
- bullet: "Published 12 papers in top-tier ML venues (NeurIPS, ICML, ICLR)"
```

#### TextEntry
```yaml
- "Passionate about building scalable ML systems that serve billions of users."
```

## Design Customization

```yaml
design:
  theme: classic

  page:
    size: us-letter          # or a4
    top_margin: 0.7in
    bottom_margin: 0.7in
    left_margin: 0.7in
    right_margin: 0.7in

  colors:
    name: rgb(0, 79, 144)
    section_titles: rgb(0, 79, 144)
    links: rgb(0, 79, 144)

  typography:
    font_family:
      body: Source Sans 3
    font_size:
      body: 10pt
      name: 30pt
    bold:
      name: true
      section_titles: true

  header:
    alignment: center        # or left
    photo_position: left     # or right
    connections:
      separator: "•"

  links:
    underline: false
    show_external_link_icon: false
```

## Complete Typst Output Example

```typst
#import "@preview/rendercv:0.3.0": *
#import "@preview/iconic-salmon-svg:3.0.0": *

#show: rendercv.with(
  name: "Jane Smith",
  title: "Jane Smith - CV",
  locale-catalog-language: "en",
  text-direction: ltr,
  page-size: "a4",
  page-top-margin: 0.7in,
  page-bottom-margin: 0.7in,
  page-left-margin: 0.7in,
  page-right-margin: 0.7in,
  colors-name: rgb(0, 79, 144),
  colors-section-titles: rgb(0, 79, 144),
  colors-links: rgb(0, 79, 144),
  typography-font-family-body: "Source Sans 3",
  typography-font-size-body: 10pt,
  typography-font-size-name: 30pt,
  typography-bold-name: true,
  typography-bold-section-titles: true,
  header-alignment: center,
  links-underline: false,
)

// Header connections using iconic-salmon-svg (no Font Awesome dependency)
#align(center)[
  #address-info("Beijing, China")
  #h(12pt)
  #email-info("jane@example.com")
  #h(12pt)
  #github-info("janesmith")
  #h(12pt)
  #linkedin-info("Jane Smith", url: "https://linkedin.com/in/janesmith")
]

// Education section
#render-section-title("Education")
#render-education-entry(
  institution: "Tsinghua University",
  area: "Computer Science",
  degree: "PhD",
  date: "Sep 2019 – Jun 2024",
  location: "Beijing, China",
  highlights: (
    "Thesis: Neural Architecture Search for Edge Deployment",
  ),
)

// Experience section
#render-section-title("Experience")
#render-experience-entry(
  company: "ByteDance",
  position: "Senior Engineer",
  date: "Jul 2024 – present",
  location: "Beijing, China",
  highlights: (
    "Led recommendation system optimization, improving CTR by 12%",
    "Designed distributed training pipeline for 100B+ parameter models",
  ),
)

// Skills section
#render-section-title("Skills")
#render-one-line-entry(label: "Languages", details: "Python, Go, C++, TypeScript")
#render-one-line-entry(label: "Frameworks", details: "PyTorch, TensorFlow, Ray, Kubernetes")
```

> **Note on `rendercv`'s built-in `connections()` function**: The `rendercv:0.3.0` package provides `connections()` and `connection-with-icon()` functions that internally use Font Awesome glyph names (e.g., `"envelope"`, `"github"`, `"linkedin"`). These require Font Awesome font files to be installed on the system. If Font Awesome is unavailable, **replace the `connections()` call** with the `iconic-salmon-svg` pattern shown above, which uses bundled SVG icons with zero font dependencies.

## Icon Strategy for CV Headers

CVs require icons for contact information (email, phone, GitHub, LinkedIn, etc.) and optionally for section decorations. Use this 3-tier strategy to ensure icons always render correctly without external font dependencies.

### Tier 1 (Primary): `iconic-salmon-svg` — Contact Row Icons

**Import**: `#import "@preview/iconic-salmon-svg:3.0.0": *`

Purpose-built for CV contact sections. Each function renders an SVG icon + clickable link in a single call.

| CV Need | Function | Output |
|---------|----------|--------|
| Email | `email-info("addr@example.com")` | envelope icon + mailto link |
| Phone | `phone-info("+1 234 567")` | phone icon + number |
| Location | `address-info("City, Country")` | pin icon + text |
| Website | `website-info("https://example.com")` | globe icon + link |
| GitHub | `github-info("username")` | GitHub icon + profile link |
| LinkedIn | `linkedin-info("Name", url: "https://...")` | LinkedIn icon + link |
| Twitter | `twitter-info("@handle")` | Twitter icon + link |
| ORCID | `orcid-info("0000-0001-2345-6789")` | ORCID icon + link |
| Google Scholar | `google-scholar-info("Name", url: "...")` | Scholar icon + link |

**Full header example:**

```typst
#import "@preview/iconic-salmon-svg:3.0.0": *

#align(center)[
  #email-info("zhangwei@example.com")
  #h(12pt)
  #phone-info("+86 138 0000 1234")
  #h(12pt)
  #address-info("Beijing, China")
  #h(12pt)
  #github-info("zhangwei-ml")
  #h(12pt)
  #linkedin-info("Zhang Wei", url: "https://linkedin.com/in/zhangwei")
]
```

**Why this is preferred**: SVG-based icons (bundled in the package), zero font dependencies, auto-generates clickable links, designed specifically for CV/resume headers.

### Tier 2 (Secondary): `booticons` — Section Decorative Icons

**Import**: `#import "@preview/booticons:0.0.1": bsicon`

Use for optional decorative icons next to section titles or within content areas. Provides 2000+ Bootstrap icons.

```typst
#import "@preview/booticons:0.0.1": bsicon

// Section titles with icons
#bsicon("briefcase-fill", baseline: .1em, height: .9em) *Experience*
#bsicon("mortarboard-fill", baseline: .1em, height: .9em) *Education*
#bsicon("code-slash", baseline: .1em, height: .9em) *Skills*
#bsicon("journal-text", baseline: .1em, height: .9em) *Publications*
#bsicon("trophy-fill", baseline: .1em, height: .9em) *Awards*
```

**Useful booticons for CVs:**

| Icon Name | Use Case |
|-----------|----------|
| `"envelope-fill"` | Email |
| `"telephone-fill"` | Phone |
| `"geo-alt-fill"` | Location |
| `"globe"` | Website |
| `"github"` | GitHub |
| `"linkedin"` | LinkedIn |
| `"briefcase-fill"` | Experience section |
| `"mortarboard-fill"` | Education section |
| `"code-slash"` | Skills/tech section |
| `"calendar-event"` | Dates |

### Tier 3 (Fallback): Unicode Emoji — Zero Dependencies

When icon packages are unavailable (restricted compilation environments), use Typst's built-in emoji syntax:

```typst
#let cv-icon(kind) = {
  let icons = (
    "email": emoji.envelope,
    "phone": emoji.phone,
    "location": emoji.pin,
    "website": emoji.globe.meridians,
    "github": "GH:",
    "linkedin": "in:",
    "calendar": emoji.calendar,
  )
  icons.at(kind, default: "")
}

// Usage
#cv-icon("email") zhangwei@example.com
#cv-icon("phone") +86 138 0000 1234
#cv-icon("location") Beijing, China
```

### Font Awesome Mapping Reference

If migrating from a `rendercv` template that uses `connection-with-icon()` with Font Awesome names, here is the equivalence table:

| Font Awesome Name | iconic-salmon-svg | booticons |
|-------------------|-------------------|-----------|
| `envelope` | `email-info(...)` | `bsicon("envelope-fill")` |
| `phone` | `phone-info(...)` | `bsicon("telephone-fill")` |
| `location-dot` | `address-info(...)` | `bsicon("geo-alt-fill")` |
| `globe` | `website-info(...)` | `bsicon("globe")` |
| `github` | `github-info(...)` | `bsicon("github")` |
| `linkedin` | `linkedin-info(...)` | `bsicon("linkedin")` |
| `calendar-days` | -- | `bsicon("calendar-event")` |
| `orcid` | `orcid-info(...)` | -- |
| `graduation-cap` | -- | `bsicon("mortarboard-fill")` |

---

## Tips

- One entry type per section — don't mix ExperienceEntry and EducationEntry in the same section
- Use `*Name*` in publication authors list to emphasize the user's own name
- Markdown formatting works everywhere: `**bold**`, `*italic*`, `[link](url)`
- Dates accept: `YYYY-MM`, `YYYY`, or custom strings; use `present` for ongoing
- For ATS (Applicant Tracking System) compatibility, prefer `engineeringresumes` theme
- Section titles are arbitrary — use whatever makes sense for the content
- Keep bullet points concise: start with action verbs, include metrics where possible
- For multi-page CVs, consider using `#pagebreak()` between major sections for clean breaks
- **Icons**: Always use `iconic-salmon-svg` for header contact info instead of Font Awesome. The package auto-downloads from the Typst universe — no font installation required. See [Icon Strategy](#icon-strategy-for-cv-headers) above for details.

## YOLO Mode Defaults

When the user triggers YOLO mode for CV generation:
- Theme: `moderncv` (safest general-purpose default)
- Page size: A4 (international default)
- Colors: professional blue `rgb(0, 79, 144)`
- Section order: Experience → Education → Skills → Projects (adjust for fresh graduates)
- Length: 1 page for <5 years experience, 2 pages otherwise
- Photo: skip unless provided
