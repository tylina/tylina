import assert from 'node:assert/strict'
import test from 'node:test'

import { REAL_CODEX_SKILL_CASES } from './agent-skills-real-codex-cases.mjs'
import { assertRealCodexSkillCase } from './agent-skills-real-codex-evidence.mjs'

const testCase = {
  id: 'create-social-cover',
  target: 'blank',
  mutation: 'required',
  requireTemplate: true,
  requireRender: true,
  expectSource: ['Design', 'Systems'],
  maxToolCalls: {
    tylina_list_templates: 1,
    tylina_inspect_template: 1,
    tylina_materialize_template: 1
  },
  forbidDuplicateRenderVariants: true,
  expectRenderPixels: [
    { width: 1080, height: 1350 },
    { width: 360, height: 450 }
  ]
}

test('keeps the real Codex audit inventory complete and unique', () => {
  const ids = REAL_CODEX_SKILL_CASES.map(({ id }) => id)
  assert.equal(ids.length, 24)
  assert.equal(new Set(ids).size, ids.length)
})

test('accepts one real-sized and one feed-sized render with the required workflow', () => {
  const evidence = createEvidence()
  assert.doesNotThrow(() => assertRealCodexSkillCase(evidence))
})

test('rejects a repeated render of the same image and PPI', () => {
  const evidence = createEvidence()
  evidence.events.push(...toolPair('render-duplicate', 'tylina_render_page', {
    mainFile: 'demo.typ',
    page: 1,
    ppi: 72,
    imageSizePixels: { width: 1080, height: 1350 }
  }))
  evidence.toolNames.push('mcp.Tylina.tylina_render_page')
  assert.throws(
    () => assertRealCodexSkillCase(evidence),
    /rendered an unchanged page\/PPI variant more than once/
  )
})

test('allows a dependency edit that changes the rendered image at the same page and PPI', () => {
  const evidence = createEvidence()
  evidence.events.push(...toolPair(
    'dependency-edit',
    'edit',
    { path: 'dependency.typ', applied: true },
    { file_path: 'dependency.typ' },
    'edit'
  ))
  evidence.events.push(...toolPair('render-after-dependency-edit', 'tylina_render_page', {
    mainFile: 'demo.typ',
    page: 1,
    ppi: 72,
    imageSizePixels: { width: 1080, height: 1350 }
  }))
  evidence.toolNames.push('mcp.Tylina.tylina_render_page')
  assert.doesNotThrow(() => assertRealCodexSkillCase(evidence))
})

test('does not treat a Skill resource name in readable output as a completed exact read', () => {
  const evidence = createEvidence()
  evidence.testCase = {
    ...evidence.testCase,
    requireSkillResources: ['typst-music/SKILL.md']
  }
  evidence.events.push(
    {
      type: 'tool-call',
      toolCallId: 'coincidental-output',
      title: 'mcp.Tylina.tylina',
      status: 'in_progress',
      details: {
        input: JSON.stringify({
          command: 'skill.read',
          args: { path: 'typst-music/SKILL.md' }
        })
      }
    },
    {
      type: 'tool-call',
      toolCallId: 'coincidental-output',
      title: null,
      status: 'completed',
      details: { output: 'Suggestion: read typst-music/SKILL.md next.' }
    }
  )
  assert.throws(
    () => assertRealCodexSkillCase(evidence),
    /did not read required Skill resource typst-music\/SKILL\.md/
  )
})

test('accepts a localized Scoryst score without requiring an English title', () => {
  const musicCase = REAL_CODEX_SKILL_CASES.find(({ id }) => id === 'engrave-music')
  assert.ok(musicCase)
  const source = `#import "@preview/scoryst:0.2.0": score

#let tune = \`\`\`abc
M:4/4
K:C
C C G G | A A G2 | F F E E | D D C2 |
G G F F | E E D2 | G G F F | E E D2 |
C C G G | A A G2 | F F E E | D D C2 |
\`\`\`.text

= 小星星

#score(tune)
`
  const events = [
    {
      type: 'user-message',
      skill: { id: 'engrave-music', target: 'blank' }
    },
    ...toolPair('music-skill', 'tylina_read_skill_resource', {}, {
      path: 'typst-music/SKILL.md'
    }),
    ...toolPair('scoryst-readme', 'tylina_read_skill_resource', {}, {
      path: '_shared/packages/scoryst/README.md'
    }),
    ...toolPair('scoryst-demo', 'tylina_read_skill_resource', {}, {
      path: '_shared/packages/scoryst/demo.typ'
    }),
    ...toolPair('music-validate', 'tylina_validate_document', { valid: true }),
    ...toolPair('music-render', 'tylina_render_page', {
      mainFile: 'main.typ',
      page: 1,
      ppi: 144,
      imageSizePixels: { width: 1191, height: 839 }
    })
  ]
  assert.doesNotThrow(() => assertRealCodexSkillCase({
    testCase: musicCase,
    beforeWorkspace: {
      'main.typ': { bytes: 0, source: '' }
    },
    afterWorkspace: {
      'main.typ': { bytes: Buffer.byteLength(source), source }
    },
    activeMainFile: 'main.typ',
    response: '已完成《小星星》乐谱。',
    toolNames: events
      .filter((event) => event.status === 'in_progress')
      .map((event) => event.title),
    events,
    ui: {
      compileStatus: 'success',
      selectedSkillIds: ['engrave-music'],
      unresolvedPermissions: 0
    }
  }))
})

function createEvidence() {
  const events = [
    {
      type: 'user-message',
      skill: { id: 'create-social-cover', target: 'blank' }
    },
    ...toolPair('skill', 'tylina_read_skill_resource', {}, {
      path: 'typst-social-cover/SKILL.md'
    }),
    ...toolPair('list', 'tylina_list_templates', {}),
    ...toolPair('inspect', 'tylina_inspect_template', {}),
    ...toolPair('materialize', 'tylina_materialize_template', {}),
    ...toolPair('set-main', 'tylina_set_main_file', { mainFile: 'demo.typ' }),
    ...toolPair('validate', 'tylina_validate_document', { valid: true }),
    ...toolPair('summary', 'tylina_render_summary', { pageCount: 1 }),
    ...toolPair('render-full', 'tylina_render_page', {
      mainFile: 'demo.typ',
      page: 1,
      ppi: 72,
      imageSizePixels: { width: 1080, height: 1350 }
    }),
    ...toolPair('render-feed', 'tylina_render_page', {
      mainFile: 'demo.typ',
      page: 1,
      ppi: 24,
      imageSizePixels: { width: 360, height: 450 }
    })
  ]
  return {
    testCase,
    beforeWorkspace: {
      'main.typ': { bytes: 0, source: '' }
    },
    afterWorkspace: {
      'main.typ': { bytes: 0, source: '' },
      'demo.typ': {
        bytes: 42,
        source: 'Design #linebreak()Systems'
      }
    },
    activeMainFile: 'demo.typ',
    response: '完成',
    toolNames: events
      .filter((event) => event.status === 'in_progress')
      .map((event) => event.title),
    events,
    ui: {
      compileStatus: 'success',
      selectedSkillIds: ['create-social-cover'],
      unresolvedPermissions: 0
    }
  }
}

function toolPair(id, tool, structuredContent, input = {}, kind = null) {
  const title = `mcp.Tylina.${tool}`
  const command = ({
    tylina_validate_document: 'document.validate',
    tylina_render_page: 'render.page',
    tylina_render_summary: 'render.summary',
    tylina_set_main_file: 'document.setMain',
    tylina_list_templates: 'template.list',
    tylina_inspect_template: 'template.inspect',
    tylina_materialize_template: 'template.create',
    tylina_export_document: 'document.export',
    tylina_read_skill_resource: 'skill.read'
  })[tool]
  return [
    {
      type: 'tool-call',
      toolCallId: id,
      title,
      kind,
      status: 'in_progress',
      details: { input: JSON.stringify(input) },
      ...(command ? { receipt: { command, args: input } } : {})
    },
    {
      type: 'tool-call',
      toolCallId: id,
      title: null,
      kind,
      status: 'completed',
      details: { output: `${tool} completed.` },
      ...(command ? { receipt: { structuredContent } } : {})
    }
  ]
}
