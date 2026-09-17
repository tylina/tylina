import { afterEach, expect, test, vi } from 'vitest'
import { createWorkspaceState } from '../index'
import { createTinymistClient } from './tinymist-client'
import { createSidecarRequest } from './sidecar-request'
import { expectPresentationExportModel } from './sidecar-response'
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

test('the shared client validates and returns the real presentation frame model', async () => {
  const workspace = createWorkspaceState({
    rootPath: '/project',
    mainFilePath: '/project/main.typ',
    files: { '/project/main.typ': '= Slide' }
  })
  const request = vi.fn(async (_request: ReturnType<typeof createSidecarRequest>) => ({
    presentationExportModel: {
      pages: [{
        pageIndex: 0,
        width: 720,
        height: 405,
        background: { kind: 'solid', color: '#ffffff' },
        fallbackLayers: [],
        elements: [{
          kind: 'text', paintOrder: 0, x: 72, y: 54, width: 300, height: 30,
          text: 'Slide', fontFamily: 'Arial', fontSize: 20, baseline: 76,
          color: '#000000', bold: false, italic: false,
          rtl: false,
          textBox: {
            id: 'paragraph-a-line-0', paragraphId: 'paragraph-a', lineIndex: 0,
            x: 60, width: 600, alignment: 'center', reflow: false
          }
        }, {
          kind: 'rectangle', paintOrder: 1, x: 72, y: 130, width: 200, height: 40,
          fillColor: '#abcdef'
        }, {
          kind: 'image', paintOrder: 2, x: 500, y: 130, width: 100, height: 60,
          mediaType: 'image/jpeg', dataBase64: '/9j/2Q==', altText: 'A result'
        }, {
          kind: 'slideLink', x: 72, y: 90, width: 100, height: 20,
          pageIndex: 0
        }],
        vectorGroups: [{
          id: 'formula-1', kind: 'math', x: 400, y: 100, width: 80, height: 40
        }],
        fallbackTextCount: 0,
        fallbackShapeCount: 0
      }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 2,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  }))
  const client = createTinymistClient({ request, dispose() {} })

  const model = await client.compilePresentationModel({ workspace })
  expect(model).toMatchObject({
    editableTextCount: 1,
    editableShapeCount: 2
  })
  expect(model.pages[0]).toMatchObject({
    pageIndex: 0,
    background: { kind: 'solid', color: '#ffffff' },
    vectorGroups: [{ id: 'formula-1', kind: 'math' }]
  })
  expect(model.pages[0]?.elements[0]).toMatchObject({
    textBox: { alignment: 'center', x: 60, width: 600 }
  })
  expect(request.mock.calls[0]![0].query).toEqual({ kind: 'compilePresentationModel' })
  client.dispose()
})

test('presentation model validation matches frame tolerance and rejects unbounded page counts', () => {
  const page = {
    pageIndex: 0,
    width: 720,
    height: 405,
    fallbackLayers: [],
    elements: [{
      kind: 'text',
      paintOrder: 0,
      x: 719.995,
      y: 10,
      width: 0.01,
      height: 10,
      text: 'x',
      fontFamily: 'Arial',
      fontSize: 10,
      baseline: 18,
      color: '#000000',
      bold: false,
      italic: false,
      rtl: false,
      textBox: null
    }],
    fallbackTextCount: 0,
    fallbackShapeCount: 0
  }
  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [page],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).not.toThrow()

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [{ ...page, background: { kind: 'solid', color: 'white' } }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('invalid presentation export model')

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: Array.from({ length: 1_001 }, (_, pageIndex) => ({
        ...page,
        pageIndex,
        elements: []
      })),
      fonts: [],
      editableTextCount: 0,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('page budget')

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [{
        ...page,
        elements: [{
          kind: 'slideLink', x: 10, y: 10, width: 20, height: 20, pageIndex: 1
        }]
      }],
      fonts: [],
      editableTextCount: 0,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('invalid presentation element bounds or links')

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [{
        ...page,
        vectorGroups: [{
          id: 'formula-1', kind: 'math', x: 700, y: 10, width: 40, height: 20
        }]
      }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('invalid presentation vector groups')

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [{
        ...page,
        fallbackLayers: [{
          kind: 'fallback', paintOrder: 0,
          svg: '<svg xmlns="http://www.w3.org/2000/svg"/>'
        }]
      }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('inconsistent presentation paint order')

  const sharedTextBox = {
    id: 'paragraph-a-line-0', paragraphId: 'paragraph-a', lineIndex: 0,
    x: 10, width: 300, alignment: 'left', reflow: false
  }
  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [{
        ...page,
        fallbackLayers: [{
          kind: 'fallback', paintOrder: 1,
          svg: '<svg xmlns="http://www.w3.org/2000/svg"/>'
        }],
        elements: [{
          ...page.elements[0], x: 10, width: 20, paintOrder: 0, baseline: 18,
          textBox: sharedTextBox
        }, {
          ...page.elements[0], x: 70, width: 20, paintOrder: 2, baseline: 18,
          textBox: sharedTextBox
        }]
      }],
      fonts: ['Arial'],
      editableTextCount: 2,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('non-contiguous presentation text boxes')

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [{
        ...page,
        elements: [{
          ...page.elements[0], x: 10, width: 20, paintOrder: 0,
          baseline: undefined, textBox: sharedTextBox
        }]
      }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('invalid presentation export model')

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [{
        ...page,
        elements: [{
          ...page.elements[0], x: 400, width: 20, paintOrder: 0, baseline: 18,
          textBox: sharedTextBox
        }]
      }],
      fonts: ['Arial'],
      editableTextCount: 1,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('non-contiguous presentation text boxes')

  expect(() => expectPresentationExportModel({
    presentationExportModel: {
      pages: [page],
      fonts: ['Arial'],
      editableTextCount: 2,
      editableShapeCount: 0,
      fallbackTextCount: 0,
      fallbackShapeCount: 0,
      warnings: []
    }
  })).toThrow('inconsistent presentation export counts')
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
