import { readdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, posix, relative, resolve, sep, win32 } from 'node:path'
import { pathToFileURL } from 'node:url'

const CURRENT_SCENARIO_VERSION = 5
const REQUIRED_REVIEW_CHECKS = [
  'pages',
  'source',
  'trajectory',
  'claims'
]

export async function recordWebLiveAgentHumanReview({
  caseDirectory,
  status,
  checked = [],
  notes,
  reviewedAt = new Date().toISOString()
}) {
  if (status !== 'passed' && status !== 'failed') {
    throw new Error('Human review status must be passed or failed')
  }
  const note = String(notes ?? '').trim()
  if (!note) throw new Error('Human review requires a concise note')
  if (note.length > 2_000) throw new Error('Human review note exceeds 2000 characters')
  const directory = resolve(caseDirectory)
  const { scenario, verdict } = await readCurrentEvidence(directory)
  if (!isPendingHumanReview(verdict.humanReview)) {
    throw new Error('Human review is already recorded for this case')
  }
  const checks = [...new Set(checked)].sort()
  if (status === 'passed') {
    if (verdict.status !== 'passed' || !Array.isArray(verdict.issues) ||
      verdict.issues.length > 0) {
      throw new Error('Cannot pass human review while automated checks failed')
    }
    const missing = REQUIRED_REVIEW_CHECKS.filter((check) =>
      !checks.includes(check)
    )
    if (missing.length > 0) {
      throw new Error(`Passing review is missing checks: ${missing.join(', ')}`)
    }
    await assertCompleteCaseEvidence(directory, scenario, verdict)
  }
  const updated = {
    ...verdict,
    humanReview: {
      status,
      reviewedAt: new Date(reviewedAt).toISOString(),
      checked: checks,
      notes: note
    }
  }
  await writeJsonAtomically(resolve(directory, 'verdict.json'), updated)
  return updated
}

export async function verifyWebLiveAgentHumanReview(runDirectory) {
  const directory = resolve(runDirectory)
  const entries = await readdir(directory, { withFileTypes: true })
  const caseDirectories = entries.filter((entry) => entry.isDirectory())
    .map((entry) => resolve(directory, entry.name))
  if (caseDirectories.length === 0) {
    throw new Error('The live Agent run contains no case directories')
  }
  for (const caseDirectory of caseDirectories) {
    const { scenario, verdict } = await readCurrentEvidence(caseDirectory)
    if (verdict.status !== 'passed' || !Array.isArray(verdict.issues) ||
      verdict.issues.length > 0) {
      throw new Error(`${posix.basename(caseDirectory)} has failed automated checks`)
    }
    const review = object(verdict.humanReview)
    if (review?.status !== 'passed') {
      throw new Error(`${posix.basename(caseDirectory)} has no passing human review`)
    }
    const checked = Array.isArray(review.checked) ? review.checked : []
    const missing = REQUIRED_REVIEW_CHECKS.filter((check) =>
      !checked.includes(check)
    )
    if (missing.length > 0) {
      throw new Error(
        `${posix.basename(caseDirectory)} human review is missing: ${missing.join(', ')}`
      )
    }
    await assertCompleteCaseEvidence(caseDirectory, scenario, verdict)
  }
  return { cases: caseDirectories.length }
}

async function readCurrentEvidence(directory) {
  const scenario = object(await readJson(resolve(directory, 'scenario.json')))
  const verdict = object(await readJson(resolve(directory, 'verdict.json')))
  if (scenario?.format !== 'tylina-web-live-agent-scenario' ||
    scenario.version !== CURRENT_SCENARIO_VERSION) {
    throw new Error(
      `Human review requires current scenario version ${CURRENT_SCENARIO_VERSION}; ` +
      'rerun old evidence under the current gates'
    )
  }
  if (!verdict) throw new Error('Invalid live Agent verdict')
  return { scenario, verdict }
}

async function assertCompleteCaseEvidence(directory, scenario, verdict) {
  const checks = object(verdict.checks)
  for (const check of [
    'compilation',
    'transitionSettled',
    'expectedSource',
    'workspaceShape',
    'sessionLog',
    'toolPresentation',
    'networkTrace',
    'evidenceSafe'
  ]) {
    if (checks?.[check] !== true) {
      throw new Error(`Automated evidence check is not complete: ${check}`)
    }
  }
  for (const file of [
    'initial-workspace.json',
    'final-workspace.json',
    'session-log.json',
    'metrics.json',
    'document.png'
  ]) {
    await assertNonemptyFile(resolve(directory, file))
  }
  const metrics = object(await readJson(resolve(directory, 'metrics.json')))
  const finalWorkspace = object(await readJson(
    resolve(directory, 'final-workspace.json')
  ))
  const pageCount = metrics?.finalPages
  if (!Number.isInteger(pageCount) || pageCount < 1) {
    throw new Error('Final page count is missing from live Agent metrics')
  }
  const pageFiles = (await readdir(resolve(directory, 'pages')))
    .filter((name) => /^page-\d{3}\.png$/u.test(name))
    .sort()
  const expectedPages = Array.from({ length: pageCount }, (_, index) =>
    `page-${String(index + 1).padStart(3, '0')}.png`
  )
  if (JSON.stringify(pageFiles) !== JSON.stringify(expectedPages)) {
    throw new Error('Rendered page evidence does not match the final page count')
  }
  await Promise.all(pageFiles.map((file) =>
    assertNonemptyFile(resolve(directory, 'pages', file))
  ))
  const mainFile = finalWorkspace?.mainFile
  if (typeof mainFile !== 'string') {
    throw new Error('Final workspace has no safe main-file path')
  }
  const workspaceRoot = resolve(directory, 'final-workspace')
  await assertNonemptyFile(resolvePortableEvidencePath(workspaceRoot, mainFile))
  if (object(scenario)?.version !== CURRENT_SCENARIO_VERSION) {
    throw new Error('Scenario version changed during review')
  }
}

function resolvePortableEvidencePath(root, value) {
  const normalized = posix.normalize(value)
  if (!value || normalized !== value || posix.isAbsolute(value) ||
    win32.isAbsolute(value) || value === '..' || value.startsWith('../')) {
    throw new Error('Final workspace has no safe main-file path')
  }
  const target = resolve(root, ...value.split(posix.sep))
  const fromRoot = relative(root, target)
  if (!fromRoot || isAbsolute(fromRoot) || fromRoot === '..' ||
    fromRoot.split(sep)[0] === '..') {
    throw new Error('Final workspace has no safe main-file path')
  }
  return target
}

async function assertNonemptyFile(path) {
  const value = await stat(path)
  if (!value.isFile() || value.size < 1) {
    throw new Error(`Evidence file is empty: ${path}`)
  }
}

function isPendingHumanReview(value) {
  return value === 'pending' || object(value)?.status === 'pending'
}

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value
    : null
}

async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'))
}

async function writeJsonAtomically(path, value) {
  const temporary = resolve(
    dirname(path),
    `.verdict-${process.pid}-${Date.now()}.tmp`
  )
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(temporary, path)
}

function readOption(arguments_, name) {
  const index = arguments_.indexOf(name)
  if (index < 0 || !arguments_[index + 1]) {
    throw new Error(`Missing ${name}`)
  }
  return arguments_[index + 1]
}

async function main(arguments_) {
  const [command, directory, ...options] = arguments_
  if (command === 'review' && directory) {
    const status = readOption(options, '--status')
    const checked = readOption(options, '--checked').split(',')
      .map((value) => value.trim()).filter(Boolean)
    const notes = readOption(options, '--notes')
    await recordWebLiveAgentHumanReview({
      caseDirectory: directory,
      status,
      checked,
      notes
    })
    process.stdout.write(`Recorded ${status} human review for ${directory}.\n`)
    return
  }
  if (command === 'verify' && directory) {
    const result = await verifyWebLiveAgentHumanReview(directory)
    process.stdout.write(`Verified ${result.cases} reviewed live Agent case(s).\n`)
    return
  }
  throw new Error([
    'Usage:',
    '  node benchmarks/agent/review-web-live-evidence.mjs review <case-dir>',
    '    --status passed|failed --checked pages,source,trajectory,claims --notes <text>',
    '  node benchmarks/agent/review-web-live-evidence.mjs verify <run-dir>'
  ].join('\n'))
}

const entrypoint = process.argv[1]
if (entrypoint && pathToFileURL(resolve(entrypoint)).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
}
