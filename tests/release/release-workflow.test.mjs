import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../../', import.meta.url)

async function readWorkflow(path) {
  return (await readFile(new URL(path, root), 'utf8')).replace(/\r\n/gu, '\n')
}

test('formal release gates the native matrix on release and Skill contracts exactly once', async () => {
  const workflow = await readWorkflow('.github/workflows/release.yml')
  assert.match(workflow, /^  release-contracts:\n/mu)
  assert.match(workflow, /typst-community\/setup-typst@v4[\s\S]*?typst-version: '0\.15\.0'/u)
  assert.match(workflow, /npm ci --prefix integrations\/tylina-skill/u)
  assert.match(workflow, /node scripts\/verify-release-contracts\.mjs/u)
  assert.match(workflow, /^      - release-contracts$/mu)
  assert.equal(
    [...workflow.matchAll(/git submodule update --init --recursive/gu)].length,
    2,
    'Manual and tagged release refs must initialize their own exact submodule revisions'
  )
})

test('independent Skill releases run the same real compile gate', async () => {
  const workflow = await readWorkflow('integrations/tylina-skill/.github/workflows/release.yml')
  assert.match(workflow, /typst-version: '0\.15\.0'/u)
  assert.match(workflow, /npm run verify:release/u)
  assert.match(workflow, /Download previous compatibility index/u)
  assert.match(workflow, /build:release -- --previous-index/u)
  assert.match(workflow, /^      - '!v\*-\*'$/mu)
})

test('native-only repair builds still verify the synchronized source version', async () => {
  const workflow = await readWorkflow('.github/workflows/native-npm.yml')
  assert.match(workflow, /^  validate:\n/mu)
  assert.match(workflow, /integrations\/website/u)
  assert.match(workflow, /node scripts\/verify-release-version\.mjs --complete/u)
  assert.match(workflow, /^      - validate$/mu)
})

test('the repository has one publishing workflow for a tagged release', async () => {
  const release = await readWorkflow('.github/workflows/release.yml')
  assert.match(release, /push:\n\s+tags:\n(?:\s+- .*\n)+/u)
  await assert.rejects(
    () => readFile(new URL('.github/workflows/finalize-release.yml', root), 'utf8'),
    /ENOENT/u,
    'manual finalize workflow would create a duplicate publish path'
  )
})


test('stable installers publish only to the canonical release, with a link-only legacy bridge', async () => {
  const workflow = await readWorkflow('.github/workflows/release.yml')
  const publish = workflow.split(/^  publish:\n/mu)[1].split(/^  publish-legacy-notes:\n/mu)[0]
  const legacy = workflow.split(/^  publish-legacy-notes:\n/mu)[1]
  assert.match(publish, /if: needs\.validate\.outputs\.publish == 'true'/u)
  assert.ok(publish.includes('GH_TOKEN: ${{ github.token }}'))
  assert.match(publish, /sha256sum -c SHA256SUMS\.txt/u)
  assert.match(publish, /gh release create "\$RELEASE_TAG" release\/\*/u)
  assert.match(publish, /assert actual==expected/u)
  assert.match(publish, /if ! gh release view/u)
  assert.match(publish, /assert not published\['draft'\] and not published\['prerelease'\]/u)
  assert.doesNotMatch(publish, /gh release upload|--clobber|gh release edit/u)
  assert.match(legacy, /if: needs\.validate\.outputs\.publish == 'true'/u)
  assert.match(legacy, /needs:\n\s+- validate\n\s+- publish/u)
  assert.match(legacy, /LEGACY_REPOSITORY: tylina\/tylina-issues/u)
  assert.match(legacy, /https:\/\/github\.com\/\$SOURCE_REPOSITORY\/releases\/tag\/\$RELEASE_TAG/u)
  assert.match(legacy, /--latest=false/u)
  assert.doesNotMatch(legacy, /download-artifact|gh release upload|release\/\*|--clobber|gh release edit/u)
  assert.match(workflow, /if \[\[ "\$GITHUB_EVENT_NAME" == "workflow_dispatch" \]\]; then[\s\S]*?publish=false/u)
  const webPackaging = await readWorkflow('integrations/github-pages/package.mjs')
  assert.match(webPackaging, /https:\/\/github\.com\/tylina\/tylina\/releases\/download\//u)
  assert.doesNotMatch(webPackaging, /tylina-issues/u)
})

test('native artifact-only matrix installs matching source-built preview and formal release requires notice review', async () => {
  const workflow = await readWorkflow('.github/workflows/native-npm.yml')
  assert.match(workflow, /^  sdk:\n/mu)
  assert.match(workflow, /pnpm build:npm-sdk --sdk-only/u)
  assert.match(workflow, /pnpm verify:npm-sdk --sdk-only/u)
  assert.match(workflow, /^      - sdk$/mu)
  assert.match(workflow, /npm run test:packed-install -- --native-ci-artifacts/u)
  assert.doesNotMatch(workflow, /(?:npm|pnpm) publish/u)
  const formal = await readWorkflow('.github/workflows/release.yml')
  assert.match(formal, /node integrations\/npm-sdk\/verify-native-notices\.mjs --release/u)
})

test('Windows release jobs exercise Settings in the packaged desktop app', async () => {
  const workflow = await readWorkflow('.github/workflows/release.yml')
  assert.match(workflow,
    /Verify Windows packaged Settings and configured Agent\n\s+if: matrix.platform == 'Windows'\n\s+run: node benchmarks\/electron\/agent-settings-smoke\.mjs --packaged/u)
})

test('desktop release ships the reviewed native notices and verifies them before upload', async () => {
  const workflow = await readWorkflow('.github/workflows/release.yml')
  const stage = workflow.indexOf('node scripts/desktop-native-notices.mjs stage')
  const verify = workflow.indexOf('node scripts/desktop-native-notices.mjs verify')
  assert.ok(stage > workflow.indexOf('node integrations/npm-sdk/verify-native-notices.mjs --release'))
  assert.ok(stage < workflow.indexOf('Build signed macOS installers'))
  assert.ok(verify > workflow.indexOf('Build Linux packages'))
  assert.ok(verify < workflow.indexOf('name: Tylina-${{ matrix.name }}'))
  const packaging = await readWorkflow('apps/desktop/electron-builder.yml')
  assert.match(packaging, /from: \.\.\/\.\.\/artifacts\/native\n\s+to: runtime\n\s+filter:\n\s+- "\*\*\/\*"/u)
})

test('Windows x64 and ARM64 exercise the actual same-build installer before artifact upload', async () => {
  const workflow = await readWorkflow('.github/workflows/release.yml')
  const step = workflow.indexOf('name: Verify exact Windows installer and installed application')
  assert.ok(step > workflow.indexOf('Verify Windows packaged Settings and configured Agent'))
  assert.ok(step < workflow.indexOf('name: Tylina-${{ matrix.name }}'))
  assert.match(workflow, /name: Verify exact Windows installer and installed application\n\s+if: matrix.platform == 'Windows'\n\s+shell: pwsh\n\s+timeout-minutes: 12\n\s+run: \.\/scripts\/verify-windows-install\.ps1 -Runtime '\$\{\{ matrix.runtime \}\}'/u)
  const installer = await readWorkflow('scripts/verify-windows-install.ps1')
  assert.match(installer, /RUNNER_ENVIRONMENT -ne 'github-hosted'/u)
  assert.match(installer, /'win32-x64', 'win32-arm64'/u)
  assert.match(installer, /'-?\/S', '\/currentuser'/u)
  assert.match(installer, /Get-FileHash/u)
  assert.match(installer, /TYLINA_PACKAGED_EXECUTABLE = \$target/u)
})

test('the matching release includes verified native source materials and their checksum', async () => {
  const workflow = await readWorkflow('.github/workflows/release.yml')
  const sourceJob = workflow.split(/^  native-source:\n/mu)[1].split(/^  checksums:\n/mu)[0]
  assert.match(sourceJob, /ref: \$\{\{ needs.validate.outputs.sha \}\}/u)
  assert.match(sourceJob, /native-source-provision\.py collect/u)
  assert.match(sourceJob, /native-source-provision\.py" verify/u)
  assert.match(sourceJob, /RELEASE_PUBLISH: \$\{\{ needs.validate.outputs.publish \}\}/u)
  assert.match(sourceJob, /name: Tylina-native-source/u)
  assert.match(workflow, /name: Build \$\{\{ matrix.name \}\}\n\s+needs:\n\s+- validate\n\s+- release-contracts\n\s+- native-source/u)
  assert.match(workflow, /TYLINA_NATIVE_SOURCE_MANIFEST: release\/native-source-metadata\/source-manifest\.json/u)
  assert.match(workflow, /name: Create checksums\n\s+needs:\n\s+- validate\n\s+- build\n\s+- native-source/u)
  const notices = await readWorkflow('integrations/npm-sdk/native-notices.mjs')
  assert.match(notices, /releases\/download\/v\$\{version\}\/Tylina-v\$\{version\}-native-source\.tar\.zst/u)
})
