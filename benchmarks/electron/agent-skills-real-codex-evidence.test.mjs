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
  assert.equal(ids.length, 23)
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
  return [
    {
      type: 'tool-call',
      toolCallId: id,
      title,
      kind,
      status: 'in_progress',
      details: { input: JSON.stringify(input) }
    },
    {
      type: 'tool-call',
      toolCallId: id,
      title: null,
      kind,
      status: 'completed',
      details: {
        output: JSON.stringify({ result: { structuredContent } })
      }
    }
  ]
}
