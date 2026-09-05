# GitHub Pages

`https://tylina.github.io/` is the product introduction and entry page. The editor
lives at `/app/`, including its presenter, embedding SDK, templates and Skills.
The same Web artifact can be hosted at another directory because its asset paths
are relative. Local and remote workspace links use query parameters.

The public website repository is checked out at `local/tylina.github.io`.
Application source stays in this repository. Publish the compiled browser files
as a separate preview release in `tylina/tylina-issues`; the website pins that
artifact's revision, byte count and SHA-256 in `web-app.json`.

1. Build with `pnpm build:web` and run the relevant production browser checks.
2. Commit the verified source, then run `pnpm package:web-site`.
3. Publish `release/web/tylina-web.tar.gz` and `release/web/web-app.json` using the
   generated `tag` as a prerelease. Do not replace a previously published artifact.
4. Copy the generated `web-app.json` into `local/tylina.github.io/web-app.json`.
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
Without an override it checks the public website, including real GitHub downloads
and cross-origin SDK embedding. It does not start a development server or intercept
application, compiler or remote repository requests.

Rolling back uses the previous `web-app.json` and the same workflow. Keep prior
release artifacts for reproducible deployments and rollback. Retaining previous
hashed assets on the website across upgrades is a separate deployment requirement.
Browser workspace data and credentials never enter these builds.
