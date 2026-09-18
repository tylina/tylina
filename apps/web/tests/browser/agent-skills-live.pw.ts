import { execFile as execFileCallback } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { expect, test, type Page, type TestInfo } from '@playwright/test'

import {
  auditWebLiveAgentSessionLog,
  isReadableToolCardSummary,
  listWebLiveAgentImageDeliveries,
  selectWebLiveAgentCases,
  selectDeepSeekFlashModel,
  type WebLiveAgentCase
} from '../live-agent-audit'
import {
  auditWebLiveAgentEvidence,
  auditWebLiveAgentWorkspace,
  collectWebLiveAgentTextFiles,
  createWebLiveAgentRunName,
  readWebLiveAgentMetrics,
  summarizeWebLiveAgentWorkspace
} from '../live-agent-evidence'
import {
  auditWebLiveAgentNetwork,
  summarizeWebLiveAgentNetwork,
  traceWebLiveAgentRequests,
  type WebLiveAgentNetworkAttempt,
  type WebLiveAgentProfile
} from '../live-agent-network-trace'
import { configureAgent } from './fixtures/agent-product-ui'
import {
  captureRenderedDocumentPages,
  countRenderedDocumentPages
} from './fixtures/rendered-page-evidence'
import { savedWorkspace, webMenuAction } from './helpers'

const API_BASE_URL = 'https://api.deepseek.com'
const liveApiKey = process.env.TYLINA_WEB_LIVE_API_KEY?.trim() ?? ''
const liveEnabled = process.env.TYLINA_WEB_LIVE_AGENT === '1' && liveApiKey.length > 0
const liveStartedAt = new Date().toISOString()
const liveRunId = process.env.TYLINA_WEB_LIVE_RUN_ID?.trim() || String(process.pid)
const liveProfile = readLiveProfile(process.env.TYLINA_WEB_LIVE_PROFILE)
const liveCoverage = readLiveCoverage(process.env.TYLINA_WEB_LIVE_SUITE)
const liveCaseIds = process.env.TYLINA_WEB_LIVE_CASES?.split(',')
  .map((value) => value.trim()).filter(Boolean)
const liveCases = selectWebLiveAgentCases(liveCaseIds, liveCoverage)
const liveEvidenceBase = fileURLToPath(new URL(
  '../../../../.benchmarks/web-agent-skills-live/', import.meta.url
))
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url))
const repositoryIdentityPromise = readRepositoryIdentity()
let flashModelPromise: Promise<string> | null = null

test.use({ trace: 'off', screenshot: 'off', video: 'off' })

test.describe('real DeepSeek Flash browser Agent Skills', () => {
  test.skip(
    !liveEnabled,
    'Set TYLINA_WEB_LIVE_AGENT=1 and TYLINA_WEB_LIVE_API_KEY to run live Agent checks.'
  )
  for (const testCase of liveCases) {
    test(`${testCase.id} uses its selected Skill and leaves auditable output`, async ({
      browserName,
      page
    }, testInfo) => {
      test.setTimeout(8 * 60_000)
      const model = await discoverFlashModel()
      const runName = createWebLiveAgentRunName({
        startedAt: liveStartedAt,
        model,
        browser: browserName,
        profile: liveProfile,
        run: liveRunId
      })
      const evidenceDir = join(liveEvidenceBase, runName, testCase.id)
      await mkdir(evidenceDir, { recursive: true })
      testInfo.annotations.push({ type: 'model', description: model })
      const repository = await repositoryIdentityPromise
      await writeJson(join(evidenceDir, 'scenario.json'), {
        format: 'tylina-web-live-agent-scenario',
        version: 5,
        run: {
          startedAt: liveStartedAt,
          model,
          host: { kind: 'web', browser: browserName },
          agent: {
            harness: 'pi',
            images: true,
            profile: liveProfile,
            coverage: liveCoverage,
            reasoning: liveProfile === 'low-cost'
              ? { thinking: 'enabled', effort: 'low' }
              : { thinking: 'api-default', effort: 'api-default' }
          },
          repository
        },
        case: testCase
      })
      const started = performance.now()
      let verdictWritten = false
      let networkTrace: ReturnType<typeof traceWebLiveAgentRequests> | null = null
      try {
        await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
        await page.goto('./')
        await expect(page.getByTestId('tylina-root'))
          .toHaveAttribute('data-compile-status', 'success')
        await openInitialWorkspace(page, testCase)
        const initialWorkspace = await savedWorkspace(page)
        expect(initialWorkspace).not.toBeNull()
        const initialSummary = summarizeWebLiveAgentWorkspace(initialWorkspace!)
        await writeJson(join(evidenceDir, 'initial-workspace.json'), initialSummary)
        const settings = await configureAgent(page, API_BASE_URL, {
          apiKey: liveApiKey,
          images: true,
          model,
          name: 'DeepSeek Flash live audit'
        })
        await settings.locator('.appSettingsClose').click()
        await webMenuAction(page, 'Tools', 'Agent')
        await configureLiveProfile(page, liveProfile)
        networkTrace = traceWebLiveAgentRequests(page)
        await selectSkillAndSend(page, testCase)
        await waitForAgentCompletion(page, testCase)
        const transitionSettled = await page.getByTestId('external-edit-transition')
          .waitFor({ state: 'detached', timeout: 30_000 })
          .then(() => true, () => false)
        const slidesSuggestion = page.locator(
          '[data-slides-mode-suggestion-action="never"]'
        )
        if (await slidesSuggestion.isVisible()) await slidesSuggestion.click()

        const workspace = await savedWorkspace(page)
        expect(workspace).not.toBeNull()
        const finalFiles = collectWebLiveAgentTextFiles(workspace!)
        const finalSummary = summarizeWebLiveAgentWorkspace(workspace!)
        const mainFile = finalSummary.mainFile === null
          ? null
          : finalFiles.find((file) => file.path === finalSummary.mainFile) ?? null
        const activeFiles = finalSummary.mainFile === null
          ? []
          : finalFiles.filter((file) =>
              posix.dirname(file.path) === posix.dirname(finalSummary.mainFile!)
            )
        const activeText = activeFiles.map((file) => file.contents).join('\n')
        const finalPageCount = await countFinalDocumentPages(page)
        const log = await downloadSessionLog(page)
        const sessionIssues = auditWebLiveAgentSessionLog({
          value: log,
          testCase,
          model,
          finalPageCount,
          forbiddenSecrets: [liveApiKey]
        })
        const issues = [...sessionIssues]
        const workspaceIssues = auditWebLiveAgentWorkspace({
          testCase,
          initialWorkspace: initialSummary,
          finalWorkspace: finalSummary
        })
        issues.push(...workspaceIssues)
        if (testCase.mutationExpectation === 'forbidden') {
          for (const [path, contents] of Object.entries(testCase.initialFiles)) {
            if (finalFiles.find((file) => file.path === path)?.contents !== contents) {
              issues.push(`review-only session changed initial file: ${path}`)
            }
          }
        }
        if (!mainFile) issues.push('final workspace has no readable main file')
        if (testCase.requireMainFileSwitch && finalSummary.mainFile === 'main.typ') {
          issues.push('final workspace did not switch to the materialized template main')
        }
        auditSourceFragments({
          issues,
          label: 'active source scope',
          text: activeText,
          required: testCase.requiredSourceFragments,
          forbidden: testCase.forbiddenSourceFragments
        })
        auditSourceFragments({
          issues,
          label: 'final main file',
          text: mainFile?.contents ?? '',
          required: testCase.requiredMainFileFragments,
          forbidden: testCase.forbiddenMainFileFragments
        })
        if (testCase.maxPages !== null && finalPageCount > testCase.maxPages) {
          issues.push(
            `final document has ${finalPageCount} pages; limit is ${testCase.maxPages}`
          )
        }
        const compileStatus = await page.getByTestId('tylina-root')
          .getAttribute('data-compile-status')
        if (compileStatus !== 'success') {
          issues.push(`final compile status is ${compileStatus ?? 'missing'}`)
        }
        if (!transitionSettled) {
          issues.push('external edit animation did not settle before evidence capture')
        }
        const toolPresentationIssues = await auditReadableToolCards(page)
        issues.push(...toolPresentationIssues)
        const sessionMetrics = readWebLiveAgentMetrics(
          log,
          performance.now() - started
        )
        const networkAttempts = await networkTrace.finish()
        networkTrace = null
        const networkIssues = auditWebLiveAgentNetwork({
          attempts: networkAttempts,
          profile: liveProfile,
          expectedAttempts: sessionMetrics.modelAttempts,
          expectedImageDeliveries: listWebLiveAgentImageDeliveries(log)
        })
        issues.push(...networkIssues)
        const metrics = {
          ...sessionMetrics,
          profile: liveProfile,
          ...summarizeWebLiveAgentNetwork(networkAttempts),
          finalPages: finalPageCount,
          finalTextFiles: finalFiles.length,
          finalTextBytes: finalSummary.files.reduce(
            (total, file) => total + file.bytes,
            0
          )
        }
        const safetyIssues = auditWebLiveAgentEvidence({
          scenario: testCase,
          initialWorkspace: initialSummary,
          finalWorkspace: finalSummary,
          finalFiles,
          sessionLog: log,
          metrics
        }, [liveApiKey])
        issues.push(...safetyIssues)
        await writeJson(join(evidenceDir, 'final-workspace.json'), finalSummary)
        await writeJson(join(evidenceDir, 'metrics.json'), metrics)
        if (safetyIssues.length === 0) {
          const workspaceRoot = await writeFinalTextFiles(evidenceDir, finalFiles)
          const logPath = join(evidenceDir, 'session-log.json')
          await writeJson(logPath, log)
          await testInfo.attach(`${testCase.id} session log`, {
            path: logPath,
            contentType: 'application/json'
          })
          await captureDocumentEvidence({
            page,
            evidenceDir,
            testCase,
            testInfo,
            pageCount: finalPageCount
          })
          if (finalSummary.mainFile) {
            await testInfo.attach(`${testCase.id} final main source`, {
              path: join(workspaceRoot, ...finalSummary.mainFile.split('/')),
              contentType: 'text/plain'
            })
          }
        }
        await writeJson(join(evidenceDir, 'verdict.json'), {
          status: issues.length === 0 ? 'passed' : 'failed',
          humanReview: 'pending',
          capturedAt: new Date().toISOString(),
          checks: {
            compilation: compileStatus === 'success',
            transitionSettled,
            expectedSource: !issues.some((issue) =>
              issue.includes('source scope') || issue.includes('main file')
            ),
            workspaceShape: workspaceIssues.length === 0,
            sessionLog: sessionIssues.length === 0,
            toolPresentation: toolPresentationIssues.length === 0,
            networkTrace: networkIssues.length === 0,
            evidenceSafe: safetyIssues.length === 0
          },
          issues
        })
        verdictWritten = true
        expect(issues).toEqual([])
      } catch (error) {
        const networkAttempts = networkTrace
          ? await networkTrace.finish().catch(() => [])
          : []
        networkTrace = null
        if (!verdictWritten) {
          try {
            await writeFailedEvidence({
              error,
              evidenceDir,
              page,
              started,
              testCase,
              networkAttempts
            })
          } catch (captureError) {
            throw new AggregateError(
              [error, captureError],
              `Live case failed and evidence capture also failed: ${safeFailureMessage(error)}`,
              { cause: error }
            )
          }
        }
        throw error
      }
    })
  }
})

function readLiveProfile(value: string | undefined): WebLiveAgentProfile {
  const profile = value?.trim() || 'production-default'
  if (profile !== 'production-default' && profile !== 'low-cost') {
    throw new Error(`Unknown TYLINA_WEB_LIVE_PROFILE: ${profile}`)
  }
  return profile
}

function readLiveCoverage(value: string | undefined): 'smoke' | 'full' {
  const coverage = value?.trim() || 'smoke'
  if (coverage !== 'smoke' && coverage !== 'full') {
    throw new Error(`Unknown TYLINA_WEB_LIVE_SUITE: ${coverage}`)
  }
  return coverage
}

async function readRepositoryIdentity() {
  const execFile = promisify(execFileCallback)
  const [rootPackage, skillCatalog, revision, status] = await Promise.all([
    readFile(join(repositoryRoot, 'package.json'), 'utf8').then(JSON.parse),
    readFile(
      join(repositoryRoot, 'integrations/tylina-skill/skills/catalog.json'),
      'utf8'
    ).then(JSON.parse),
    execFile('git', ['rev-parse', 'HEAD'], { cwd: repositoryRoot }),
    execFile(
      'git',
      ['status', '--porcelain=v1', '--untracked-files=normal'],
      { cwd: repositoryRoot, maxBuffer: 4 * 1024 * 1024 }
    )
  ])
  return {
    tylinaVersion: rootPackage.version as string,
    skillCollectionVersion: skillCatalog.collection.version as string,
    revision: revision.stdout.trim(),
    dirty: status.stdout.trim().length > 0
  }
}

async function discoverFlashModel(): Promise<string> {
  flashModelPromise ??= (async () => {
    const response = await fetch(`${API_BASE_URL}/models`, {
      headers: { authorization: `Bearer ${liveApiKey}` }
    })
    if (!response.ok) {
      throw new Error(`DeepSeek /models failed with HTTP ${response.status}.`)
    }
    return selectDeepSeekFlashModel(await response.json())
  })()
  return flashModelPromise
}

async function openInitialWorkspace(
  page: Page,
  testCase: WebLiveAgentCase
): Promise<void> {
  const entries = Object.entries(testCase.initialFiles)
  if (entries.length !== 1 || entries[0]?.[0] !== 'main.typ') {
    throw new Error(
      `${testCase.id} currently requires exactly one initial main.typ file`
    )
  }
  const source = entries[0][1]
  const chooser = page.waitForEvent('filechooser')
  await webMenuAction(page, 'File', 'Open…')
  await (await chooser).setFiles({
    name: 'main.typ',
    mimeType: 'text/plain',
    buffer: Buffer.from(source)
  })
  await expect.poll(async () => {
    const workspace = await savedWorkspace(page)
    return workspace?.mainFilePath
      ? workspace.files[workspace.mainFilePath]?.contents ?? null
      : null
  }).toBe(source)
  await expect(page.getByTestId('tylina-root'))
    .toHaveAttribute('data-compile-status', 'success')
  const onboarding = page.getByRole('button', { name: 'Got it', exact: true })
  if (await onboarding.isVisible()) await onboarding.click()
}

async function selectSkillAndSend(
  page: Page,
  testCase: WebLiveAgentCase
): Promise<void> {
  await page.getByRole('button', { name: 'Use a built-in Skill', exact: true })
    .click()
  const picker = page.getByRole('dialog', { name: 'Built-in Skills', exact: true })
  const skill = picker.locator(
    `[data-agent-skill-id="${testCase.skillId}"]`
  )
  await expect(skill).toBeVisible()
  await skill.click()
  await expect(page.locator(
    `[data-agent-selected-skill="${testCase.skillId}"]`
  )).toBeVisible()
  const prompt = page.getByLabel(
    'Ask the Agent to work in this document…',
    { exact: true }
  )
  await prompt.fill(testCase.prompt)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.locator(
    `[data-agent-message-skill="${testCase.skillId}"]`
  )).toBeVisible()
}

async function configureLiveProfile(
  page: Page,
  profile: WebLiveAgentProfile
): Promise<void> {
  const config = page.locator('.workspaceAgentSessionConfigSummary')
  await expect(config).toBeVisible()
  await config.click()
  const effort = page.getByRole('combobox', {
    name: 'Reasoning effort',
    exact: true
  })
  await expect(effort).toBeVisible()
  if (profile === 'low-cost') await effort.selectOption('low')
  else await expect(effort).toHaveValue('default')
  await page.keyboard.press('Escape')
}

async function waitForAgentCompletion(
  page: Page,
  testCase: WebLiveAgentCase
): Promise<void> {
  const frame = page.locator('.workspaceAgentDockFrame')
  const dock = page.getByRole('complementary', { name: 'Agent', exact: true })
  await expect.poll(async () =>
    ['running', 'cancelling'].includes(
      await frame.getAttribute('data-status') ?? ''
    ) ||
    await dock.locator('.workspaceAgentMessage[data-role="agent"]').count() > 0
  ).toBe(true)
  // Panel visibility is independent from session state: an Agent may switch the
  // application view while its turn is still running. Waiting on the Stop button
  // would mistake a hidden panel for completion and close the browser mid-turn.
  await expect(frame).toHaveAttribute('data-status', 'ready', {
    timeout: 6 * 60_000
  })
  await ensureAgentPanelOpen(page)
  await expect(dock.getByRole('alert')).toHaveCount(0)
  await expect(page.locator(
    `[data-agent-message-skill="${testCase.skillId}"]`
  )).toHaveCount(1)
}

async function countFinalDocumentPages(page: Page): Promise<number> {
  return countRenderedDocumentPages(page)
}

function auditSourceFragments({
  issues,
  label,
  text,
  required,
  forbidden
}: {
  issues: string[]
  label: string
  text: string
  required: string[]
  forbidden: string[]
}): void {
  const normalized = text.toLocaleLowerCase()
  for (const fragment of required) {
    if (!normalized.includes(fragment.toLocaleLowerCase())) {
      issues.push(`${label} is missing ${fragment}`)
    }
  }
  for (const fragment of forbidden) {
    if (normalized.includes(fragment.toLocaleLowerCase())) {
      issues.push(`${label} still contains forbidden template content: ${fragment}`)
    }
  }
}

async function captureDocumentEvidence({
  page,
  evidenceDir,
  testCase,
  testInfo,
  pageCount
}: {
  page: Page
  evidenceDir: string
  testCase: WebLiveAgentCase
  testInfo: TestInfo
  pageCount: number
}): Promise<void> {
  const preview = page.getByRole('region', {
    name: 'Document preview',
    exact: true
  })
  const screenshotPath = join(evidenceDir, 'document.png')
  await preview.screenshot({ path: screenshotPath, animations: 'disabled' })
  await testInfo.attach(`${testCase.id} document viewport`, {
    path: screenshotPath,
    contentType: 'image/png'
  })
  const pagesDir = join(evidenceDir, 'pages')
  await mkdir(pagesDir, { recursive: true })
  const captures = await captureRenderedDocumentPages({
    page,
    pageCount,
    pathForPage: (pageIndex) => join(
      pagesDir,
      `page-${String(pageIndex + 1).padStart(3, '0')}.png`
    )
  })
  for (const capture of captures) {
    await testInfo.attach(`${testCase.id} page ${capture.pageIndex + 1}`, {
      path: capture.path,
      contentType: 'image/png'
    })
  }
}

async function auditReadableToolCards(page: Page): Promise<string[]> {
  const issues: string[] = []
  const activities = page.locator('details.workspaceAgentActivity')
  if (await activities.count() === 0) {
    return ['Agent UI contains no activity group']
  }
  for (const activity of await activities.all()) {
    if (await activity.getAttribute('open') === null) {
      await activity.locator(':scope > summary').click()
    }
  }
  const tools = page.locator('.workspaceAgentToolCall')
  if (await tools.count() === 0) return ['Agent UI contains no tool cards']
  for (const tool of await tools.all()) {
    const summary = tool.locator(':scope > summary')
    const text = await (await summary.count() ? summary : tool).innerText()
    if (!isReadableToolCardSummary(text)) {
      issues.push('Agent UI contains a raw protocol tool-card summary')
    }
    if (await tool.getAttribute('data-agent-tool-details') !== null) {
      if (await tool.getAttribute('open') !== null ||
        await tool.locator('.workspaceAgentToolDetails').isVisible()) {
        issues.push('Agent UI expands raw tool details by default')
      }
    }
  }
  return [...new Set(issues)]
}

async function downloadSessionLog(page: Page, timeout = 30_000): Promise<unknown> {
  const pending = page.waitForEvent('download', { timeout })
  await page.getByRole('button', {
    name: 'Download session log',
    exact: true
  }).click()
  const download = await pending
  return JSON.parse(await readFile((await download.path())!, 'utf8'))
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

async function writeFinalTextFiles(
  evidenceDir: string,
  files: Array<{ path: string; contents: string }>
): Promise<string> {
  const workspaceRoot = join(evidenceDir, 'final-workspace')
  for (const file of files) {
    const target = join(workspaceRoot, ...file.path.split('/'))
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, file.contents, 'utf8')
  }
  return workspaceRoot
}

async function writeFailedEvidence({
  error,
  evidenceDir,
  page,
  started,
  testCase,
  networkAttempts
}: {
  error: unknown
  evidenceDir: string
  page: Page
  started: number
  testCase: WebLiveAgentCase
  networkAttempts: WebLiveAgentNetworkAttempt[]
}): Promise<void> {
  const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
  if (!await settings.isVisible().catch(() => false)) {
    await ensureAgentPanelOpen(page).catch(() => undefined)
  }
  const workspace = await savedWorkspace(page).catch(() => null)
  const finalFiles = workspace ? collectWebLiveAgentTextFiles(workspace) : []
  const finalSummary = workspace
    ? summarizeWebLiveAgentWorkspace(workspace)
    : null
  const persistedLog = await readJsonIfPresent(
    join(evidenceDir, 'session-log.json')
  )
  const logButton = page.getByRole('button', {
    name: 'Download session log',
    exact: true
  })
  const log = persistedLog ?? (await logButton.isVisible().catch(() => false) &&
    await logButton.isEnabled().catch(() => false)
    ? await downloadSessionLog(page, 5_000).catch(() => null)
    : null)
  const sessionMetrics = log
    ? readWebLiveAgentMetrics(log, performance.now() - started)
    : {
        durationMs: Math.round(performance.now() - started),
        modelAttempts: null,
        inputTokens: null,
        outputTokens: null,
        totalTokens: null,
        toolCalls: null,
        failedToolCalls: null,
        completedToolCalls: null
      }
  const capturedMetrics = {
    ...sessionMetrics,
    profile: liveProfile,
    ...summarizeWebLiveAgentNetwork(networkAttempts)
  }
  const metrics = await readJsonIfPresent(join(evidenceDir, 'metrics.json')) ??
    capturedMetrics
  const safetyIssues = auditWebLiveAgentEvidence({
    scenario: testCase,
    finalWorkspace: finalSummary,
    finalFiles,
    sessionLog: log,
    metrics
  }, [liveApiKey])
  if (safetyIssues.length === 0) {
    if (workspace) await writeFinalTextFiles(evidenceDir, finalFiles)
    if (log) await writeJson(join(evidenceDir, 'session-log.json'), log)
    const preview = page.getByRole('region', {
      name: 'Document preview',
      exact: true
    })
    if (!await settings.isVisible().catch(() => false) &&
      await preview.isVisible().catch(() => false)) {
      await preview.screenshot({
        path: join(evidenceDir, 'document.png'),
        animations: 'disabled'
      }).catch(() => undefined)
    }
  }
  if (finalSummary) {
    await writeJson(join(evidenceDir, 'final-workspace.json'), finalSummary)
  }
  await writeJson(join(evidenceDir, 'metrics.json'), metrics)
  await writeJson(join(evidenceDir, 'verdict.json'), {
    status: 'failed',
    humanReview: 'pending',
    capturedAt: new Date().toISOString(),
    checks: { evidenceSafe: safetyIssues.length === 0 },
    issues: [
      `case stopped before the full verdict: ${safeFailureMessage(error)}`,
      ...safetyIssues
    ]
  })
}

async function ensureAgentPanelOpen(page: Page): Promise<void> {
  const frame = page.locator('.workspaceAgentDockFrame')
  if (!await frame.count() || await frame.getAttribute('data-visible') === 'true') {
    return
  }
  await webMenuAction(page, 'Tools', 'Agent')
  await expect(frame).toHaveAttribute('data-visible', 'true', {
    timeout: 10_000
  })
}

async function readJsonIfPresent(path: string): Promise<unknown | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

function safeFailureMessage(error: unknown): string {
  let message = error instanceof Error ? error.message : String(error)
  if (liveApiKey) message = message.replaceAll(liveApiKey, '[redacted]')
  return message.replace(/data:image\/[^\s"']+/giu, '[inline image omitted]')
    .slice(0, 8192)
}
