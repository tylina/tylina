# GitHub Pages

`https://tylina.github.io/` is the product introduction and entry page. The editor
lives at `/app/`, including its presenter, embedding SDK, templates and Skills.
The same Web artifact can be hosted at another directory because its asset paths
are relative. Local and remote workspace links use query parameters.

The public website is pinned as the `integrations/website` submodule.
Application source stays in this repository. Publish the compiled browser files
as a separate preview release in `tylina/tylina`; the website pins that
artifact's revision, byte count and SHA-256 in `web-app.json`. Keep existing
`tylina/tylina-issues` archives and their pinned URLs intact for rollback.

1. Build with `pnpm build:web` and run the relevant production browser checks.
2. Commit the verified source, then run `pnpm package:web-site` and
   `python3 apps/desktop/tests/integrations/web-archive.py`. The audit reads the
   actual tar headers independently of macOS/Linux extraction, verifies its
   checksum and application size, and rejects OS metadata and nonregular entries.
3. Publish `release/web/tylina-web.tar.gz` and `release/web/web-app.json` using the
   generated `tag` as a prerelease. Do not replace a previously published artifact.
4. Keep the two preceding, distinct release manifests in the website's
   `web-app.previous.json`, then replace `web-app.json` with the generated manifest.
5. In the website repository, run `npm test`. Its build verifies and installs the
   pinned artifact under `dist/app/`. `TYLINA_WEB_ARCHIVE` may point to the exact
   local archive when testing before upload; its hash is still checked.
6. Commit and push the website change. Its existing Pages workflow publishes the
   combined site. Verify the public homepage, `/app/`, direct workspace links,
   refresh, editing, presenter and embedding against the deployed revision.

The real deployment acceptance runs with
`pnpm --filter @tylina/web exec playwright test --config playwright.deployment.config.ts`.
Set `TYLINA_DEPLOYMENT_URL` to a locally previewed combined site's `/app/` URL to
verify before publishing, and `TYLINA_WEB_EXPECTED_REVISION` to the pinned revision.
Without an override it checks the public website, including real GitHub/GitLab downloads
and cross-origin SDK embedding. Agent checks use a controlled model response service
while running actual document tools and restoring durable conversations. Storage recovery
checks inject browser API failures while retaining real IndexedDB data, and use an isolated
old-tab fixture to verify blocked upgrades and in-place retries. It does not start a development server or intercept
application, compiler or remote repository requests.

The installer verifies the checksum of every downloaded or cached archive and
retains the preceding releases' hashed chunks, Skill objects and template archives.
Current HTML, SDK entry points and catalogs remain authoritative. A resource URL
with different bytes fails the build; identical files share one deployed copy.
The combined application is limited to 40,000 files and 768 MiB. Local verified
archives are cached in the ignored `.web-artifacts/` directory.

Run `pnpm --filter @tylina/web exec playwright test --config playwright.upgrade.config.ts`
after building the combined website. It opens each preceding editor from its actual
archive, changes the HTTP server to the new site without reloading the page, then
opens a new source language, saves edits and downloads a real compiled PDF.
`TYLINA_WEBSITE_ROOT` can select another website checkout. This retention covers two
prior releases; it is not a full offline or unversioned-resource cache policy.

Rolling back pins a previous `web-app.json` and repeats the same workflow. Update
the retained list to keep the displaced version and another distinct release.
Keep published artifacts for reproducible deployment and rollback. Browser
workspace data and credentials never enter these builds.
