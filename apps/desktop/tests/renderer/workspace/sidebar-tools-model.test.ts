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
} from '../../../src/renderer/src/workspace/sidebar-tools-model'
import { createSourceEditorDocument } from '../../../src/renderer/src/source-editor/model'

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
      selectionRange: { start: { line: 0, character: 5 }, end: { line: 0, character: 8 } }
    }, {
      name: 'fig-one',
      kind: 14,
      selectionRange: { start: { line: 1, character: 12 }, end: { line: 1, character: 21 } }
    }]

    expect(normalizeDocumentSymbols(response, '/doc/main.typ').map((item) => item.name))
      .toEqual(['kbd'])
    expect(normalizeDocumentLabels(response, '/doc/main.typ').map((item) => item.name))
      .toEqual(['fig-one'])
    expect(mergeSidebarSourceItems(
      normalizeDocumentSymbols(response, '/doc/main.typ'),
      normalizeDocumentSymbols(response, '/doc/main.typ')
    )).toHaveLength(1)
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

  test('converts LSP UTF-16 positions into source offsets', () => {
    expect(lspPositionToSourceOffset('中文\ntest', { line: 1, character: 2 })).toBe(5)
  })
})
