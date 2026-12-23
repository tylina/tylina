#!/usr/bin/env node
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  rm,
  writeFile
} from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import crossSpawn from 'cross-spawn'

import { getBenchmarkRepoRootPath } from '../lib/catalog.mjs'
import {
  connectCdp,
  delay,
  evaluateCdp,
  readCdpTargets,
  waitForCdpValue
} from './cdp-client.mjs'
import { reviewWorkspaceAgentPicker } from './agent-picker-review.mjs'
import { openAgentWorkspaceLinkInSource } from './agent-linked-source-interaction.mjs'
import { formatElectronFailureOutput } from './failure-output.mjs'
import { createElectronViteCommand } from './preview-command.mjs'
import { stopChildProcess } from './process-lifecycle.mjs'

const repoRootPath = getBenchmarkRepoRootPath()
const packagedExecutable = process.env.TYLINA_ELECTRON_SMOKE_EXECUTABLE?.trim()
const sidecarPath = process.env.TYLINA_TINYMIST_SIDECAR?.trim() || resolve(
  repoRootPath,
  'target/release',
  process.platform === 'win32' ? 'tylina-tinymist.exe' : 'tylina-tinymist'
)
if (!packagedExecutable && !existsSync(sidecarPath)) {
  throw new Error(`Missing release sidecar at ${sidecarPath}`)
}

const fixturePath = resolve(
  repoRootPath,
  'tests/fixtures/acp-resume-agent.mjs'
)
const temporaryRootPath = await mkdtemp(
  join(tmpdir(), 'tylina-agent-quick-insert-smoke-')
)
const userDataPath = join(temporaryRootPath, 'user-data')
const screenshotPrefix =
  process.env.TYLINA_AGENT_QUICK_INSERT_SCREENSHOT_PREFIX?.trim() ||
  join(tmpdir(), `tylina-agent-quick-insert-${process.pid}`)
const paletteScreenshotPath = `${screenshotPrefix}-palette.png`
const agentScreenshotPath = `${screenshotPrefix}-agent.png`
const agentPickerScreenshotPath = `${screenshotPrefix}-agent-picker.png`
const transcriptScreenshotPath = `${screenshotPrefix}-transcript.png`
const sessionsScreenshotPath = `${screenshotPrefix}-sessions.png`
const sessionHistoryScreenshotPath = `${screenshotPrefix}-session-history.png`
const usageScreenshotPath = `${screenshotPrefix}-usage.png`
const historyScreenshotPath = `${screenshotPrefix}-history.png`
const linkedSourceScreenshotPath = `${screenshotPrefix}-linked-source.png`
const skipLinkedSourceInteraction =
  process.env.TYLINA_SKIP_LINKED_SOURCE_INTERACTION === 'true'
await writeConfiguredAgent(userDataPath)
const remoteDebuggingPort = await reserveLoopbackPort()
const child = launchElectron({ userDataPath, remoteDebuggingPort })
let client

try {
  const target = await waitForDevtoolsTarget(remoteDebuggingPort, child)
  client = await connectCdp(target.webSocketDebuggerUrl)
  await client.send('Runtime.enable')
  await client.send('Page.enable')
  await client.send('Page.bringToFront')
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1180,
    height: 760,
    deviceScaleFactor: 1,
    mobile: false
  })
  await waitForCdpValue(
    client,
    `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      return Boolean(
        root?.dataset.compileStatus === 'success' &&
        document.querySelector('.typstIncrementalSvgRoot svg') &&
        document.querySelector('[data-testid="source-whitespace-hint"]')
      )
    })()`,
    { timeoutMs: 60_000, description: 'the empty Draft caret' }
  )
  const blankLinePoint = await evaluateCdp(client, `(() => {
    const hint = document.querySelector('[data-testid="source-whitespace-hint"]')
    const rect = hint?.getBoundingClientRect()
    return rect
      ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      : null
  })()`)
  if (!blankLinePoint) {
    throw new Error('The empty Draft caret has no viewport position')
  }
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: blankLinePoint.x,
    y: blankLinePoint.y
  })
  await waitForCdpValue(
    client,
    `document.querySelector(
      '[data-testid="document-blank-line-insert"]'
    )?.getAttribute('data-visible') === 'true'`,
    { timeoutMs: 5_000, description: 'the blank-line insert button after hover' }
  )

  await evaluateCdp(client, `(() => {
    localStorage.setItem(
      'tylina.workspaceAgent.preferredAgentId',
      'configured-fixture'
    )
    window.dispatchEvent(
      new Event('tylina:workspace-agent:preferred-agent-change')
    )
    document.querySelector(
      '[data-testid="document-blank-line-insert"]'
    )?.click()
  })()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '.quickInsertPalette[data-invocation="blank-line"] [data-category="ai"]'
    ))`,
    { timeoutMs: 5_000, description: 'Agent Skills in blank-line Quick Insert' }
  )
  const agentDirectory = await evaluateCdp(client, `(() => {
    const palette = document.querySelector(
      '.quickInsertPalette[data-invocation="blank-line"]'
    )
    const groups = [...(palette?.querySelectorAll('.quickInsertGroup') ?? [])]
    const directory = palette?.querySelector('[data-directory="true"]')
    return {
      categories: groups.map((group) => group.getAttribute('data-category')),
      directoryCount: palette?.querySelectorAll('[data-directory="true"]')
        .length ?? 0,
      directoryLabel: directory?.textContent?.trim() ?? ''
    }
  })()`)
  assertAgentDirectory(agentDirectory)
  await evaluateCdp(client, `document.querySelector(
    '.quickInsertPalette [data-directory="true"]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '.quickInsertPalette[data-invocation="agent"] #quick-insert-agent-prompt'
    ))`,
    { timeoutMs: 5_000, description: 'the Agent writing submenu' }
  )
  await evaluateCdp(client, `document.querySelector(
    '.quickInsertPalette[data-invocation="agent"] [data-category="ai"]'
  )?.scrollIntoView({ block: 'nearest' })`)
  const paletteLayout = await evaluateCdp(client, `(() => {
    const palette = document.querySelector('.quickInsertPalette')
    const results = document.querySelector('.quickInsertResults')
    const group = palette?.querySelector('[data-category="ai"]')
    const skills = [...(group?.querySelectorAll('[data-agent-skill-id]') ?? [])]
    const rect = palette?.getBoundingClientRect()
    return {
      invocation: palette?.getAttribute('data-invocation') ?? null,
      viewport: [window.innerWidth, window.innerHeight],
      palette: rect ? {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height
      } : null,
      paletteOverflowX: palette
        ? palette.scrollWidth - palette.clientWidth
        : null,
      resultsOverflowX: results
        ? results.scrollWidth - results.clientWidth
        : null,
      groupOverflowX: group
        ? group.scrollWidth - group.clientWidth
        : null,
      skillCount: skills.length,
      skillIds: skills.map((skill) => skill.dataset.agentSkillId),
      skillOverflowX: skills.map(
        (skill) => skill.scrollWidth - skill.clientWidth
      ),
      genericLabel: group?.querySelector(
        '#quick-insert-agent-prompt'
      )?.textContent?.trim() ?? '',
      continueLabel: group?.querySelector(
        '[data-agent-skill-id="continue-writing"]'
      )?.textContent?.trim() ?? ''
    }
  })()`)
  assertPaletteLayout(paletteLayout)
  await captureScreenshot(client, paletteScreenshotPath)

  await evaluateCdp(client, `document.querySelector(
    '[data-agent-skill-id="continue-writing"]'
  )?.click()`)
  await waitForCdpValue(
    client,
    `(() => {
      const dock = document.querySelector(
        '.workspaceAgentDockFrame[data-visible="true"]'
      )
      const attachment = dock?.querySelector(
        '.workspaceAgentComposerContext[data-kind="insertion-point"]'
      )
      const skill = dock?.querySelector(
        '[data-agent-selected-skill="continue-writing"]'
      )
      const prompt = dock?.querySelector('.workspaceAgentComposer textarea')
      return Boolean(
        attachment &&
        skill &&
        prompt &&
        !prompt.disabled &&
        prompt.value.trim().length > 0
      )
    })()`,
    { timeoutMs: 15_000, description: 'the editable Agent insertion draft' }
  )
  await delay(250)
  const agentLayout = await evaluateCdp(client, `(() => {
    const frame = document.querySelector(
      '.workspaceAgentDockFrame[data-visible="true"]'
    )
    const dock = frame?.querySelector('.workspaceAgentDock')
    const composer = dock?.querySelector('.workspaceAgentComposer')
    const attachment = composer?.querySelector(
      '.workspaceAgentComposerContext[data-kind="insertion-point"]'
    )
    const prompt = composer?.querySelector('textarea')
    const rect = frame?.getBoundingClientRect()
    return {
      viewport: [window.innerWidth, window.innerHeight],
      frame: rect ? {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        width: rect.width
      } : null,
      frameOverflowX: frame
        ? frame.scrollWidth - frame.clientWidth
        : null,
      dockOverflowX: dock
        ? dock.scrollWidth - dock.clientWidth
        : null,
      composerOverflowX: composer
        ? composer.scrollWidth - composer.clientWidth
        : null,
      status: frame?.getAttribute('data-status') ?? null,
      context: dock?.querySelector('.workspaceAgentWelcome')
        ?.getAttribute('data-context') ?? null,
      welcomeText: dock?.querySelector('.workspaceAgentWelcome')
        ?.textContent?.trim() ?? '',
      welcomeTitle: dock?.querySelector('.workspaceAgentWelcome > strong')
        ?.textContent?.trim() ?? '',
      starterIds: Array.from(dock?.querySelectorAll(
        '[data-agent-prompt-starter]'
      ) ?? []).map((element) => element.getAttribute(
        'data-agent-prompt-starter'
      )),
      hasMoreSkills: Boolean(dock?.querySelector('[data-agent-more-skills]')),
      attachmentText: attachment?.textContent?.trim() ?? '',
      skillSelected: Boolean(dock?.querySelector(
        '[data-agent-selected-skill="continue-writing"]'
      )),
      prompt: prompt?.value ?? '',
      promptFocused: document.activeElement === prompt,
      userMessageCount: dock?.querySelectorAll(
        '.workspaceAgentMessage[data-role="user"]'
      ).length ?? -1,
      leakedSourceAnchors:
        (dock?.textContent ?? '').includes('sourceBefore') ||
        (dock?.textContent ?? '').includes('sourceAfter')
    }
  })()`)
  assertAgentLayout(agentLayout)
  await captureScreenshot(client, agentScreenshotPath)
  await evaluateCdp(
    client,
    `document.querySelector('[data-agent-more-skills]')?.click()`
  )
  await waitForCdpValue(
    client,
    `Boolean(
      document.querySelector('[data-agent-skill-picker]') &&
      document.querySelector('[data-agent-skill-trigger]')
        ?.getAttribute('aria-expanded') === 'true'
    )`,
    { timeoutMs: 3_000, description: 'the shared Agent Skill Picker' }
  )
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Escape',
    code: 'Escape'
  })
  await client.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Escape',
    code: 'Escape'
  })
  await waitForCdpValue(
    client,
    `Boolean(
      !document.querySelector('[data-agent-skill-picker]') &&
      document.activeElement === document.querySelector(
        '.workspaceAgentComposer textarea'
      )
    )`,
    { timeoutMs: 3_000, description: 'Agent prompt focus after closing Skills' }
  )
  const agentPickerLayout = await reviewWorkspaceAgentPicker({
    client,
    screenshotPath: agentPickerScreenshotPath
  })
  const appendedPromptText = '补充验收内容'
  await client.send('Input.insertText', { text: appendedPromptText })
  await waitForCdpValue(
    client,
    `document.querySelector('.workspaceAgentComposer textarea')
      ?.value.endsWith(${JSON.stringify(appendedPromptText)})`,
    { timeoutMs: 3_000, description: 'the edited Agent prompt' }
  )
  await dispatchPromptHistoryShortcut(client, 'undo')
  await waitForCdpValue(
    client,
    `document.querySelector('.workspaceAgentComposer textarea')?.value ===
      ${JSON.stringify(agentLayout.prompt)}`,
    { timeoutMs: 3_000, description: 'Cmd/Ctrl+Z to restore the Agent prompt' }
  )
  await dispatchPromptHistoryShortcut(client, 'redo')
  await waitForCdpValue(
    client,
    `document.querySelector('.workspaceAgentComposer textarea')?.value ===
      ${JSON.stringify(`${agentLayout.prompt}${appendedPromptText}`)}`,
    { timeoutMs: 3_000, description: 'redo to restore the Agent prompt edit' }
  )
  await evaluateCdp(
    client,
    `document.querySelector('.workspaceAgentSend')?.click()`
  )
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '.workspaceAgentActivity[data-status="running"][open]'
    ))`,
    { timeoutMs: 5_000, description: 'the expanded running Agent process' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const activity = document.querySelector('.workspaceAgentActivity')
      const markdown = document.querySelector(
        '.workspaceAgentMessage[data-role="agent"] .workspaceAgentMarkdown'
      )
      return Boolean(
        activity &&
        !activity.open &&
        markdown?.querySelector('h2') &&
        markdown.querySelector('table') &&
        document.querySelector(
          '.workspaceAgentDockFrame[data-status="ready"]'
        )
      )
    })()`,
    { timeoutMs: 10_000, description: 'the compact final Agent transcript' }
  )
  await delay(180)
  const transcriptLayout = await evaluateCdp(client, `(() => {
    const transcript = document.querySelector('.workspaceAgentTranscript')
    const activities = [...(
      transcript?.querySelectorAll('.workspaceAgentActivity') ?? []
    )]
    const markdown = transcript?.querySelector(
      '.workspaceAgentMessage[data-role="agent"] .workspaceAgentMarkdown'
    )
    const userMessage = transcript?.querySelector(
      '.workspaceAgentMessage[data-role="user"]'
    )
    const disclosureRightEdges = [...(
      transcript?.querySelectorAll('.workspaceAgentDisclosure') ?? []
    )].map((item) => item.getBoundingClientRect().right)
    const activityIconCenters = [...(transcript?.querySelectorAll(
      '.workspaceAgentActivityRowIcon, ' +
      '.workspaceAgentActivity .workspaceAgentToolIcon'
    ) ?? [])].map((item) => {
      const rect = item.getBoundingClientRect()
      return rect.left + rect.width / 2
    })
    return {
      activityCount: activities.length,
      activityOpen: activities.map((activity) => activity.open),
      activityThoughtCount:
        activities.reduce(
          (count, activity) =>
            count + activity.querySelectorAll(
              '.workspaceAgentActivityThought'
            ).length,
          0
        ),
      activityToolCount:
        activities.reduce(
          (count, activity) =>
            count + activity.querySelectorAll('.workspaceAgentToolCall').length,
          0
        ),
      toolDetailCount:
        transcript?.querySelectorAll('[data-agent-tool-details]').length ?? -1,
      thoughtFontSizes: [...(
        transcript?.querySelectorAll(
          '.workspaceAgentActivityThoughtSummary'
        ) ?? []
      )].map((item) => getComputedStyle(item).fontSize),
      toolFontSizes: [...(
        transcript?.querySelectorAll(
          '.workspaceAgentActivity .workspaceAgentToolText strong'
        ) ?? []
      )].map((item) => getComputedStyle(item).fontSize),
      mutationToolCount:
        transcript?.querySelectorAll(
          ':scope > .workspaceAgentTranscriptItems > ' +
          '.workspaceAgentToolCall[data-impact="mutation"]'
        ).length ?? -1,
      standaloneThoughtCount:
        transcript?.querySelectorAll(
          ':scope > .workspaceAgentTranscriptItems > .workspaceAgentThought'
        ).length ?? -1,
      markdownHeadingCount: markdown?.querySelectorAll('h2').length ?? -1,
      markdownListItemCount: markdown?.querySelectorAll('li').length ?? -1,
      markdownTableCount: markdown?.querySelectorAll('table').length ?? -1,
      markdownStrikeCount: markdown?.querySelectorAll('del').length ?? -1,
      markdownCodeCount: markdown?.querySelectorAll('code').length ?? -1,
      markdownQuoteCount: markdown?.querySelectorAll('blockquote').length ?? -1,
      userPrompt: userMessage?.querySelector(
        '.workspaceAgentMessageBody > p'
      )?.textContent ?? '',
      userPromptLeaksInternalContext:
        (userMessage?.textContent ?? '').includes('# Typst Authoring') ||
        (userMessage?.textContent ?? '').includes(
          'Tylina attached a source-backed'
        ),
      disclosureRightEdges,
      activityIconCenters,
      transcriptOverflowX: transcript
        ? transcript.scrollWidth - transcript.clientWidth
        : null
    }
  })()`)
  assertTranscriptLayout(transcriptLayout)

  // Completed thoughts are lazily mounted only when their disclosure opens.
  // Exercise that disclosure before checking the literal, non-Markdown text,
  // while retaining the settled response selection and mutation checks below.
  await evaluateCdp(client, `(() => {
    const activity = document.querySelector('.workspaceAgentActivity')
    if (activity && !activity.open) activity.querySelector(':scope > summary')?.click()
  })()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.workspaceAgentActivity')?.open)`,
    { timeoutMs: 3_000, description: 'the completed Agent activity to expand' }
  )
  await evaluateCdp(client, `(() => {
    const thought = document.querySelector('.workspaceAgentActivityThought')
    if (thought && !thought.open) thought.querySelector(':scope > summary')?.click()
  })()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.workspaceAgentActivityThoughtBody')?.textContent?.includes('**文档结构**'))`,
    { timeoutMs: 3_000, description: 'the expanded literal Agent thought' }
  )

  await evaluateCdp(client, `(() => {
    const response = document.querySelector(
      '.workspaceAgentMessage[data-role="agent"] .workspaceAgentMarkdown'
    )
    const heading = response?.querySelector('h2')
    const observedRoot = response?.parentElement
    if (!response || !heading || !observedRoot) return false
    const range = document.createRange()
    range.selectNodeContents(heading)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    const mutations = []
    const observer = new MutationObserver((records) => mutations.push(...records))
    observer.observe(observedRoot, {
      childList: true,
      characterData: true,
      subtree: true
    })
    window.__tylinaAgentTranscriptStability = {
      response,
      observer,
      mutations
    }
    document.querySelector('[data-agent-usage-trigger]')?.click()
    return true
  })()`)
  await delay(250)
  const transcriptStability = await evaluateCdp(client, `(() => {
    const state = window.__tylinaAgentTranscriptStability
    const currentResponse = document.querySelector(
      '.workspaceAgentMessage[data-role="agent"] .workspaceAgentMarkdown'
    )
    const thoughtBodies = [...document.querySelectorAll(
      '.workspaceAgentActivityThoughtBody'
    )]
    const result = {
      sameResponseNode: state?.response === currentResponse,
      selectedText: window.getSelection()?.toString() ?? '',
      mutationCount: state?.mutations.length ?? -1,
      copyActionCount: document.querySelectorAll(
        '[data-agent-message-actions] button'
      ).length,
      literalThoughtCount: thoughtBodies.filter(
        (body) => body.textContent?.includes('**文档结构**')
      ).length,
      renderedThoughtStrongCount: thoughtBodies.reduce(
        (count, body) => count + body.querySelectorAll('strong').length,
        0
      )
    }
    state?.observer.disconnect()
    delete window.__tylinaAgentTranscriptStability
    document.querySelector('[data-agent-usage-trigger]')?.click()
    window.getSelection()?.removeAllRanges()
    return result
  })()`)
  assertTranscriptStability(transcriptStability)

  await evaluateCdp(client, `(() => {
    const activity = document.querySelector('.workspaceAgentActivity')
    if (activity) activity.open = true
    const tool = activity?.querySelector('[data-agent-tool-details]')
    if (tool) tool.open = true
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const tool = document.querySelector(
        '.workspaceAgentActivity [data-agent-tool-details][open]'
      )
      return Boolean(
        tool?.textContent?.includes('main.typ') &&
        tool.textContent.includes('读取完成')
      )
    })()`,
    { timeoutMs: 3_000, description: 'expanded Agent tool details' }
  )

  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '.workspaceAgentToolCall[data-impact="mutation"] ' +
      '.workspaceAgentToolReview'
    ))`,
    {
      timeoutMs: 20_000,
      description: 'the exact Agent edit history checkpoint'
    }
  )
  await captureScreenshot(client, transcriptScreenshotPath)
  await evaluateCdp(
    client,
    `document.querySelector(
      '.workspaceAgentToolCall[data-impact="mutation"] ' +
      '.workspaceAgentToolReview'
    )?.click()`
  )
  await waitForCdpValue(
    client,
    `(() => {
      const history = document.querySelector('.workspaceHistoryTool')
      const activeFile = history?.querySelector(
        '.workspaceHistoryChanges nav button[data-active="true"]'
      )
      return Boolean(
        history &&
        activeFile?.textContent?.includes('main.typ')
      )
    })()`,
    { timeoutMs: 10_000, description: 'the exact Agent edit in History' }
  )
  await evaluateCdp(
    client,
    `document.querySelector(
      '.workspaceHistoryViewSwitch button:nth-child(2)'
    )?.click()`
  )
  await waitForCdpValue(
    client,
    `document.querySelector('.workspaceHistoryDiff')
      ?.textContent?.includes('Agent review fixture')`,
    { timeoutMs: 5_000, description: 'the Agent edit source diff' }
  )
  const historyLayout = await evaluateCdp(client, `(() => {
    const history = document.querySelector('.workspaceHistoryTool')
    const activeVersion = history?.querySelector(
      '.workspaceHistoryVersions > button[data-active="true"]'
    )
    const activeFile = history?.querySelector(
      '.workspaceHistoryChanges nav button[data-active="true"]'
    )
    const diff = history?.querySelector('.workspaceHistoryDiff')
    const bounds = history?.getBoundingClientRect()
    return {
      activeVersionCount: history?.querySelectorAll(
        '.workspaceHistoryVersions > button[data-active="true"]'
      ).length ?? -1,
      activeVersionText: activeVersion?.textContent?.trim() ?? '',
      activeFileText: activeFile?.textContent?.trim() ?? '',
      diffText: diff?.textContent?.trim() ?? '',
      leftInset: bounds?.left ?? null,
      rightInset: bounds ? window.innerWidth - bounds.right : null,
      topInset: bounds?.top ?? null,
      bottomInset: bounds ? window.innerHeight - bounds.bottom : null,
      overflowX: history ? history.scrollWidth - history.clientWidth : null
    }
  })()`)
  assertHistoryLayout(historyLayout)
  await captureScreenshot(client, historyScreenshotPath)
  await evaluateCdp(
    client,
    `document.querySelector('.workspaceHistoryHeader > button')?.click()`
  )

  await evaluateCdp(
    client,
    `document.querySelector('.workspaceAgentIdentity')?.click()`
  )
  await waitForCdpValue(
    client,
    `document.querySelectorAll(
      '.workspaceAgentRecentSessions > button'
    ).length === 3`,
    { timeoutMs: 5_000, description: 'three recent Agent conversations' }
  )
  const sessionMenuLayout = await evaluateCdp(client, `(() => {
    const menu = document.querySelector('.workspaceAgentSessionMenu')
    const recent = [...document.querySelectorAll(
      '.workspaceAgentRecentSessions > button'
    )]
    return {
      recentCount: recent.length,
      recentTitles: recent.map((item) => item.textContent?.trim() ?? ''),
      hasMore: Boolean(document.querySelector(
        '.workspaceAgentSessionHistoryOpenButton'
      )),
      overflowX: menu ? menu.scrollWidth - menu.clientWidth : null
    }
  })()`)
  assertSessionMenuLayout(sessionMenuLayout)
  await captureScreenshot(client, sessionsScreenshotPath)
  await evaluateCdp(
    client,
    `document.querySelector(
      '.workspaceAgentSessionHistoryOpenButton'
    )?.click()`
  )
  await waitForCdpValue(
    client,
    `document.activeElement?.matches(
      '.workspaceAgentSessionHistorySearch input'
    ) === true`,
    { timeoutMs: 5_000, description: 'the focused session-history search' }
  )
  const sessionHistoryLayout = await evaluateCdp(client, `(() => {
    const search = document.querySelector(
      '.workspaceAgentSessionHistorySearch'
    )
    const input = search?.querySelector('input')
    const searchStyle = search ? getComputedStyle(search) : null
    const inputStyle = input ? getComputedStyle(input) : null
    return {
      inputFocused: document.activeElement === input,
      inputOutlineStyle: inputStyle?.outlineStyle ?? null,
      inputOutlineWidth: inputStyle?.outlineWidth ?? null,
      searchBoxShadow: searchStyle?.boxShadow ?? null,
      overflowX: search ? search.scrollWidth - search.clientWidth : null
    }
  })()`)
  assertSessionHistoryLayout(sessionHistoryLayout)
  await captureScreenshot(client, sessionHistoryScreenshotPath)
  await evaluateCdp(
    client,
    `document.querySelector('.workspaceAgentIdentity')?.click()`
  )

  await evaluateCdp(
    client,
    `document.querySelector('[data-agent-usage-trigger]')?.click()`
  )
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.workspaceAgentUsagePopover'))`,
    { timeoutMs: 3_000, description: 'the Agent usage popover' }
  )
  const usageLayout = await evaluateCdp(client, `(() => {
    const dock = document.querySelector('.workspaceAgentDock')
    const composer = document.querySelector('.workspaceAgentComposer')
    const popover = document.querySelector('.workspaceAgentUsagePopover')
    const dockRect = dock?.getBoundingClientRect()
    const composerRect = composer?.getBoundingClientRect()
    const popoverRect = popover?.getBoundingClientRect()
    return {
      title: popover?.querySelector('header strong')?.textContent?.trim() ?? '',
      text: popover?.textContent?.trim() ?? '',
      dock: dockRect ? {
        left: dockRect.left,
        top: dockRect.top,
        right: dockRect.right,
        bottom: dockRect.bottom
      } : null,
      composer: composerRect ? {
        left: composerRect.left,
        top: composerRect.top,
        right: composerRect.right
      } : null,
      popover: popoverRect ? {
        left: popoverRect.left,
        top: popoverRect.top,
        right: popoverRect.right,
        bottom: popoverRect.bottom
      } : null,
      overflowX: popover ? popover.scrollWidth - popover.clientWidth : null
    }
  })()`)
  assertUsageLayout(usageLayout)
  await captureScreenshot(client, usageScreenshotPath)
  await evaluateCdp(
    client,
    `document.querySelector('[data-agent-usage-trigger]')?.click()`
  )
  const transcriptLinks = await evaluateCdp(client, `(() => {
    const links = [...document.querySelectorAll(
      '.workspaceAgentMessage[data-role="agent"] a'
    )]
    return links.map((link) => ({
      href: link.getAttribute('href'),
      label: link.textContent?.trim() ?? ''
    }))
  })()`)
  const locatedTranscriptLink = await evaluateCdp(client, `(() => {
    const link = [...document.querySelectorAll(
      '.workspaceAgentMessage[data-role="agent"] a'
    )].find((candidate) =>
      candidate.getAttribute('href') === 'main.typ' &&
      candidate.textContent?.trim() === 'main.typ'
    )
    if (!link) return false
    link?.scrollIntoView({ block: 'center' })
    return true
  })()`)
  if (!locatedTranscriptLink) {
    throw new Error(
      `Missing Agent workspace link: ${JSON.stringify(transcriptLinks)}`
    )
  }
  await delay(100)
  await evaluateCdp(client, `(() => {
    const link = [...document.querySelectorAll(
      '.workspaceAgentMessage[data-role="agent"] a'
    )].find((candidate) =>
      candidate.getAttribute('href') === 'main.typ' &&
      candidate.textContent?.trim() === 'main.typ'
    )
    link?.click()
  })()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.workspaceAgentLinkPopover'))`,
    { timeoutMs: 3_000, description: 'the Agent link confirmation popover' }
  )
  const linkPopoverLayout = await evaluateCdp(client, `(() => {
    const popover = document.querySelector('.workspaceAgentLinkPopover')
    const rect = popover?.getBoundingClientRect()
    const root = document.querySelector('[data-testid="tylina-root"]')
    return {
      address: popover?.querySelector('code')?.textContent?.trim() ?? '',
      actionCount: popover?.querySelectorAll('button').length ?? -1,
      rect: rect ? {
        left: rect.left,
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom
      } : null,
      viewport: [window.innerWidth, window.innerHeight],
      mode: root?.className ?? ''
    }
  })()`)
  assertLinkPopoverLayout(linkPopoverLayout)
  await evaluateCdp(
    client,
    `document.querySelector(
      '.workspaceAgentLinkPopoverActions button:first-child'
    )?.click()`
  )
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector(
      '[data-testid="workspace-sidebar"][data-collapsed="false"] ' +
      '.workspaceFileButton[data-revealed="true"][title="main.typ"]'
    ))`,
    { timeoutMs: 3_000, description: 'the linked Draft file in Files' }
  )
  const locatedLink = await evaluateCdp(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    const file = document.querySelector(
      '.workspaceFileButton[data-revealed="true"][title="main.typ"]'
    )
    return {
      mode: root?.className ?? '',
      main: file?.getAttribute('data-main') ?? null,
      revealed: file?.getAttribute('data-revealed') ?? null
    }
  })()`)
  assertLocatedAgentLink(locatedLink)
  if (skipLinkedSourceInteraction) {
    // TODO(electron-ci): Re-enable after GitHub's packaged runners
    // reliably deliver primary-modifier pointer events to Electron.
    console.warn(
      'SKIP linked Source modifier-click: unstable on packaged CI'
    )
  } else {
    await openAgentWorkspaceLinkInSource(client)
    await captureScreenshot(client, linkedSourceScreenshotPath)
  }
  console.log(JSON.stringify({
    palette: paletteLayout,
    agent: agentLayout,
    agentPicker: agentPickerLayout,
    transcript: transcriptLayout,
    history: historyLayout,
    sessions: sessionMenuLayout,
    sessionHistory: sessionHistoryLayout,
    usage: usageLayout,
    linkPopover: linkPopoverLayout,
    locatedLink,
    linkedSourceInteraction: skipLinkedSourceInteraction
      ? 'skipped'
      : 'passed',
    screenshots: {
      palette: paletteScreenshotPath,
      agent: agentScreenshotPath,
      agentPicker: agentPickerScreenshotPath,
      transcript: transcriptScreenshotPath,
      history: historyScreenshotPath,
      sessions: sessionsScreenshotPath,
      sessionHistory: sessionHistoryScreenshotPath,
      usage: usageScreenshotPath,
      ...(skipLinkedSourceInteraction
        ? {}
        : { linkedSource: linkedSourceScreenshotPath })
    }
  }, null, 2))
} catch (error) {
  const failureState = client
    ? await evaluateCdp(client, `(() => ({
        dockStatus: document.querySelector('.workspaceAgentDockFrame')
          ?.getAttribute('data-status') ?? null,
        activityOpen: document.querySelector('.workspaceAgentActivity')?.open ?? null,
        activityText: document.querySelector('.workspaceAgentActivity')
          ?.textContent?.slice(-1000) ?? null,
        messages: [...document.querySelectorAll('.workspaceAgentMessage')].map(
          (message) => ({
            role: message.getAttribute('data-role'),
            text: message.textContent?.slice(-1000) ?? ''
          })
        ),
        error: document.querySelector('.workspaceAgentError')?.textContent ?? null
      }))()`).catch(() => null)
    : null
  throw new Error(
    `${error instanceof Error ? error.message : String(error)}\n` +
    `Renderer state:\n${JSON.stringify(failureState, null, 2)}\n` +
    `Electron output:\n${formatElectronFailureOutput(child.readLog())}`
  )
} finally {
  if (client) {
    await client.send('Browser.close').catch(() => undefined)
    client.close()
  }
  await child.dispose()
  await removeTemporaryRoot(temporaryRootPath)
}

async function writeConfiguredAgent(userDataPath) {
  const filePath = join(userDataPath, 'v1', 'agents.json')
  await mkdir(dirname(filePath), { recursive: true })
  await writeFile(filePath, `${JSON.stringify({
    version: 1,
    agents: [{
      id: 'configured-fixture',
      name: 'Local ACP Fixture',
      command: process.execPath,
      args: [fixturePath]
    }]
  }, null, 2)}\n`, 'utf8')
}

function assertPaletteLayout(layout) {
  if (
    layout.invocation !== 'agent' ||
    !layout.palette ||
    layout.palette.left < 0 ||
    layout.palette.top < 0 ||
    layout.palette.right > layout.viewport[0] + 1 ||
    layout.palette.bottom > layout.viewport[1] + 1 ||
    layout.paletteOverflowX > 1 ||
    layout.resultsOverflowX > 1 ||
    layout.groupOverflowX > 1 ||
    layout.skillCount < 15 ||
    !layout.skillIds.includes('continue-writing') ||
    !layout.skillIds.includes('typst-authoring') ||
    !layout.skillIds.includes('write-math-proof') ||
    !layout.skillIds.includes('build-table') ||
    layout.skillOverflowX.some((overflow) => overflow > 1) ||
    !layout.genericLabel ||
    !layout.continueLabel
  ) {
    throw new Error(`Unexpected Agent Quick Insert layout: ${JSON.stringify(layout)}`)
  }
}

function assertAgentDirectory(directory) {
  if (
    directory.directoryCount !== 1 ||
    directory.categories.at(-1) !== 'ai' ||
    !directory.directoryLabel
  ) {
    throw new Error(
      `Unexpected Agent Quick Insert directory: ${JSON.stringify(directory)}`
    )
  }
}

function assertAgentLayout(layout) {
  if (
    !layout.frame ||
    layout.frame.left < 0 ||
    layout.frame.top < 0 ||
    layout.frame.right > layout.viewport[0] + 1 ||
    layout.frame.bottom > layout.viewport[1] + 1 ||
    layout.frameOverflowX > 1 ||
    layout.dockOverflowX > 1 ||
    layout.composerOverflowX > 1 ||
    layout.context !== null ||
    !['Work with an agent', '与 Agent 协作'].includes(layout.welcomeTitle) ||
    layout.welcomeText.includes('Ready to write here') ||
    layout.welcomeText.includes('已准备在这里写作') ||
    layout.starterIds.join(',') !==
      'summarize-content,improve-writing,quick-slides,write-cv,create-poster,engrave-music' ||
    !layout.hasMoreSkills ||
    !layout.attachmentText.includes('main.typ') ||
    !layout.skillSelected ||
    !layout.prompt.trim() ||
    !layout.promptFocused ||
    layout.userMessageCount !== 0 ||
    layout.leakedSourceAnchors
  ) {
    throw new Error(`Unexpected Agent insertion draft: ${JSON.stringify(layout)}`)
  }
}

function assertTranscriptLayout(layout) {
  const disclosureAlignment = layout.disclosureRightEdges.length > 0
    ? Math.max(...layout.disclosureRightEdges) -
      Math.min(...layout.disclosureRightEdges)
    : Number.POSITIVE_INFINITY
  const activityIconAlignment = layout.activityIconCenters.length > 0
    ? Math.max(...layout.activityIconCenters) -
      Math.min(...layout.activityIconCenters)
    : Number.POSITIVE_INFINITY
  if (
    layout.activityCount !== 2 ||
    layout.activityOpen.some((open) => open !== false) ||
    layout.activityThoughtCount !== 2 ||
    layout.activityToolCount !== 2 ||
    layout.toolDetailCount !== 2 ||
    layout.thoughtFontSizes.some((size) => size !== '9px') ||
    layout.toolFontSizes.some((size) => size !== '9px') ||
    layout.mutationToolCount !== 1 ||
    layout.standaloneThoughtCount !== 0 ||
    layout.markdownHeadingCount !== 1 ||
    layout.markdownListItemCount !== 2 ||
    layout.markdownTableCount !== 1 ||
    layout.markdownStrikeCount !== 1 ||
    layout.markdownCodeCount !== 1 ||
    layout.markdownQuoteCount !== 1 ||
    !layout.userPrompt.endsWith('补充验收内容') ||
    layout.userPromptLeaksInternalContext ||
    disclosureAlignment > 1 ||
    activityIconAlignment > 1 ||
    layout.transcriptOverflowX > 1
  ) {
    throw new Error(
      `Unexpected compact Agent transcript: ${JSON.stringify(layout)}`
    )
  }
}

function assertTranscriptStability(stability) {
  if (
    !stability.sameResponseNode ||
    stability.selectedText !== '检查结果' ||
    stability.mutationCount !== 0 ||
    stability.copyActionCount !== 1 ||
    stability.literalThoughtCount !== 1 ||
    stability.renderedThoughtStrongCount !== 0
  ) {
    throw new Error(
      `Unexpected settled Agent transcript: ${JSON.stringify(stability)}`
    )
  }
}

function assertHistoryLayout(layout) {
  if (
    layout.activeVersionCount !== 1 ||
    !layout.activeVersionText ||
    !layout.activeFileText.includes('main.typ') ||
    !layout.diffText.includes('Agent review fixture') ||
    !layout.diffText.includes('First checkpoint.') ||
    typeof layout.leftInset !== 'number' ||
    typeof layout.rightInset !== 'number' ||
    typeof layout.topInset !== 'number' ||
    typeof layout.bottomInset !== 'number' ||
    Math.abs(layout.leftInset - layout.rightInset) > 1 ||
    Math.abs(layout.topInset - layout.bottomInset) > 1 ||
    Math.min(
      layout.leftInset,
      layout.rightInset,
      layout.topInset,
      layout.bottomInset
    ) < 27 ||
    layout.overflowX > 1
  ) {
    throw new Error(
      `Unexpected Agent edit history review: ${JSON.stringify(layout)}`
    )
  }
}

function assertSessionMenuLayout(layout) {
  if (
    layout.recentCount !== 3 ||
    layout.recentTitles.some((title) => !title) ||
    !layout.hasMore ||
    layout.overflowX > 1
  ) {
    throw new Error(
      `Unexpected recent Agent sessions: ${JSON.stringify(layout)}`
    )
  }
}

function assertSessionHistoryLayout(layout) {
  if (
    !layout.inputFocused ||
    layout.inputOutlineStyle !== 'none' ||
    layout.inputOutlineWidth !== '0px' ||
    !layout.searchBoxShadow ||
    layout.searchBoxShadow === 'none' ||
    layout.overflowX > 1
  ) {
    throw new Error(
      `Unexpected session-history focus ring: ${JSON.stringify(layout)}`
    )
  }
}

function assertUsageLayout(layout) {
  if (
    !layout.dock ||
    !layout.composer ||
    !layout.popover ||
    layout.popover.left < layout.composer.left - 1 ||
    layout.popover.right > layout.composer.right + 1 ||
    layout.popover.top < layout.dock.top - 1 ||
    layout.popover.bottom > layout.composer.top ||
    !layout.title ||
    !layout.text.includes('179') ||
    !layout.text.includes('79') ||
    layout.overflowX > 1
  ) {
    throw new Error(`Unexpected Agent usage popover: ${JSON.stringify(layout)}`)
  }
}

function assertLinkPopoverLayout(layout) {
  if (
    !layout.rect ||
    layout.rect.left < 0 ||
    layout.rect.top < 0 ||
    layout.rect.right > layout.viewport[0] + 1 ||
    layout.rect.bottom > layout.viewport[1] + 1 ||
    layout.address !== 'main.typ' ||
    layout.actionCount !== 2 ||
    !layout.mode.includes('mode-document')
  ) {
    throw new Error(
      `Unexpected Agent link confirmation: ${JSON.stringify(layout)}`
    )
  }
}

function assertLocatedAgentLink(link) {
  if (
    !link.mode.includes('mode-document') ||
    link.main !== 'true' ||
    link.revealed !== 'true'
  ) {
    throw new Error(
      `Unexpected Agent link Files location: ${JSON.stringify(link)}`
    )
  }
}

async function dispatchPromptHistoryShortcut(client, direction) {
  const primaryModifier = process.platform === 'darwin' ? 4 : 2
  const modifiers = primaryModifier | (direction === 'redo' ? 8 : 0)
  for (const type of ['rawKeyDown', 'keyUp']) {
    await client.send('Input.dispatchKeyEvent', {
      type,
      key: direction === 'redo' ? 'Z' : 'z',
      code: 'KeyZ',
      modifiers,
      windowsVirtualKeyCode: 90
    })
  }
}

async function captureScreenshot(client, path) {
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: false
  })
  await writeFile(path, Buffer.from(screenshot.data, 'base64'))
}

function launchElectron({ userDataPath, remoteDebuggingPort }) {
  const command = packagedExecutable
    ? {
        command: resolve(packagedExecutable),
        args: [`--remote-debugging-port=${remoteDebuggingPort}`]
      }
    : createElectronViteCommand({
        mode: 'preview',
        remoteDebuggingPort
      })
  const processHandle = crossSpawn(command.command, command.args, {
    cwd: repoRootPath,
    env: {
      ...process.env,
      TYLINA_ELECTRON_REMOTE_DEBUGGING_PORT: String(remoteDebuggingPort),
      TYLINA_ACP_FIXTURE_EDIT: '1',
      ...(packagedExecutable
        ? {}
        : { TYLINA_TINYMIST_SIDECAR: sidecarPath }),
      TYLINA_USER_DATA_DIR: userDataPath
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let log = ''
  let disposed = false
  for (const stream of [processHandle.stdout, processHandle.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      log = `${log}${chunk}`.slice(-40_000)
    })
  }

  return {
    process: processHandle,
    readLog: () => log.trim(),
    async dispose() {
      if (disposed) return
      disposed = true
      await stopChildProcess(processHandle)
    }
  }
}

async function waitForDevtoolsTarget(port, child) {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    if (child.process.exitCode !== null || child.process.signalCode !== null) {
      throw new Error('Electron exited before exposing a DevTools target')
    }
    try {
      const targets = await readCdpTargets(port)
      const target = targets.find((candidate) =>
        candidate.type === 'page' &&
        candidate.webSocketDebuggerUrl &&
        !candidate.url.startsWith('devtools://')
      )
      if (target) return target
    } catch {
      // The debugging endpoint is not listening yet.
    }
    await delay(100)
  }
  throw new Error('Timed out waiting for the Electron DevTools target')
}

function reserveLoopbackPort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : null
      server.close((error) => {
        if (error) reject(error)
        else if (!port) reject(new Error('Cannot reserve a loopback port'))
        else resolvePort(port)
      })
    })
  })
}

async function removeTemporaryRoot(path) {
  const expectedPrefix = join(tmpdir(), 'tylina-agent-quick-insert-smoke-')
  if (!path.startsWith(expectedPrefix)) {
    throw new Error(`Refusing to remove unexpected smoke-test path: ${path}`)
  }
  await rm(path, { recursive: true, force: true })
}
