import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import test from 'node:test'

import {
  recordWebLiveAgentHumanReview,
  verifyWebLiveAgentHumanReview
} from '../agent/review-web-live-evidence.mjs'

const completeChecks = {
  compilation: true,
  transitionSettled: true,
  expectedSource: true,
  workspaceShape: true,
  sessionLog: true,
  toolPresentation: true,
  networkTrace: true,
  evidenceSafe: true
}

test('records an explicit complete human review and verifies the run', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-agent-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const caseDirectory = await createEvidenceCase(root, 'music')
  const verdict = await recordWebLiveAgentHumanReview({
    caseDirectory,
    status: 'passed',
    checked: ['pages', 'source', 'trajectory', 'claims'],
    notes: 'Checked the rendered page, editable source, tool path, and final claims.',
    reviewedAt: '2026-09-18T00:00:00.000Z'
  })
  assert.deepEqual(verdict.humanReview, {
    status: 'passed',
    reviewedAt: '2026-09-18T00:00:00.000Z',
    checked: ['claims', 'pages', 'source', 'trajectory'],
    notes: 'Checked the rendered page, editable source, tool path, and final claims.'
  })
  await assert.doesNotReject(verifyWebLiveAgentHumanReview(root))
  const persisted = JSON.parse(await readFile(
    join(caseDirectory, 'verdict.json'),
    'utf8'
  ))
  assert.equal(persisted.humanReview.status, 'passed')
})

test('cannot pass without every review dimension or over failed automation', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-agent-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const incomplete = await createEvidenceCase(root, 'incomplete')
  await assert.rejects(recordWebLiveAgentHumanReview({
    caseDirectory: incomplete,
    status: 'passed',
    checked: ['pages', 'source', 'trajectory'],
    notes: 'Claims were not reviewed.'
  }), /missing checks: claims/u)

  const failed = await createEvidenceCase(root, 'failed', {
    status: 'failed',
    issues: ['network requests replayed an old image']
  })
  await assert.rejects(recordWebLiveAgentHumanReview({
    caseDirectory: failed,
    status: 'passed',
    checked: ['pages', 'source', 'trajectory', 'claims'],
    notes: 'Should not override automation.'
  }), /automated checks failed/u)

  const replayedImage = await createEvidenceCase(root, 'replayed-image', {
    checks: { ...completeChecks, networkTrace: false }
  })
  await assert.rejects(recordWebLiveAgentHumanReview({
    caseDirectory: replayedImage,
    status: 'passed',
    checked: ['pages', 'source', 'trajectory', 'claims'],
    notes: 'A page screenshot cannot replace the failed model-image trace.'
  }), /Automated evidence check is not complete: networkTrace/u)
})

test('rejects old evidence that predates image-replay and trajectory gates', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'tylina-agent-review-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const caseDirectory = await createEvidenceCase(root, 'legacy', {}, 4)
  await assert.rejects(recordWebLiveAgentHumanReview({
    caseDirectory,
    status: 'passed',
    checked: ['pages', 'source', 'trajectory', 'claims'],
    notes: 'This old run must be repeated.'
  }), /rerun old evidence under the current gates/u)
  await assert.rejects(
    verifyWebLiveAgentHumanReview(root),
    /rerun old evidence under the current gates/u
  )
})

async function createEvidenceCase(
  root,
  name,
  verdictOverrides = {},
  scenarioVersion = 5
) {
  const directory = join(root, name)
  await mkdir(join(directory, 'final-workspace'), { recursive: true })
  await mkdir(join(directory, 'pages'), { recursive: true })
  await writeJson(join(directory, 'scenario.json'), {
    format: 'tylina-web-live-agent-scenario',
    version: scenarioVersion,
    case: { id: name }
  })
  await writeJson(join(directory, 'initial-workspace.json'), {
    mainFile: 'main.typ', files: [{ path: 'main.typ' }]
  })
  await writeJson(join(directory, 'final-workspace.json'), {
    mainFile: 'main.typ', files: [{ path: 'main.typ' }]
  })
  await writeJson(join(directory, 'session-log.json'), {
    format: 'tylina-agent-session-log', version: 1
  })
  await writeJson(join(directory, 'metrics.json'), { finalPages: 1 })
  await writeJson(join(directory, 'verdict.json'), {
    status: 'passed',
    humanReview: 'pending',
    checks: completeChecks,
    issues: [],
    ...verdictOverrides
  })
  await writeFile(join(directory, 'document.png'), 'png', 'utf8')
  await writeFile(join(directory, 'pages', 'page-001.png'), 'png', 'utf8')
  await writeFile(join(directory, 'final-workspace', 'main.typ'), '= Done\n', 'utf8')
  return directory
}

async function writeJson(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}
