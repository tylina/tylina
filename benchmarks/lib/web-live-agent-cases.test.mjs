import assert from 'node:assert/strict'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  REAL_CODEX_SKILL_CASES
} from '../electron/agent-skills-real-codex-cases.mjs'
import {
  selectWebLiveAgentCases,
  WEB_LIVE_AGENT_CASES
} from '../agent/web-live-agent-cases.mjs'

const skillsRoot = fileURLToPath(new URL(
  '../../integrations/tylina-skill/skills/', import.meta.url
))

test('Web live Agent cases are complete, unique, and reuse Electron definitions', () => {
  assert.deepEqual(
    WEB_LIVE_AGENT_CASES.map(({ id }) => id),
    [
      'engrave-music',
      'build-chart',
      'write-pseudocode',
      'build-diagram',
      'write-operations-handbook',
      'quick-slides',
      'create-exam',
      'write-cv',
      'create-poster',
      'audit-citations',
      'write-scientific-measurements',
      'typeset-interlinear-gloss',
      'write-meeting-minutes',
      'write-thesis-plan',
      'clarify-table',
      'engrave-typed-score',
      'engrave-guitar-tablature',
      'create-qr-card',
      'ieee-paper-blank',
      'ieee-paper-existing'
    ]
  )
  assert.equal(
    new Set(WEB_LIVE_AGENT_CASES.map(({ id }) => id)).size,
    WEB_LIVE_AGENT_CASES.length
  )
  for (const webCase of WEB_LIVE_AGENT_CASES) {
    assert.equal(webCase.initialFiles['main.typ'] === undefined, false)
    assert.equal(
      webCase.requiredCommands.includes('skill.read'),
      webCase.requiredResourcePaths.length > 0
    )
    if (webCase.mutationExpectation === 'required') {
      assert.equal(webCase.requiredCommands.includes('document.validate'), true)
      assert.equal(webCase.requiredCommands.includes('render.summary'), true)
      assert.equal(webCase.requiredCommands.includes('render.page'), true)
    } else {
      assert.equal(webCase.requiredCommands.includes('read'), true)
      assert.equal(webCase.requiredCommands.includes('render.summary'), false)
      assert.equal(webCase.requiredCommands.includes('render.page'), false)
    }
    assert.equal(Number.isInteger(webCase.maxToolCalls), true)
    assert.equal(Number.isInteger(webCase.maxFailedToolCalls), true)
    assert.equal(Number.isInteger(webCase.maxModelAttempts), true)
    assert.equal(Number.isInteger(webCase.maxTotalTokens), true)
    assert.equal(Number.isInteger(webCase.expectedFinalTextFileCount), true)
    assert.equal(Number.isInteger(webCase.expectedFinalResourceCount), true)
    assert.equal(Number.isInteger(webCase.maxFinalFolderCount), true)
    assert.equal(['smoke', 'full'].includes(webCase.coverage), true)
    assert.equal(
      ['required', 'forbidden'].includes(webCase.mutationExpectation),
      true
    )
    assert.equal(Array.isArray(webCase.expectedResponseFragments), true)
    assert.equal(Array.isArray(webCase.requiredWorkspaceReadPaths), true)
    assert.equal(webCase.maxToolCalls > 0, true)
    assert.equal(webCase.maxFailedToolCalls >= 0, true)
    assert.equal(webCase.maxModelAttempts > 0, true)
    assert.equal(webCase.maxTotalTokens > 0, true)
    assert.equal(webCase.expectedFinalTextFileCount > 0, true)
    assert.equal(webCase.expectedFinalResourceCount >= 0, true)
    assert.equal(webCase.maxFinalFolderCount >= 0, true)
    if (!webCase.electronCaseId) continue
    const electronCase = REAL_CODEX_SKILL_CASES.find(
      ({ id }) => id === webCase.electronCaseId
    )
    assert.ok(electronCase)
    assert.equal(webCase.prompt, electronCase.prompt)
    assert.equal(webCase.initialFiles['main.typ'], electronCase.source)
    assert.equal(webCase.requiredSourceFragments.length > 0, true)
    assert.equal(
      webCase.requiredResourcePaths.some((path) => path.endsWith('/SKILL.md')),
      false
    )
  }
})

test('expanded inventory covers distinct real document forms with exact page gates', () => {
  const exactPages = new Map(WEB_LIVE_AGENT_CASES.map((testCase) => [
    testCase.id, testCase.expectedPageCount
  ]))
  assert.equal(exactPages.get('write-operations-handbook'), 3)
  assert.equal(exactPages.get('quick-slides'), 5)
  assert.equal(exactPages.get('create-exam'), 2)
  assert.equal(exactPages.get('write-cv'), 1)
  assert.equal(exactPages.get('create-poster'), 1)
  assert.equal(exactPages.get('audit-citations'), 1)
  assert.equal(exactPages.get('write-scientific-measurements'), 1)
  assert.equal(exactPages.get('typeset-interlinear-gloss'), 1)
  assert.equal(exactPages.get('write-meeting-minutes'), 1)
  assert.equal(exactPages.get('write-thesis-plan'), 3)
  assert.equal(exactPages.get('clarify-table'), 1)
  assert.equal(exactPages.get('engrave-typed-score'), 1)
  assert.equal(exactPages.get('engrave-guitar-tablature'), 1)
  assert.equal(exactPages.get('create-qr-card'), 1)
  for (const id of [
    'write-operations-handbook',
    'quick-slides',
    'create-exam',
    'write-cv',
    'create-poster'
  ]) {
    const testCase = WEB_LIVE_AGENT_CASES.find((item) => item.id === id)
    assert.ok(testCase)
    assert.equal(testCase.maxPages, testCase.expectedPageCount)
    assert.equal(testCase.requiredSourceFragments.length > 3, true)
  }
})

test('tracked Skill resources and selected catalog routes exist', async () => {
  const catalog = JSON.parse(await readFile(join(skillsRoot, 'catalog.json'), 'utf8'))
  const catalogIds = new Set(catalog.entrypoints.map((entry) => entry.id))
  for (const testCase of WEB_LIVE_AGENT_CASES) {
    assert.equal(
      catalogIds.has(testCase.skillId),
      true,
      `${testCase.id} selects missing catalog route ${testCase.skillId}`
    )
    for (const path of testCase.requiredResourcePaths) {
      await assert.doesNotReject(
        access(join(skillsRoot, path)),
        `${testCase.id} references missing Skill resource ${path}`
      )
    }
  }
})

test('blank document chart case uses the artifact-neutral package example', () => {
  const chartCase = WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'build-chart')
  assert.ok(chartCase)
  assert.deepEqual(chartCase.requiredResourcePaths, [
    '_shared/packages/lilaq/README.md',
    '_shared/packages/lilaq/demo.typ'
  ])
})

test('representation requests discover bundled music and QR recipes without package-name hints', () => {
  const expectations = new Map([
    ['engrave-typed-score', 'typed-scores'],
    ['engrave-guitar-tablature', 'fretwork'],
    ['create-qr-card', 'tiaoma']
  ])
  for (const [id, packageName] of expectations) {
    const testCase = WEB_LIVE_AGENT_CASES.find((item) => item.id === id)
    assert.ok(testCase)
    assert.equal(
      testCase.prompt.toLocaleLowerCase().includes(packageName),
      false,
      `${id} gives away package ${packageName}`
    )
    assert.equal(testCase.requiredResourcePaths.some((path) =>
      path.includes(`/${packageName}/`)
    ), true)
    assert.equal(testCase.coverage, 'full')
  }
})

test('selected Skills expose every exact package resource before live routing', async () => {
  const catalog = JSON.parse(await readFile(join(skillsRoot, 'catalog.json'), 'utf8'))
  for (const id of [
    'engrave-typed-score',
    'engrave-guitar-tablature',
    'create-qr-card'
  ]) {
    const testCase = WEB_LIVE_AGENT_CASES.find((item) => item.id === id)
    assert.ok(testCase)
    const entrypoint = catalog.entrypoints.find((item) =>
      item.id === testCase.skillId
    )
    assert.ok(entrypoint)
    const instructions = await readFile(
      join(skillsRoot, entrypoint.skill, 'SKILL.md'),
      'utf8'
    )
    for (const path of testCase.requiredResourcePaths) {
      assert.equal(
        instructions.includes(path),
        true,
        `${id} selected Skill does not expose ${path}`
      )
    }
  }
})

test('template scenarios require only the state transitions their workspace needs', () => {
  const templateCaseIds = [
    'quick-slides',
    'create-exam',
    'write-cv',
    'create-poster',
    'ieee-paper-blank',
    'ieee-paper-existing'
  ]
  for (const id of templateCaseIds) {
    const testCase = WEB_LIVE_AGENT_CASES.find((item) => item.id === id)
    assert.ok(testCase)
    const startsOnUsableMain = id === 'quick-slides'
    assert.equal(testCase.requireMainFileSwitch, !startsOnUsableMain)
    assert.deepEqual(testCase.requiredCommandSequence, startsOnUsableMain
      ? ['template.create']
      : ['template.create', 'document.setMain'])
  }
  const nonTemplateCases = WEB_LIVE_AGENT_CASES.filter((testCase) =>
    !templateCaseIds.includes(testCase.id)
  )
  assert.equal(nonTemplateCases.every((testCase) =>
    testCase.requiredCommandSequence.length === 0), true)
})

test('fixed scenarios bound their final workspace shape', () => {
  const expectedFiles = new Map([
    ['engrave-music', 1],
    ['build-chart', 1],
    ['write-pseudocode', 1],
    ['build-diagram', 1],
    ['write-operations-handbook', 1],
    ['quick-slides', 5],
    ['create-exam', 4],
    ['write-cv', 3],
    ['create-poster', 4],
    ['audit-citations', 1],
    ['write-scientific-measurements', 1],
    ['typeset-interlinear-gloss', 1],
    ['write-meeting-minutes', 1],
    ['write-thesis-plan', 1],
    ['clarify-table', 1],
    ['engrave-typed-score', 1],
    ['engrave-guitar-tablature', 1],
    ['create-qr-card', 1],
    ['ieee-paper-blank', 3],
    ['ieee-paper-existing', 3]
  ])
  for (const testCase of WEB_LIVE_AGENT_CASES) {
    assert.equal(
      testCase.expectedFinalTextFileCount,
      expectedFiles.get(testCase.id)
    )
    assert.equal(testCase.expectedFinalResourceCount, 0)
    assert.equal(
      testCase.maxFinalFolderCount,
      testCase.requireMainFileSwitch ? 2 : 0
    )
  }
})

test('cases reject redundant discovery while templates may inspect their package API', () => {
  const commonForbidden = [
    'skill.list', 'package.list', 'document.eval',
    'document.export', 'document.import'
  ]
  for (const testCase of WEB_LIVE_AGENT_CASES) {
    assert.equal(commonForbidden.every((command) =>
      testCase.forbiddenCommands.includes(command)), true)
    assert.equal(testCase.forbiddenCommands.includes('help'), false)
    assert.equal(testCase.forbiddenCommands.includes('document.eval'), true)
  }
  const exactRecipeCases = WEB_LIVE_AGENT_CASES.filter((testCase) =>
    !testCase.requiredCommands.includes('template.create')
  )
  assert.equal(exactRecipeCases.every((testCase) =>
    testCase.forbiddenCommands.includes('package.inspect')), true)
  assert.equal(exactRecipeCases.every((testCase) =>
    ['template.list', 'template.inspect', 'template.create', 'document.setMain']
      .every((command) => testCase.forbiddenCommands.includes(command))), true)
  const inspectableTemplateCases = WEB_LIVE_AGENT_CASES.filter((testCase) =>
    testCase.requiredCommands.includes('template.create') &&
      testCase.id !== 'create-exam'
  )
  assert.equal(inspectableTemplateCases.every((testCase) =>
    !testCase.forbiddenCommands.includes('package.inspect')), true)
  assert.equal(
    WEB_LIVE_AGENT_CASES.find(({ id }) => id === 'create-exam')
      ?.forbiddenCommands.includes('package.inspect'),
    true
  )
  const handbook = WEB_LIVE_AGENT_CASES.find(({ id }) =>
    id === 'write-operations-handbook'
  )
  assert.ok(handbook)
  assert.equal(handbook.forbiddenCommands.includes('template.list'), true)
})

test('direct package-recipe tasks fail instead of normalizing tool thrash', () => {
  for (const id of [
    'engrave-music',
    'build-chart',
    'write-pseudocode',
    'build-diagram',
    'write-scientific-measurements',
    'typeset-interlinear-gloss',
    'engrave-typed-score',
    'engrave-guitar-tablature',
    'create-qr-card'
  ]) {
    const testCase = WEB_LIVE_AGENT_CASES.find((item) => item.id === id)
    assert.ok(testCase)
    assert.equal(testCase.maxFailedToolCalls, 1)
    assert.equal(testCase.maxToolCalls < 77, true)
    assert.equal(testCase.maxModelAttempts < 55, true)
  }
})

test('IEEE variants require a switched clean template main and at most two pages', () => {
  for (const testCase of WEB_LIVE_AGENT_CASES.filter(({ id }) =>
    id.startsWith('ieee-paper-')
  )) {
    assert.equal(testCase.requireMainFileSwitch, true)
    assert.equal(testCase.maxPages, 2)
    assert.equal(testCase.requiredMainFileFragments.includes('abstract:'), true)
    assert.equal(testCase.forbiddenMainFileFragments.includes('#lorem'), true)
  }
})

test('Web live Agent case selection is explicit and rejects unknown ids', () => {
  assert.deepEqual(
    selectWebLiveAgentCases().map(({ id }) => id),
    [
      'engrave-music',
      'quick-slides',
      'audit-citations',
      'write-scientific-measurements',
      'ieee-paper-existing'
    ]
  )
  assert.equal(selectWebLiveAgentCases(undefined, 'full').length, 20)
  assert.deepEqual(
    selectWebLiveAgentCases(['build-diagram', 'engrave-music'])
      .map(({ id }) => id),
    ['engrave-music', 'build-diagram']
  )
  assert.throws(
    () => selectWebLiveAgentCases(['missing']),
    /Unknown Web live Agent cases: missing/
  )
  assert.throws(
    () => selectWebLiveAgentCases(undefined, 'unknown'),
    /Unknown Web live Agent coverage: unknown/
  )
})

test('prompts state user outcomes without prescribing Agent tool calls', () => {
  const implementationHints = [
    'skill.read',
    'template.list',
    'template.inspect',
    'template.create',
    'document.setMain',
    '模板工具',
    'materialize',
    '物化',
    'demo.typ',
    'theme.md',
    'package recipe',
    'chart recipe',
    '#mitex',
    '#mi'
  ]
  for (const testCase of WEB_LIVE_AGENT_CASES) {
    for (const hint of implementationHints) {
      assert.equal(
        testCase.prompt.toLocaleLowerCase().includes(hint.toLocaleLowerCase()),
        false,
        `${testCase.id} prompt leaks implementation hint ${hint}`
      )
    }
  }
})

test('tracked cases contain no credentials or inline image payloads', () => {
  const text = JSON.stringify(WEB_LIVE_AGENT_CASES)
  assert.doesNotMatch(text, /(?:api[_-]?key|bearer\s|data:image|base64)/iu)
})
