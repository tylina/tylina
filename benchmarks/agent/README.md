# Real Agent benchmark assets

`web-live-agent-cases.mjs` is the tracked scenario inventory for the opt-in Web
Agent audit. Cases shared with Electron derive their source, prompt, target, and
content expectations from `../electron/agent-skills-real-codex-cases.mjs`.
Web-only variants identify the Electron case that owns their initial source.
This keeps one canonical task definition while allowing host-specific transport
and evidence checks.

The full inventory covers staff notation through Scoryst and Typed Scores,
guitar tablature through Fretwork, charts, pseudocode, diagrams, long-form
writing, slides, education, CVs, posters, QR cards, citation audit, scientific
measurements, interlinear glosses, office minutes, thesis planning, semantic
tables, and both blank and existing IEEE papers. The package-specific music and
QR cases are full-only because they validate distinct exact-resource routing
branches; deterministic compilation of their demos cannot prove that a real
Agent selects and reads those resources. Their prompts describe the requested
representation without naming Fretwork, Tiaoma, or Typed Scores; the selected
Skill must supply that routing rather than receiving the answer in the prompt.

With no case selector, the suite runs the bounded `smoke` set: music, slides,
citation audit, scientific measurements, and an existing-paper template
transformation. Run every tracked domain with `TYLINA_WEB_LIVE_SUITE=full`.
An explicit case list overrides the suite selection:

```sh
TYLINA_WEB_LIVE_CASES=engrave-music,ieee-paper-existing \
TYLINA_WEB_LIVE_AGENT=1 \
TYLINA_WEB_LIVE_API_KEY="$(security find-generic-password \
  -s tylina-local-web-test -a deepseek -w)" \
pnpm --filter @tylina/web exec playwright test agent-skills-live.pw.ts --workers=1
```

Changes to a selected Skill route, its resources, Agent tool projection, or live
benchmark contract require the affected explicit cases during development. Run
the full suite once before a release that changes the core Skill collection or
cross-domain Agent behavior; smoke is a fast regression signal, not release proof.

The suite selects a model id returned by `/models` that contains `flash`; it never
substitutes another model. This name selects the requested product model, not its
image capability. Image input is enabled explicitly, and each visual case must
record a durable `included` delivery receipt, an image part in the next real
model request, and an HTTP 200 response. A withheld image or rejected multimodal
request fails the run instead of being treated as visual inspection.

The default `production-default` profile leaves the provider's thinking controls
unset, exactly like a new product session. Run the lower-cost comparison with
`TYLINA_WEB_LIVE_PROFILE=low-cost`; it explicitly selects `low` in the same session
UI and verifies `thinking: enabled` plus `reasoning_effort: low` on every request.
The lower-cost profile complements the product-default release result; it does not
replace it.

## Evidence

Every run writes ignored evidence under:

```text
.benchmarks/web-agent-skills-live/
  <UTC>--<model>--<browser>--<profile>--<run>/
    <case>/
      scenario.json
      initial-workspace.json
      final-workspace.json
      final-workspace/<relative text files>
      session-log.json
      document.png
      pages/
        page-001.png
        ...
      metrics.json
      verdict.json
```

The scenario records the exact prompt, selected Skill, Pi harness, image setting,
reasoning profile, root and Skill versions, Git revision, and dirty-worktree flag.
It deliberately omits the machine hostname. Workspace summaries record relative
paths and byte counts without content hashes. `final-workspace/` preserves every
final text file, including materialized template dependencies.

The session log is the product's bounded export, not an anonymized transcript;
evidence validation rejects credentials, raw image data URLs, provider-private
state, and image bytes. `metrics.json` contains aggregate API token reports, tool
outcomes, per-response reasoning/visible character counts from the bounded log,
and non-blocking per-request structural telemetry: latency, message and tool-schema
byte counts, image count, historical reasoning size, and effective thinking fields.
Request or response text is never copied into that network telemetry. `verdict.json`
records every automated issue even when the case fails and leaves `humanReview`
pending until a person inspects the pages and trajectory.

The session log and final source documents are not anonymized: they retain the
task text and document content needed for review. Keep this ignored evidence
local and review it locally by default; inspect it before intentionally sharing
or uploading any artifact.

After inspecting every retained page, the final source, the session trajectory,
and the Agent's final claims, record the review explicitly:

```sh
node benchmarks/agent/review-web-live-evidence.mjs review <case-directory> \
  --status passed \
  --checked pages,source,trajectory,claims \
  --notes "Checked all retained evidence."
```

Use `--status failed` with a concrete note when human inspection finds a defect.
The command will not turn failed automated checks into a pass, overwrite an
existing review, or accept evidence from an older scenario contract. Once every
case is reviewed, verify the complete run with:

```sh
node benchmarks/agent/review-web-live-evidence.mjs verify <run-directory>
```

These artifacts establish the exact run and make failures reviewable. They do not
replace human inspection of every `pages/page-*.png`, final source, session
trajectory, and final claims. Deterministic tests do not count as proof that a
real model completed the task.

Each fixed-form case declares an exact page count. Cases that create or alter
layout require a final successful validation, a `render.summary` page count that
matches the rendered document, and a durable image-delivery receipt for every
page after the last mutation. The model must receive that summary result before
requesting the page images. `document.eval` is forbidden in these cases, so it
cannot replace the renderer-owned page summary. A semantic read-only review does not gain
quality from forced rendering and must not call the visual tools unless its prompt
actually asks for visual evidence. The network trace must contain exactly the image
parts claimed by required receipts, counting every image in a multi-image receipt,
so a missing image or an image replay cannot
masquerade as visual review. Template cases additionally require ordered list, inspect,
materialize, and main-selection commands. Every explicitly named Skill resource
must reach the model in an earlier response before discovery or the first workspace
mutation; issuing resource reads and discovery together does not count. Fixed-form
cases also bound the final file, resource, and folder shape and reject unrelated
probe directories. Canonical mutation commands cannot hide behind incorrect
read-only metadata, repeated failures of the same canonical call are rejected
even when another call occurs between attempts, and an unchanged document cannot
request the same page at the same PPI twice. A higher-PPI inspection of a specific
problem or a render after a mutation remains valid. The separate model/UI projections
must remain readable instead of falling back to raw protocol JSON. These checks inspect
canonical tool invocations and source semantics, not rendered-text scraping.
