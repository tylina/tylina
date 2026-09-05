import { describe, expect, test } from 'vitest'
import { createWorkspaceState } from '@tylina/document-intelligence'

import {
  createQuiverInsertionSource,
  createQuiverPlannedEdit,
  createQuiverPreviewWorkspace,
  isCurrentQuiverInsertionSession,
  normalizeQuiverBridgeMessage,
  type QuiverInsertionSession
} from '../../../../../packages/editor/src/quiver/model'

const filePath = '/workspace/main.typ'

describe('Quiver insertion model', () => {
  test('accepts only versioned bridge responses', () => {
    expect(normalizeQuiverBridgeMessage({
      type: 'tylina:quiver-ready',
      version: 1
    })).toEqual({ kind: 'ready' })
    expect(normalizeQuiverBridgeMessage({
      type: 'tylina:quiver-export-result',
      version: 1,
      requestId: 7,
      source: '#diagram({})',
      incompatibilities: ['shortened arrows', 'shortened arrows']
    })).toEqual({
      kind: 'export',
      result: {
        requestId: 7,
        source: '#diagram({})',
        incompatibilities: ['shortened arrows']
      }
    })
    expect(normalizeQuiverBridgeMessage({
      type: 'tylina:quiver-export-result',
      version: 2,
      requestId: 7,
      source: '#diagram({})',
      incompatibilities: []
    })).toBeNull()
    expect(normalizeQuiverBridgeMessage({
      type: 'tylina:quiver-export-result',
      version: 1,
      requestId: 7,
      source: '#diagram({})',
      incompatibilities: [42]
    })).toBeNull()
  })

  test('wraps Fletcher output in a self-contained local source scope', () => {
    const result = createQuiverInsertionSource(
      '#align(center, diagram({\n\tnode((0, 0), [$A$])\n}))'
    )

    expect(result).toContain(
      'import "@preview/fletcher:0.5.8" as fletcher: diagram, node, edge'
    )
    expect(result).toContain('#align(center, diagram({')
    expect(result.startsWith('#{')).toBe(true)
    expect(result.endsWith('}')).toBe(true)
    expect(result).not.toContain('tylina:')
  })

  test('uses one provider plan for both the preview workspace and final patch', () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath: filePath,
      files: { [filePath]: '中正文' }
    })
    const session: QuiverInsertionSession = {
      activeSurface: 'document',
      rootPath: workspace.rootPath,
      sourceRevision: workspace.sourceRevision,
      fileVersion: 1,
      expectedSource: '中正文',
      target: { filePath, startOffset: 1, endOffset: 1 }
    }
    const edit = createQuiverPlannedEdit({
      workspace,
      session,
      plan: {
        replacement: '#{ [diagram] }',
        blankPreviewSource: '#{ [blank diagram] }',
        replaceStartOffset: 0,
        replaceEndOffset: 1
      }
    })
    const preview = createQuiverPreviewWorkspace(workspace, edit)

    expect(edit).toEqual({
      filePath,
      startOffset: 0,
      endOffset: 1,
      replacement: '#{ [diagram] }',
      blankPreviewSource: '#{ [blank diagram] }',
      before: '中'
    })
    expect(preview.files[filePath]?.contents).toBe('#{ [diagram] }正文')
    expect(createQuiverPreviewWorkspace(workspace, edit, true).files[filePath]?.contents)
      .toBe('#{ [blank diagram] }')
    expect(preview.sourceRevision).toBe(workspace.sourceRevision + 1)
    expect(workspace.files[filePath]?.contents).toBe('中正文')
  })

  test('invalidates the captured insertion target after any source revision changes', () => {
    const session: QuiverInsertionSession = {
      activeSurface: 'source',
      rootPath: '/workspace',
      sourceRevision: 4,
      fileVersion: 7,
      expectedSource: 'source',
      target: { filePath, startOffset: 2, endOffset: 2 }
    }

    expect(isCurrentQuiverInsertionSession({
      session,
      rootPath: '/workspace',
      sourceRevision: 4,
      fileVersion: 7
    })).toBe(true)
    expect(isCurrentQuiverInsertionSession({
      session,
      rootPath: '/workspace',
      sourceRevision: 5,
      fileVersion: 8
    })).toBe(false)
  })
})
