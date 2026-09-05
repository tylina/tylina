// @vitest-environment happy-dom

import type {
  DocumentNode,
  SourceRange
} from '@tylina/document-intelligence'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test } from 'vitest'

import {
  createInitialEditorState
} from '../../../../../packages/editor/src/editor/state'
import {
  useWorkspaceAgentSemanticNodeContext
} from '../../../../../packages/editor/src/workspace-agent/use-semantic-node-context'

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

describe('workspace Agent selected semantic node', () => {
  test('stays provider-backed only while the exact node selection is current', () => {
    const state = createInitialEditorState('= Heading')
    const filePath = state.workspace.mainFilePath
    const node = createNode(filePath, state.workspace.sourceRevision)
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const render = (selectedSourceRange: SourceRange | null) => (
      <Harness
        workspace={state.workspace}
        selectedSourceRange={selectedSourceRange}
        node={node}
      />
    )

    act(() => root?.render(render(node.range)))
    act(() => container.querySelector('button')?.click())
    expect(container.querySelector('output')?.textContent)
      .toContain('"kind":"semantic-node"')
    expect(container.querySelector('output')?.textContent)
      .toContain('"nodeKind":"heading"')

    const otherRange = {
      ...node.range,
      start: { ...node.range.start, offset: 2 },
      end: { ...node.range.end, offset: 4 }
    }
    act(() => root?.render(render(otherRange)))
    expect(container.querySelector('output')?.textContent).toBe('')
    act(() => root?.render(render(node.range)))
    expect(container.querySelector('output')?.textContent).toBe('')

    act(() => container.querySelector('button')?.click())
    expect(container.querySelector('output')?.textContent)
      .toContain('"kind":"semantic-node"')
  })
})

function Harness({
  workspace,
  selectedSourceRange,
  node
}: {
  workspace: ReturnType<typeof createInitialEditorState>['workspace']
  selectedSourceRange: SourceRange | null
  node: DocumentNode
}) {
  const semanticNode = useWorkspaceAgentSemanticNodeContext({
    workspace,
    selectedSourceRange
  })
  return (
    <>
      <button type="button" onClick={() => semanticNode.selectNode(node)}>
        Select node
      </button>
      <output>
        {semanticNode.context
          ? JSON.stringify(semanticNode.context.attachment)
          : ''}
      </output>
    </>
  )
}

function createNode(
  filePath: string,
  sourceRevision: number
): DocumentNode {
  return {
    id: 'root.0',
    sourceRevision,
    moveScope: 'root',
    kind: 'heading',
    preview: 'Heading',
    range: {
      filePath,
      start: {
        path: filePath,
        line: 0,
        column: 0,
        offset: 0
      },
      end: {
        path: filePath,
        line: 0,
        column: 9,
        offset: 9
      }
    },
    movable: true,
    duplicable: true,
    insertableBelow: true,
    children: []
  }
}
