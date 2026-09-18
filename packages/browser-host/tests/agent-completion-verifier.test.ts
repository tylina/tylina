import { TYLINA_MCP_SOURCE_REVISION_META_KEY } from '@tylina/agent-tools/ports'
import type { ToolResult } from '@tylina/agent-tools/registry'
import { expect, test } from 'vitest'
import { createAgentCompletionVerifier } from '../src/agent/completion-verifier'

function setup(options: {
  visual?: boolean
  images?: boolean
  allPages?: boolean
} = {}) {
  let revision = 1
  const verifier = createAgentCompletionVerifier({
    requireVisualEvidence: options.visual ?? false,
    visualEvidenceAvailable: options.images ?? true,
    requireAllPages: options.allPages,
    sourceRevision: () => revision
  })
  return {
    verifier,
    mutate(next = revision + 1) { revision = next },
    call(command: string, result: ToolResult, imageDelivered = command === 'render.page') {
      verifier.observeTool('tylina', { command, args: {} }, 'completed', {
        imageDelivered,
        result
      })
    }
  }
}

function receipt(
  revision: number,
  structuredContent: Record<string, unknown>
): ToolResult {
  return {
    content: [],
    structuredContent: { valid: true, mainFile: 'main.typ', ...structuredContent },
    _meta: { [TYLINA_MCP_SOURCE_REVISION_META_KEY]: revision }
  }
}

test('read-only turns never request document completion evidence', () => {
  const fixture = setup({ visual: true })
  fixture.call('render.page', receipt(1, { page: 1 }))
  expect(fixture.verifier.instruction()).toBeNull()
})

test('binds validation to the current canonical source revision', () => {
  const fixture = setup()
  fixture.mutate(2)
  expect(fixture.verifier.instruction()).toContain('document.validate')
  fixture.call('document.validate', receipt(1, {}))
  expect(fixture.verifier.instruction()).toContain('document.validate')
  fixture.call('document.validate', receipt(2, {}))
  expect(fixture.verifier.instruction()).toBeNull()
})

test('a user edit after validation makes the older receipt stale', () => {
  const fixture = setup()
  fixture.mutate(2)
  fixture.call('document.validate', receipt(2, {}))
  expect(fixture.verifier.instruction()).toBeNull()
  fixture.mutate(3)
  expect(fixture.verifier.instruction()).toContain('document.validate')
})

test('visual local work requires current summary and one current image page', () => {
  const fixture = setup({ visual: true })
  fixture.mutate(2)
  fixture.call('document.validate', receipt(2, {}))
  fixture.call('render.summary', receipt(2, { pageCount: 3 }))
  fixture.call('render.page', receipt(2, { page: 2 }))
  expect(fixture.verifier.instruction()).toBeNull()
})

test('global visual work requires every summarized page at the same revision', () => {
  const fixture = setup({ visual: true, allPages: true })
  fixture.call('render.page', receipt(1, { page: 2 }))
  fixture.mutate(2)
  fixture.call('document.validate', receipt(2, {}))
  fixture.call('render.summary', receipt(2, { pageCount: 3 }))
  fixture.call('render.page', receipt(2, { page: 1 }))
  fixture.call('render.page', receipt(2, { page: 3 }))
  const instruction = fixture.verifier.instruction()
  expect(instruction).toContain('{"command":"render.page","args":{"page":2}}')
  expect(instruction).not.toContain('{"command":"render.page","args":{"page":1}}')
  expect(instruction).not.toContain('{"command":"render.page","args":{"page":3}}')
  fixture.call('render.page', receipt(2, { page: 2 }))
  expect(fixture.verifier.instruction()).toBeNull()
})

test('a receipt without internal canonical revision metadata is rejected', () => {
  const fixture = setup()
  fixture.mutate(2)
  fixture.call('document.validate', {
    content: [],
    structuredContent: { valid: true, mainFile: 'main.typ' }
  })
  expect(fixture.verifier.instruction()).toContain('document.validate')
})

test('failed receipts do not satisfy completion and rendering opts into visual review', () => {
  const fixture = setup()
  fixture.mutate(2)
  fixture.verifier.observeTool('tylina', { command: 'document.validate' }, 'failed')
  fixture.verifier.observeTool('tylina', { command: 'render.page' }, 'failed', {
    imageDelivered: true
  })
  const instruction = fixture.verifier.instruction()
  expect(instruction).toContain('document.validate')
  expect(instruction).toContain('render.summary')
  expect(instruction).toContain('render.page')
})

test('summary metadata alone does not turn a non-visual task into visual review', () => {
  const fixture = setup()
  fixture.mutate(2)
  fixture.call('document.validate', receipt(2, {}))
  fixture.call('render.summary', receipt(2, { pageCount: 1 }))
  expect(fixture.verifier.instruction()).toBeNull()
})

test('a text-only connection does not require withheld visual evidence', () => {
  const fixture = setup({ visual: true, images: false })
  fixture.mutate(2)
  fixture.call('document.validate', receipt(2, {}))
  expect(fixture.verifier.instruction()).toBeNull()
})

test('local visual work does not force unaffected pages onto the new revision', () => {
  const fixture = setup({ visual: true })
  fixture.call('render.summary', receipt(1, { pageCount: 3 }))
  fixture.call('render.page', receipt(1, { page: 1 }))
  fixture.call('render.page', receipt(1, { page: 2 }))
  fixture.call('render.page', receipt(1, { page: 3 }))
  fixture.mutate(2)
  fixture.call('document.validate', receipt(2, {}))
  fixture.call('render.summary', receipt(2, { pageCount: 3 }))
  fixture.call('render.page', receipt(2, { page: 2 }))
  expect(fixture.verifier.instruction()).toBeNull()
})

test('an image-enabled connection rejects a page receipt with no delivered image', () => {
  const fixture = setup({ visual: true })
  fixture.mutate(2)
  fixture.call('document.validate', receipt(2, {}))
  fixture.call('render.summary', receipt(2, { pageCount: 1 }))
  fixture.call('render.page', receipt(2, { page: 1 }), false)
  expect(fixture.verifier.instruction()).toContain('render.page')
})
