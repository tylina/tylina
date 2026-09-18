import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../../', import.meta.url)

test('formal release gates the native matrix on release and Skill contracts exactly once', async () => {
  const workflow = await readFile(new URL('.github/workflows/release.yml', root), 'utf8')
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
  const workflow = await readFile(
    new URL('integrations/tylina-skill/.github/workflows/release.yml', root),
    'utf8'
  )
  assert.match(workflow, /typst-version: '0\.15\.0'/u)
  assert.match(workflow, /npm run verify:release/u)
  assert.match(workflow, /Download previous compatibility index/u)
  assert.match(workflow, /build:release -- --previous-index/u)
  assert.match(workflow, /^      - '!v\*-\*'$/mu)
})

test('native-only repair builds still verify the synchronized source version', async () => {
  const workflow = await readFile(new URL('.github/workflows/native-npm.yml', root), 'utf8')
  assert.match(workflow, /^  validate:\n/mu)
  assert.match(workflow, /integrations\/website/u)
  assert.match(workflow, /node scripts\/verify-release-version\.mjs --complete/u)
  assert.match(workflow, /^      - validate$/mu)
})

test('the repository has one publishing workflow for a tagged release', async () => {
  const release = await readFile(new URL('.github/workflows/release.yml', root), 'utf8')
  assert.match(release, /push:\n\s+tags:\n(?:\s+- .*\n)+/u)
  await assert.rejects(
    () => readFile(new URL('.github/workflows/finalize-release.yml', root), 'utf8'),
    /ENOENT/u,
    'manual finalize workflow would create a duplicate publish path'
  )
})
