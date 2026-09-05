import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  lspPositionToSourceOffset,
  mergeSidebarSourceItems,
  normalizeDocumentLabels,
  normalizeDocumentOutline,
  normalizeDocumentSymbols,
  normalizeWorkspaceLabels,
  normalizeWorkspaceSymbols
} from '../../../../../packages/editor/src/workspace/sidebar-tools-model'
import { createSourceEditorDocument } from '../../../../../packages/editor/src/source-editor/model'

describe('workspace sidebar tools model', () => {
  test('keeps only Tinymist heading namespaces in the outline hierarchy', () => {
    const items = normalizeDocumentOutline([{
      name: 'Chapter',
      kind: 3,
      range: { start: { line: 0, character: 0 }, end: { line: 2, character: 0 } },
      selectionRange: { start: { line: 0, character: 2 }, end: { line: 0, character: 9 } },
      children: [{
        name: 'kbd',
        kind: 13,
        range: { start: { line: 1, character: 0 }, end: { line: 1, character: 10 } },
        selectionRange: { start: { line: 1, character: 5 }, end: { line: 1, character: 8 } }
      }, {
        name: 'Section',
        kind: 3,
        range: { start: { line: 2, character: 0 }, end: { line: 3, character: 0 } },
        selectionRange: { start: { line: 2, character: 3 }, end: { line: 2, character: 10 } }
      }]
    }], '/doc/main.typ')

    expect(items.map((item) => item.name)).toEqual(['Chapter'])
    expect(items[0].children.map((item) => item.name)).toEqual(['Section'])
  })

  test('separates let symbols from headings and labels using Tinymist LSP kinds', () => {
    const workspace = createWorkspaceState({
      rootPath: '/doc',
      mainFilePath: '/doc/main.typ',
      files: { '/doc/main.typ': '#let kbd = 1\n= Title <fig-one>\n' }
    })
    const uri = createSourceEditorDocument({ workspace, filePath: workspace.mainFilePath }).uri
    const location = {
      uri,
      range: { start: { line: 0, character: 5 }, end: { line: 0, character: 8 } }
    }
    const response = [
      { name: 'Title', kind: 3, location },
      { name: 'kbd', kind: 13, location },
      { name: 'helper', kind: 12, location },
      { name: 'fig-one', kind: 14, location }
    ]

    expect(normalizeWorkspaceSymbols(response, workspace).map((item) => item.name)).toEqual([
      'kbd',
      'helper'
    ])
    expect(normalizeWorkspaceLabels([response[3]], workspace).map((item) => item.name)).toEqual([
      'fig-one'
    ])
  })

  test('uses current document symbols for unsaved let definitions and labels', () => {
    const response = [{
      name: 'kbd',
      kind: 13,
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 12 } },
      selectionRange: { start: { line: 0, character: 5 }, end: { line: 0, character: 8 } }
    }, {
      name: 'fig-one',
      kind: 14,
      range: { start: { line: 1, character: 0 }, end: { line: 1, character: 22 } },
      selectionRange: { start: { line: 1, character: 12 }, end: { line: 1, character: 21 } }
    }]

    const [symbol] = normalizeDocumentSymbols(response, '/doc/main.typ')
    const [label] = normalizeDocumentLabels(response, '/doc/main.typ')

    expect(symbol.name).toBe('kbd')
    expect(symbol.range).toEqual(response[0].range)
    expect(symbol.selectionRange).toEqual(response[0].selectionRange)
    expect(label.name).toBe('fig-one')
    expect(label.range).toEqual(response[1].range)
    expect(label.selectionRange).toEqual(response[1].selectionRange)
  })

  test('prefers a complete document definition over the workspace name location', () => {
    const documentItem = normalizeDocumentSymbols([{
      name: 'x',
      kind: 13,
      range: { start: { line: 8, character: 0 }, end: { line: 8, character: 10 } },
      selectionRange: { start: { line: 8, character: 5 }, end: { line: 8, character: 6 } }
    }], '/doc/main.typ')[0]
    const workspace = createWorkspaceState({
      rootPath: '/doc',
      mainFilePath: '/doc/main.typ',
      files: { '/doc/main.typ': '= Tylina\n\n\n\n\n\n\n\n#let x = 3\n' }
    })
    const workspaceItem = normalizeWorkspaceSymbols([{
      name: 'x',
      kind: 13,
      location: {
        uri: createSourceEditorDocument({ workspace, filePath: '/doc/main.typ' }).uri,
        range: { start: { line: 8, character: 5 }, end: { line: 8, character: 6 } }
      }
    }], workspace)[0]

    expect(mergeSidebarSourceItems([documentItem], [workspaceItem])).toEqual([
      documentItem
    ])
  })

  test('groups duplicate Tinymist label locations into a collapsible label node', () => {
    const workspace = createWorkspaceState({
      rootPath: '/doc',
      mainFilePath: '/doc/main.typ',
      files: {
        '/doc/main.typ': '#figure([]) <fig-one>\n',
        '/doc/appendix.typ': '#figure([]) <fig-one>\n'
      }
    })
    const response = Object.keys(workspace.files).map((filePath) => ({
      name: 'fig-one',
      kind: 14,
      location: {
        uri: createSourceEditorDocument({ workspace, filePath }).uri,
        range: { start: { line: 0, character: 12 }, end: { line: 0, character: 21 } }
      }
    }))

    const [group] = normalizeWorkspaceLabels(response, workspace)

    expect(group.kind).toBe('label-group')
    expect(group.name).toBe('fig-one')
    expect(group.children.map((item) => item.name)).toEqual(['main.typ:1', 'appendix.typ:1'])
  })

  test('uses Windows basenames for grouped label locations', () => {
    const rootPath = 'C:\\Users\\Orange X\\文档'
    const mainFilePath = `${rootPath}\\main.typ`
    const appendixFilePath = `${rootPath}\\章节\\appendix.typ`
    const workspace = createWorkspaceState({
      rootPath,
      mainFilePath,
      files: {
        [mainFilePath]: '#figure([]) <fig-one>\n',
        [appendixFilePath]: '#figure([]) <fig-one>\n'
      }
    })
    const response = [mainFilePath, appendixFilePath].map((filePath) => ({
      name: 'fig-one',
      kind: 14,
      location: {
        uri: createSourceEditorDocument({ workspace, filePath }).uri,
        range: { start: { line: 0, character: 12 }, end: { line: 0, character: 21 } }
      }
    }))

    const [group] = normalizeWorkspaceLabels(response, workspace)

    expect(group.children.map((item) => item.name)).toEqual(['main.typ:1', 'appendix.typ:1'])
  })

  test('converts LSP UTF-16 positions into source offsets', () => {
    expect(lspPositionToSourceOffset('中文\ntest', { line: 1, character: 2 })).toBe(5)
  })
})
