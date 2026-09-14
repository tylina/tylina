import { afterEach, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '../index'
import { createTinymistClient } from './tinymist-client'
import { createSidecarRequest } from './sidecar-request'
import { utf16OffsetToUtf8Offset, utf8OffsetToUtf16Offset } from './source-offset'
import { expectWorkspaceValidation } from './workspace-validation-response'

afterEach(() => vi.unstubAllGlobals())

test('protocol offsets and text resources work without Node globals', () => {
  vi.stubGlobal('Buffer', undefined)
  const source = 'A中😀B'
  expect(utf16OffsetToUtf8Offset(source, 4)).toBe(8)
  expect(utf8OffsetToUtf16Offset(source, 8)).toBe(4)
  const workspace = createWorkspaceState({
    rootPath: '/project', mainFilePath: '/project/main.typ',
    files: { '/project/main.typ': source, '/project/参考文献.bib': '题目😀' }
  })
  const request = createSidecarRequest(workspace, { kind: 'validateWorkspace' })
  expect(request.workspace.resources).toEqual([{ path: '/project/参考文献.bib', contentsBase64: '6aKY55uu8J+YgA==' }])
  expect(request.workspace.allowWorkspaceDisk).toBe(false)
})

test('the shared client converts UTF-16 requests and UTF-8 provider replies', async () => {
  vi.stubGlobal('Buffer', undefined)
  const workspace = createWorkspaceState({
    rootPath: '/project', mainFilePath: '/project/main.typ', files: { '/project/main.typ': '中😀Hello' }
  })
  const client = createTinymistClient({
    request: async (request) => {
      expect(request.query).toMatchObject({ kind: 'documentTargetForSourceOffset', offset: 7 })
      return { target: { kind: 'text', range: {
        filePath: '/project/main.typ',
        start: { path: '/project/main.typ', offset: 7, line: 0, column: 7 },
        end: { path: '/project/main.typ', offset: 12, line: 0, column: 12 }
      } } }
    },
    dispose() {}
  })
  const target = await client.documentTargetForSourceOffset({ workspace, filePath: '/project/main.typ', offset: 3 })
  expect(target?.range.start.offset).toBe(3)
  expect(target?.range.end.offset).toBe(8)
  client.dispose()
})

test('the shared client preserves bounded Typst evaluation values', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/project',
    mainFilePath: '/project/main.typ',
    files: { '/project/main.typ': '= Main' }
  })
  const request = vi.fn(async (_request: ReturnType<typeof createSidecarRequest>) => ({
    documentEvaluation: {
      value: [{ func: 'text', text: 'Main' }],
      warnings: ['Example warning']
    }
  }))
  const client = createTinymistClient({ request, dispose() {} })

  await expect(client.evaluateExpression({
    workspace,
    expression: 'query(heading).map(it => it.body)'
  })).resolves.toEqual({
    value: [{ func: 'text', text: 'Main' }],
    warnings: ['Example warning']
  })
  expect(request.mock.calls[0]![0].query).toEqual({
    kind: 'evaluateExpression',
    expression: 'query(heading).map(it => it.body)'
  })
  client.dispose()
})

test('browser protocol cannot accept disk-only diagnostics without a native ownership policy', () => {
  const workspace = createWorkspaceState({
    rootPath: '/project', mainFilePath: '/project/main.typ', rootAccess: 'filesystem',
    files: { '/project/main.typ': '' }
  })
  expect(() => expectWorkspaceValidation(workspace, { workspaceValidation: {
    valid: false, diagnostics: [{ severity: 'error', message: 'unavailable file', range: {
      filePath: '/project/unloaded.typ',
      start: { offset: 0, line: 0, column: 0 }, end: { offset: 1, line: 0, column: 1 }
    } }]
  } })).toThrow('invalid diagnostic source range')
})
