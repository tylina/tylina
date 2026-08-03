# Scenario: Social Media Cover / Card (Typst Single-Page)

> When the user's request is about creating a **social media cover**, **content card**, **article header image**, **thumbnail**, or platform-specific visual (小红书封面, 公众号头图, 朋友圈图, Instagram card, video thumbnail), use this single-page Typst workflow instead of the standard Touying slide pipeline.

## Contents

- [Triggers and pipeline mapping](#trigger-keywords)
- [Content extraction](#step-a-content-extraction)
- [Project initialization](#step-b-project-init)
- [Format and design confirmations](#step-c-format--design-confirmations)
- [Aesthetic, color, and typography](#core-aesthetic-principle)
- [Background and asset generation](#step-d-backgroundasset-generation-conditional)
- [Compile and visual review](#step-e-compile--visual-review)
- [Platform safe zones](#platform-safe-zones)
- [Typst implementation](#typst-implementation)
- [Design principles](#design-principles)
- [YOLO and fast-mode defaults](#yolo-mode-defaults)

## Trigger Keywords

- "封面", "头图", "社交封面", "social cover", "cover image", "thumbnail"
- "小红书", "公众号", "朋友圈", "微信", "抖音", "视频号"
- "Instagram", "story", "card", "social card", "banner"
- "Xiaohongshu", "WeChat", "Douyin", "RED"
- "做一张图", "生成封面", "文章配图", "分享卡"

## Pipeline Mapping

| Main Pipeline Step | Social Cover Equivalent | Notes |
|-------------------|------------------------|-------|
| Step 1: Source Processing | **Step A: Content Extraction** | Article/deck/topic to key message |
| Step 2: Project Init | **Step B: Project Init** | Standard `project_manager.py init` |
| Step 4: Strategist | **Step C: Format & Design Confirmations** | 5 confirmations, platform-aware |
| Step 5: Images | **Step D: Background/Asset Generation** | Optional AI background or photo |
| Step 7: Compile + Review | **Step E: Compile + Visual Review** | Standard compile pipeline |

---

## Step A: Content Extraction

**GATE**: User has provided content source (article, deck, topic, or key message).

Distill content into **cover-ready elements**:
- **Primary headline** (3-12 characters Chinese, 3-8 words English)
- **Secondary line** (optional: subtitle, author, date, or tagline)
- **Visual anchor** (color, photo, icon, or abstract element)

| User Provides | Action |
|---------------|--------|
| Article / blog post (URL) | `python3 ${SKILL_DIR}/scripts/source_to_md/web_to_md.py <URL>` then extract title + core message |
| PDF / DOCX document | `pdf_to_md.py` or `doc_to_md.py` then extract key points |
| Existing slide deck | Read the deck's cover slide and content_design_spec |
| Topic / verbal description | Use directly as headline source |
| Specific text | Use as-is |

### Content Distillation Rules

| Element | Guideline |
|---------|-----------|
| Headline | Maximum impact in minimum words. Cut filler and qualifiers. |
| Subheadline | Optional -- only if it adds value without crowding. |
| Body text | **Never on covers.** If it needs body text, it is not a cover. |
| Author/brand | Small, peripheral. Never competes with headline. |

---

## Step B: Project Init

```bash
python3 ${SKILL_DIR}/scripts/project_manager.py init <project_name>
python3 ${SKILL_DIR}/scripts/project_manager.py import-sources <project_path> <source_files...>  # if applicable
```

---

## Step C: Format & Design Confirmations

**BLOCKING**: Present all 5 confirmations as a single bundle, then **STOP and WAIT** for user response.

### 1. Platform & Aspect Ratio

| Platform | Ratio | Dimensions | Use Case |
|----------|-------|-----------|----------|
| **小红书 (XHS/RED)** | 3:4 | 1080x1440 | Note covers, carousel |
| **公众号头图** | 21:9 | 1890x810 | Article banner |
| **朋友圈 / IG Square** | 1:1 | 1080x1080 | Share cards, feed posts |
| **抖音/视频号 Story** | 9:16 | 1080x1920 | Vertical covers, stories |
| **Video Thumbnail** | 16:9 | 1920x1080 | YouTube, Bilibili |
| **Twitter/X Card** | 16:9 | 1200x675 | Link preview |
| **LinkedIn Banner** | 4:1 | 1584x396 | Profile banner |

### 2. Visual Style

| Style | Character | Best For |
|-------|-----------|----------|
| **Dark Editorial** | Warm dark canvas (NOT black — use `#1a1a2e` / `#0f172a` / gradient), ghost text layers, mixed-weight type, warm accents | Tech, AI, methodology, thought leadership |
| **Bold Impact** | Oversized type, high contrast, solid bold color blocks | Marketing, announcements, viral content |
| **Number-First Listicle** | Giant number hook, preview items, structured density | How-to, lists, tips, XHS-optimized |
| **Gradient Modern** | Multi-stop gradients, tag badges, contemporary | Startup, app, modern brand |
| **Magazine Editorial** | Serif headlines, chrome bars, kicker labels | Personal essays, culture |
| **Photo + Typography** | Background photo with scrim overlay, bold white text | Travel, lifestyle, events |
| **Swiss Minimalist** | Sans-serif, single accent, grid-based | Developer, data (restrained) |

**Default heuristic**: Tech/AI/product -> Dark Editorial; Marketing -> Bold Impact; Lists/tips -> Number-First Listicle; Startup -> Gradient Modern; Essay -> Magazine Editorial; Lifestyle -> Photo + Typography.

### 3. Color Scheme

Apply 60-30-10 rule. **Prefer saturated, vibrant backgrounds** that pop in social feeds:

| Strategy | When | Typst Pattern |
|----------|------|---------------|
| **Bold accent solid** (preferred) | Most covers | `fill: rgb("#002FA7")` (IKB blue), `rgb("#6b21a8")` (purple), `rgb("#dc2626")` (red) |
| **Linear gradient** | Modern, startup | `gradient.linear(rgb("#1a1a2e"), rgb("#2d1b69"), angle: 135deg)` |
| Warm dark (NOT black) | Tech, methodology | `fill: rgb("#1a1a2e")` or `rgb("#0f172a")` (deep navy, NEVER `#000000`) |
| Warm paper tone | Editorial, cultural | `fill: rgb("#f1efea")` or `rgb("#eedfc7")` |
| Duo-tone split | Comparison | Two `place()` blocks splitting the page |

> **NEVER use plain black** (`#000000`, `#0a0a0a`, `#0a0a0b`). These disappear in dark-mode feeds and look dead. Always use a colored dark (`#1a1a2e`, `#0f172a`) or a gradient.

### 4. Typography Plan

| Element | Chinese | English |
|---------|---------|---------|
| Headline | Noto Serif SC / Noto Sans SC | Playfair Display / Inter / Montserrat |
| Subtitle | Same family, lighter weight | Same family, lighter weight |
| Meta | Noto Sans SC (light) | Noto Sans Mono / Inter (light) |

**Headline must dominate the page.** The title is the visual anchor — it should fill 50-70% of the horizontal space at minimum.

| Format | Headline Size | Notes |
|--------|--------------|-------|
| 3:4 (1080x1440) | **120-200pt** | Giant — this is a COVER, not a slide |
| 21:9 (1890x810) | **80-120pt** | Width allows larger text |
| 1:1 (1080x1080) | **96-160pt** | Centered or left-heavy |
| 9:16 (1080x1920) | **100-180pt** | Vertical allows stacking |

**Inverse weight rule**: Larger text = lighter weight (200-300). Smaller meta text = heavier weight (500-600). This creates typographic tension.

### 5. Content Density & Layout

| Density | Elements | When |
|---------|----------|------|
| **Ultra-minimal** | Headline + background only | Maximum impact, brand-forward |
| **Standard** | Headline + subtitle + author | Most covers |
| **Structured** | Headline + 2-5 preview items + tags + author | Listicle/how-to |

Layout default: **Left-aligned** (text left, visual anchors right). Centered layouts are secondary.

---

## Core Aesthetic Principle

> **"只用少量关键词, 视觉重心落在大标题上, 不要把正文堆满。"**
> — Few keywords, visual weight falls on the LARGE title. Never pile up body text.

The cover should feel **FULL** — not through many small elements, but through **one dominant element** (the headline) filling most of the visual space. A 160pt title on a 1440pt canvas already occupies serious visual weight.

### What "Full" Means

- The headline occupies **50-80% of the page's visual weight**
- No large empty areas without purpose — the title IS the content
- Supporting elements (subtitle, author, tags) occupy peripheral space
- Background is not "empty" — it's either a saturated color, a gradient, or a textured surface

### Anti-Patterns

| Bad | Why | Fix |
|-----|-----|-----|
| 56pt title on 1440pt canvas | Unreadable at thumbnail, feels empty | Use 140-200pt |
| 5 small elements floating in dark space | Sparse, template-like | One dominant title + minimal chrome |
| Body text paragraphs | This is a COVER, not a slide | Delete body text entirely |
| White/black plain background | Invisible in feed scroll | Use saturated color or gradient |
| Centered everything | Default/boring | Left-align with asymmetric weight |

---

## Color & Typography Reference

These are starting points — adapt freely based on content and target audience.

**Background options** (saturated, never plain):
- Full-bleed accent: `fill: rgb("#002FA7")` (IKB blue), `rgb("#ff6b6b")` (coral), `rgb("#1a4d2e")` (forest)
- Warm dark: `gradient.linear(rgb("#1a1a1a"), rgb("#2d1f1f"), angle: 180deg)`
- Deep gradient: `gradient.linear(rgb("#0f0c29"), rgb("#302b63"), rgb("#24243e"), angle: 160deg)`

**Headline sizing by character count** (Chinese, 3:4 format):
- 2-4 chars: 180-220pt, weight 200
- 5-8 chars: 140-180pt, weight 200-300
- 8-12 chars (2 lines): 96-140pt, weight 300-700

**Supporting elements** (all secondary to headline):
- Subtitle: 28-40pt
- List items: 24-28pt
- Meta/author: 16-18pt, peripheral placement

---

## Step D: Background/Asset Generation (Conditional)

> Skip to Step E if using solid colors, gradients, or user-provided images only.

```bash
python3 ${SKILL_DIR}/scripts/image_gen.py --check-available
python3 ${SKILL_DIR}/scripts/image_gen.py "prompt" --aspect_ratio <ratio> --image_size 1K -o <project_path>/assets
```

**Prompt templates by style:**
- **Dark Editorial**: "Abstract dark textured background, deep charcoal or navy, subtle noise grain, moody editorial, [ratio], empty areas for text, no text/logos/faces."
- **Bold Impact**: "Bold saturated [color] field, abstract geometric energy, sharp contrasts, [ratio], open areas for oversized text, no text/photos."
- **Photo + Typography**: "[Subject], cinematic lighting, desaturated, shallow DOF, [ratio], dark area for text overlay, no text/watermarks."

---

## Step E: Compile + Visual Review

```bash
python3 ${SKILL_DIR}/scripts/typst_compiler.py <project_path> --format png --ppi 288
python3 ${SKILL_DIR}/scripts/typst_compiler.py <project_path> --format pdf
```

### Visual Review Checklist

| Check | What to Look For |
|-------|-----------------|
| **Title dominates** | Headline occupies 50%+ visual weight, readable instantly |
| **Thumb-stop** | Headline readable when image shrunk to 120px wide |
| **No empty space** | Page feels FULL — title fills it, no floating small elements |
| **Background registers** | Color/gradient visible at thumbnail, not plain black/white |
| **Safe zones** | Critical elements avoid platform UI overlay areas |

Fix -> re-compile -> re-review (max 3 iterations).

---

## Platform Safe Zones

| Platform | Avoid | Safe Headline Zone |
|----------|-------|-------------------|
| 小红书 3:4 | Top 8%, bottom 12% | Center 60% vertical, 80% horizontal |
| 公众号 21:9 | Left/right 5% | Center 70% horizontal, 60% vertical |
| 朋友圈/IG 1:1 | Bottom 15% | Top 70%, center 80% horizontal |
| 抖音 9:16 | Top 10%, bottom 20%, right 10% | Center 60% vertical, left 75% |
| Thumbnail 16:9 | Bottom-right corner, bottom 10% | Top-left quadrant or center |

---

## Typst Implementation

Social covers use **single-page Typst** without Touying:

### Base Structure

```typst
#set page(width: <w>, height: <h>, margin: 0pt, fill: <bg>)
#set page(numbering: none)
#set text(font: (<en-font>, <cn-font>), fill: <text-color>)

// Giant headline (the dominant element)
#place(left + horizon, ...)

// Supporting info (subtitle, list items)
#place(...)

// Peripheral meta (author, tags — small, bottom)
#place(bottom + left, ...)
```

### Complete Example: IKB Full-Color + Giant Title

The headline fills the page. Background is saturated IKB blue — stops scrolling.

```typst
#set page(width: 1080pt, height: 1440pt, margin: 0pt, fill: rgb("#002FA7"))
#set page(numbering: none)
#set text(font: ("Inter", "Noto Sans SC"), fill: white)

// Kicker (small, top-left, weight 500)
#place(top + left, dx: 80pt, dy: 80pt,
  text(size: 18pt, weight: 500, tracking: 1.5pt, fill: rgb("#ffffff").transparentize(40%), font: "Noto Sans Mono")[PRODUCTIVITY · 2026]
)

// GIANT headline — this IS the cover
#place(left + horizon, dx: 80pt, dy: -80pt,
  block(width: 920pt)[
    #set par(leading: 0.82em)
    #text(size: 180pt, weight: 200)[效率]
    #linebreak()
    #text(size: 180pt, weight: 200)[翻倍]
  ]
)

// Subtitle (secondary, below headline)
#place(left + horizon, dx: 80pt, dy: 200pt,
  block(width: 800pt)[
    #set text(size: 36pt, weight: 400, fill: rgb("#ffffff").transparentize(20%))
    5 个 AI 时代必备的工具
  ]
)

// Author (peripheral, bottom)
#place(bottom + left, dx: 80pt, dy: -80pt,
  block[
    #set text(size: 16pt, weight: 400, fill: rgb("#ffffff").transparentize(50%), font: "Noto Sans Mono")
    \@techcreator · 效率系列 Vol.3
  ]
)
```

### Complete Example: Warm Dark + Number-First Listicle

Giant number dominates upper half, list items fill lower half. Page feels FULL.

```typst
#set page(width: 1080pt, height: 1440pt, margin: 0pt)
#set page(numbering: none)
#set text(font: ("Inter", "Noto Sans SC"), fill: white)

// Warm dark gradient background
#place(top + left,
  block(width: 100%, height: 100%,
    fill: gradient.linear(rgb("#1a1a1a"), rgb("#2d1f1f"), angle: 180deg))
)

// GIANT number — dominates upper third
#place(left + top, dx: 60pt, dy: 120pt,
  text(size: 320pt, weight: 200, fill: rgb("#ff6b6b"))[7]
)

// Title (large, below number)
#place(left + top, dx: 80pt, dy: 500pt,
  block(width: 900pt)[
    #set par(leading: 0.82em)
    #text(size: 96pt, weight: 700)[个 AI 时代]
    #linebreak()
    #text(size: 96pt, weight: 700)[必备工作习惯]
  ]
)

// Preview items (fill bottom half)
#place(left + bottom, dx: 80pt, dy: -240pt,
  block(width: 860pt)[
    #set text(size: 26pt, weight: 400, fill: rgb("#ffffff").transparentize(25%))
    #grid(columns: (40pt, 1fr), row-gutter: 24pt,
      text(fill: rgb("#ff6b6b"), weight: 600)[01], [Prompt Engineering 思维训练],
      text(fill: rgb("#ff6b6b"), weight: 600)[02], [每日信息输入的质量控制],
      text(fill: rgb("#ff6b6b"), weight: 600)[03], [输出倒逼输入的学习闭环],
      text(fill: rgb("#ff6b6b"), weight: 600)[04], [自动化一切重复操作],
      text(fill: rgb("#ff6b6b"), weight: 600)[...], text(fill: rgb("#ffffff").transparentize(50%))[滑动查看完整清单],
    )
  ]
)

// Author + tags (bottom)
#place(bottom + left, dx: 80pt, dy: -80pt, {
  let badge(body) = box(fill: rgb("#ff6b6b").transparentize(80%), radius: 6pt,
    inset: (x: 14pt, y: 8pt), text(size: 18pt, weight: 500, fill: rgb("#ff6b6b"), body))
  badge[效率提升]; h(10pt); badge[AI 工具]; h(10pt); badge[干货收藏]
  h(24pt)
  text(size: 16pt, weight: 400, fill: rgb("#ffffff").transparentize(60%), font: "Noto Sans Mono")[@ai_productivity]
})
```

---

## Design Principles

### P0 — ABSOLUTE REQUIREMENTS (violating any = unusable cover)

1. **Title dominates** — The headline fills 50-80% of the visual weight. This IS the content. At thumbnail size, the title must be the FIRST thing you see.
2. **Saturated backgrounds stop thumbs** — Use VIBRANT, SATURATED colors: IKB blue (`#002FA7`), coral (`#ff6b6b`), electric purple (`#6b21a8`), forest (`#1a4d2e`). **NEVER plain black (`#000000`) or plain white (`#ffffff`).** Plain black looks dead in a feed. If you want dark, use warm dark (`#1a1a2e`), deep navy (`#0f172a`), or a gradient — never flat black.
3. **Few words, enormous size** — 4-8 Chinese characters at 140-200pt. English 3-6 words at 96-160pt. The text must be READABLE at 120px thumbnail width. If the font size is below 120pt for a 3:4 cover, it is TOO SMALL.
4. **No empty space** — The page must feel FULL. If there's empty space, the title is too small or not enough visual elements fill the canvas. Every square pixel must have purpose.

### P1 — HIGH PRIORITY

5. **Inverse weight** — Bigger text = lighter weight (200-300). Small meta = heavier (500-600).
6. **Asymmetry over centering** — Left-align with weight distributed intentionally.
7. **Mobile-first** — Must be readable at 120px thumbnail width.
8. **No clip art, no stock feel** — No generic icons, no template aesthetics.

### Critical Anti-Pattern: Plain Black Background

Plain black (`#000000` or `#0a0a0a`) as a full-page fill looks unprofessional, dead, and invisible in social feeds. Social media apps have dark modes where plain black covers disappear entirely. Always use:
- A saturated color (blue, red, green, purple)
- A gradient (warm dark to colored, or multi-stop)
- A textured/layered dark (with ghost text, geometric shapes, or grain)

The old "Dark Editorial" style does NOT mean "black screen with white text." It means layered dark surfaces with warm accents, ghost text overlays, and visual texture.

---

## YOLO Mode Defaults

When YOLO mode is triggered, generate immediately without confirmations:

| Parameter | Default |
|-----------|---------|
| Format | 3:4 (Xiaohongshu) |
| Background | IKB blue `rgb("#002FA7")` full bleed |
| Text | White, weight 200 |
| Font | Inter + Noto Sans SC |
| Headline | **160-200pt**, weight 200, fills the page |
| Subtitle | 32-40pt, weight 400, secondary |
| Layout | Left-aligned, headline center-of-page |
| Author | 16pt bottom peripheral |

## Fast Mode Notes

In Fast Mode, skip visual review (Step E.2). Still compile at full resolution.
