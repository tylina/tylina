import { describe, expect, test } from 'vitest'

import {
  createWorkspaceAgentInsertionPointContext
} from '../../../../../packages/editor/src/workspace-agent/insertion-context'
import type {
  DocumentWhitespaceHintState
} from '../../../../../packages/editor/src/document/whitespace-hint'

describe('workspace Agent insertion point context', () => {
  test('captures the exact collapsed blank-line position with bounded source anchors', () => {
    const source = '= Earlier\n\n= Later\n'
    const offset = source.indexOf('\n\n') + 1

    expect(createWorkspaceAgentInsertionPointContext(
      stateAt(source, offset, '/workspace/chapters/main.typ')
    )).toEqual({
      kind: 'insertion-point',
      filePath: 'chapters/main.typ',
      line: 2,
      column: 1,
      sourceBefore: '= Earlier\n',
      sourceAfter: '\n= Later\n'
    })
  })

  test('accepts an empty document and rejects content, source focus, and selections', () => {
    expect(createWorkspaceAgentInsertionPointContext(
      stateAt('', 0, '/workspace/main.typ')
    )).toEqual({
      kind: 'insertion-point',
      filePath: 'main.typ',
      line: 1,
      column: 1,
      sourceBefore: '',
      sourceAfter: ''
    })

    expect(createWorkspaceAgentInsertionPointContext(
      stateAt('Content', 3, '/workspace/main.typ')
    )).toBeNull()

    expect(createWorkspaceAgentInsertionPointContext({
      ...stateAt('\n', 0, '/workspace/main.typ'),
      activeEditingSurface: 'source'
    })).toBeNull()

    const selected = stateAt('\n', 0, '/workspace/main.typ')
    expect(createWorkspaceAgentInsertionPointContext({
      ...selected,
      selectedSourceRange: {
        ...selected.selectedSourceRange!,
        end: {
          ...selected.selectedSourceRange!.end,
          offset: 1,
          column: 1
        }
      }
    })).toBeNull()

    expect(createWorkspaceAgentInsertionPointContext({
      ...stateAt('\n', 0, '/outside/main.typ'),
      workspace: {
        rootPath: '/workspace',
        mainFilePath: '/outside/main.typ',
        files: {
          '/outside/main.typ': { contents: '\n' }
        }
      }
    })).toBeNull()
  })

  test('bounds both source anchors around a large insertion target', () => {
    const before = 'a'.repeat(3000)
    const after = 'b'.repeat(3000)
    const source = `${before}\n\n${after}`
    const offset = before.length + 1
    const attachment = createWorkspaceAgentInsertionPointContext(
      stateAt(source, offset, '/workspace/main.typ')
    )

    expect(attachment?.sourceBefore).toHaveLength(2048)
    expect(attachment?.sourceAfter).toHaveLength(2048)
    expect(attachment?.sourceBefore.endsWith('\n')).toBe(true)
    expect(attachment?.sourceAfter.startsWith('\n')).toBe(true)
  })
})

function stateAt(
  source: string,
  offset: number,
  filePath: string
): DocumentWhitespaceHintState & { workspace: DocumentWhitespaceHintState['workspace'] & {
  rootPath: string
} } {
  const before = source.slice(0, offset)
  const lines = before.split('\n')
  const line = lines.length - 1
  const column = lines.at(-1)?.length ?? 0
  return {
    mode: 'document',
    activeEditingSurface: 'document',
    workspace: {
      rootPath: '/workspace',
      mainFilePath: filePath,
      files: {
        [filePath]: { contents: source }
      }
    },
    selectedSourceRange: {
      filePath,
      start: { path: filePath, offset, line, column },
      end: { path: filePath, offset, line, column }
    }
  }
}
