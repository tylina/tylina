// @vitest-environment happy-dom

import { act, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { DocumentNode, SourceRange } from '@tylina/document-intelligence'

import { createInitialEditorState, createSourcePaneState } from '../../../../../packages/editor/src/editor/state'
import { DocumentNodesTree } from '../../../../../packages/editor/src/workspace/document-nodes'
import { WorkspaceSidebar } from '../../../../../packages/editor/src/workspace/sidebar-ui'
import { WorkspaceSidebarTools } from '../../../../../packages/editor/src/workspace/sidebar-tools'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

describe('workspace document nodes tool', () => {
  test('uses provider capabilities instead of treating every node action as movement', async () => {
    const source = '#cols[only]'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const argument = createNode({
      id: 'root.0.arg0',
      kind: 'content',
      preview: '[only]',
      range: createRange(filePath, 5, source.length, 0),
      movable: false,
      duplicable: true,
      insertableBelow: false
    })
    const onDuplicateBelow = vi.fn(async () => ({ status: 'applied' as const }))
    const onInsertBelow = vi.fn(async () => ({ status: 'applied' as const }))
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <DocumentNodesTree
        nodes={[argument]}
        filePath={filePath}
        source={source}
        sourceRevision={state.workspace.sourceRevision}
        selectedSourceRange={null}
        onNavigate={vi.fn()}
        onPreview={vi.fn()}
        onCopy={vi.fn()}
        onOpenInLens={vi.fn(async () => ({ status: 'unavailable' as const }))}
        onPreviewMove={vi.fn(async () => undefined)}
        onCancelMovePreview={vi.fn()}
        onMove={vi.fn(async () => ({ status: 'noop' as const }))}
        onChangeHierarchy={vi.fn(async () => ({ status: 'noop' as const }))}
        onDuplicateBelow={onDuplicateBelow}
        onInsertBelow={onInsertBelow}
      />
    ))

    act(() => container.querySelector<HTMLElement>('[data-document-node-id]')
      ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
    const duplicate = container.querySelector<HTMLButtonElement>(
      '[data-node-action="duplicate-below"]'
    )!
    const insert = container.querySelector<HTMLButtonElement>(
      '[data-node-action="insert-below"]'
    )!
    expect(duplicate.disabled).toBe(false)
    expect(insert.disabled).toBe(true)
    expect(container.querySelector('.documentNodeGrip')?.getAttribute('draggable')).toBe('false')

    await act(async () => {
      duplicate.click()
      await Promise.resolve()
    })
    expect(onDuplicateBelow).toHaveBeenCalledOnce()
    expect(onInsertBelow).not.toHaveBeenCalled()
  })

  test('dismisses the node action toast instead of leaving it in the sidebar', async () => {
    vi.useFakeTimers()
    try {
      const source = '= Heading'
      const state = createInitialEditorState(source)
      const filePath = state.workspace.mainFilePath
      const heading = createNode({
        id: 'root.0',
        kind: 'heading',
        preview: 'Heading',
        range: createRange(filePath, 0, source.length, 0)
      })
      const container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)

      await act(async () => root?.render(
        <DocumentNodesTree
          nodes={[heading]}
          filePath={filePath}
          source={source}
          sourceRevision={state.workspace.sourceRevision}
          selectedSourceRange={null}
          onNavigate={vi.fn()}
          onPreview={vi.fn()}
          onCopy={vi.fn()}
          onOpenInLens={vi.fn(async () => ({ status: 'unavailable' as const }))}
          onPreviewMove={vi.fn(async () => undefined)}
          onCancelMovePreview={vi.fn()}
          onMove={vi.fn(async () => ({ status: 'noop' as const }))}
          onChangeHierarchy={vi.fn(async () => ({ status: 'noop' as const }))}
          onDuplicateBelow={vi.fn(async () => ({ status: 'noop' as const }))}
          onInsertBelow={vi.fn(async () => ({ status: 'noop' as const }))}
        />
      ))

      act(() => container.querySelector<HTMLElement>('[data-document-node-id]')
        ?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
      act(() => container.querySelector<HTMLButtonElement>(
        '[data-node-action="copy-source"]'
      )?.click())
      expect(container.textContent).toContain('Node source copied')

      act(() => vi.advanceTimersByTime(2200))
      expect(container.textContent).not.toContain('Node source copied')
    } finally {
      vi.useRealTimers()
    }
  })

  test('opens Nodes directly for an application-menu request', async () => {
    const source = '= Heading'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const documentNodes = vi.fn(async () => [createNode({
      id: 'root.0',
      kind: 'heading',
      preview: 'Heading',
      range: createRange(filePath, 0, source.length, 0)
    })])
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <WorkspaceSidebarTools
        nodesOpenRequestId={1}
        tooling={{
          session: null,
          workspace: state.workspace,
          document: createSourcePaneState(state).document,
          bibliographyApi: undefined,
          documentNodesApi: { documentNodes },
          bibliographyInsertionState: { stage: 'idle' },
          selectedDocumentSourceRange: null,
          onNavigate: vi.fn(),
          onInsertCitation: vi.fn(),
          onCopy: vi.fn(),
          onPreviewDocumentNode: vi.fn(),
          onPreviewDocumentNodeMove: vi.fn(async () => undefined),
          onCancelDocumentNodeMovePreview: vi.fn(),
          onMoveDocumentNode: vi.fn(async () => ({ status: 'noop' as const })),
          onChangeDocumentNodeHierarchy: vi.fn(async () => ({ status: 'noop' as const })),
          onDuplicateDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
          onInsertDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
          onOpenDocumentNodeLens: vi.fn(async () => ({ status: 'unavailable' as const }))
        }}
      />
    ))

    expect(documentNodes).toHaveBeenCalledOnce()
    expect(container.querySelector('.workspaceSidebarToolPanel')?.textContent).toContain('Nodes')
    expect(container.querySelector('.workspaceSidebarToolContent')?.getAttribute('data-tool'))
      .toBe('nodes')
    expect(container.textContent).toContain('Heading')
  })

  test('keeps the application-menu Nodes request through Strict Mode rendering', async () => {
    const state = createInitialEditorState('= Heading')
    const documentNodes = vi.fn(async () => [])
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <StrictMode>
        <WorkspaceSidebar
          model={{ isCollapsed: false, recentEntries: [], workspaces: [] }}
          nodesOpenRequestId={1}
          onRequestOpenItem={vi.fn()}
          onCreateDraft={vi.fn()}
          onOpenRecentEntry={vi.fn()}
          onDeleteRecentEntry={vi.fn()}
          onOpenSourceFile={vi.fn()}
          onSwitchMainFile={vi.fn()}
          tooling={{
            session: null,
            workspace: state.workspace,
            document: createSourcePaneState(state).document,
            bibliographyApi: undefined,
            documentNodesApi: { documentNodes },
            bibliographyInsertionState: { stage: 'idle' },
            selectedDocumentSourceRange: null,
            onNavigate: vi.fn(),
            onInsertCitation: vi.fn(),
            onCopy: vi.fn(),
            onPreviewDocumentNode: vi.fn(),
            onPreviewDocumentNodeMove: vi.fn(async () => undefined),
            onCancelDocumentNodeMovePreview: vi.fn(),
            onMoveDocumentNode: vi.fn(async () => ({ status: 'noop' as const })),
            onChangeDocumentNodeHierarchy: vi.fn(async () => ({ status: 'noop' as const })),
            onDuplicateDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
            onInsertDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
            onOpenDocumentNodeLens: vi.fn(async () => ({ status: 'unavailable' as const }))
          }}
        />
      </StrictMode>
    ))

    expect(documentNodes).toHaveBeenCalled()
    expect(container.querySelector('.workspaceSidebarToolContent')?.getAttribute('data-tool'))
      .toBe('nodes')
  })

  test('offers provider-backed list nesting from the menu and keyboard', async () => {
    const source = '- Parent\n- Child\n  - Nested'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const parent = createNode({
      id: 'root.0',
      kind: 'bulletItem',
      preview: '- Parent',
      range: createRange(filePath, 0, 8, 0)
    })
    const nested = createNode({
      id: 'root.1.body.0',
      kind: 'bulletItem',
      preview: '- Nested',
      moveScope: 'root.1.body',
      range: createRange(filePath, 17, source.length, 2)
    })
    const child = createNode({
      id: 'root.1',
      kind: 'bulletItem',
      preview: '- Child',
      range: createRange(filePath, 9, source.length, 1),
      children: [nested]
    })
    const onChangeHierarchy = vi.fn(async () => ({ status: 'applied' as const }))
    const onNavigate = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <DocumentNodesTree
        nodes={[parent, child]}
        filePath={filePath}
        source={source}
        sourceRevision={state.workspace.sourceRevision}
        selectedSourceRange={null}
        onNavigate={onNavigate}
        onPreview={vi.fn()}
        onCopy={vi.fn()}
        onOpenInLens={vi.fn(async () => ({ status: 'unavailable' as const }))}
        onPreviewMove={vi.fn(async () => undefined)}
        onCancelMovePreview={vi.fn()}
        onMove={vi.fn(async () => ({ status: 'noop' as const }))}
        onChangeHierarchy={onChangeHierarchy}
        onDuplicateBelow={vi.fn(async () => ({ status: 'noop' as const }))}
        onInsertBelow={vi.fn(async () => ({ status: 'noop' as const }))}
      />
    ))

    const childRow = container.querySelector<HTMLElement>(
      '[data-document-node-id="root.1"]'
    )!
    act(() => childRow.querySelector<HTMLButtonElement>('[data-node-menu]')?.click())
    const indent = container.querySelector<HTMLButtonElement>('[data-node-action="indent"]')!
    expect(indent.disabled).toBe(false)
    await act(async () => {
      indent.click()
      await Promise.resolve()
    })
    expect(onChangeHierarchy).toHaveBeenLastCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: child.range,
      nodeId: child.id,
      direction: 'indent'
    })

    const nestedRow = container.querySelector<HTMLElement>(
      '[data-document-node-id="root.1.body.0"]'
    )!
    await act(async () => {
      nestedRow.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        altKey: true,
        key: 'ArrowLeft'
      }))
      await Promise.resolve()
    })
    expect(onChangeHierarchy).toHaveBeenLastCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: nested.range,
      nodeId: nested.id,
      direction: 'outdent'
    })

    const parentSelect = container.querySelector<HTMLButtonElement>(
      '[data-document-node-id="root.0"] .documentNodeSelect'
    )!
    const childSelect = childRow.querySelector<HTMLButtonElement>('.documentNodeSelect')!
    const nestedSelect = nestedRow.querySelector<HTMLButtonElement>('.documentNodeSelect')!
    parentSelect.focus()
    act(() => parentSelect.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'ArrowDown'
    })))
    expect(document.activeElement).toBe(childSelect)
    act(() => childSelect.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'ArrowRight'
    })))
    expect(document.activeElement).toBe(nestedSelect)
    act(() => nestedSelect.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'ArrowLeft'
    })))
    expect(document.activeElement).toBe(childSelect)
    expect(onNavigate).not.toHaveBeenCalled()
    act(() => childSelect.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      key: 'ArrowLeft'
    })))
    expect(childRow.parentElement?.getAttribute('aria-expanded')).toBe('false')

    act(() => container.querySelector<HTMLElement>(
      '[data-document-node-id="root.0"]'
    )?.querySelector<HTMLButtonElement>('[data-node-menu]')?.click())
    expect(container.querySelector<HTMLButtonElement>('[data-node-action="indent"]')?.disabled)
      .toBe(true)
  })

  test('replaces Symbols, renders nested AST nodes, previews, selects, and moves siblings', async () => {
    const source = '= Heading\n\nParagraph\n\n#figure([Caption])'
    const state = createInitialEditorState(source)
    const filePath = state.workspace.mainFilePath
    const heading = createNode({
      id: 'root.0', kind: 'heading', preview: 'Heading',
      range: createRange(filePath, 0, 9, 0)
    })
    const paragraph = createNode({
      id: 'root.1', kind: 'paragraph', preview: 'Paragraph',
      range: createRange(filePath, 11, 20, 2)
    })
    const figure = createNode({
      id: 'root.2', kind: 'figure', preview: '#figure([Caption])',
      range: createRange(filePath, 22, source.length, 4),
      children: [createNode({
        id: 'root.2.content', kind: 'content', preview: '[Caption]', movable: false,
        duplicable: false, insertableBelow: false,
        moveScope: 'root.2', range: createRange(filePath, 30, source.length, 4),
        children: [createNode({
          id: 'root.2.caption', kind: 'paragraph', preview: 'Caption',
          moveScope: 'root.2.content', range: createRange(filePath, 31, 38, 4)
        })]
      })]
    })
    const nodes = [heading, paragraph, figure]
    const onNavigate = vi.fn()
    const onSelectDocumentNode = vi.fn()
    const onPreviewDocumentNode = vi.fn()
    const onCopy = vi.fn()
    const onMoveDocumentNode = vi.fn(async () => ({ status: 'applied' as const }))
    const onChangeDocumentNodeHierarchy = vi.fn(async () => ({ status: 'applied' as const }))
    const onDuplicateDocumentNodeBelow = vi.fn(async () => ({ status: 'applied' as const }))
    const onPreviewDocumentNodeMove = vi.fn(async () => undefined)
    const onCancelDocumentNodeMovePreview = vi.fn()
    const onInsertDocumentNodeBelow = vi.fn(async () => ({ status: 'applied' as const }))
    const onOpenDocumentNodeLens = vi.fn(async () => ({ status: 'opened' as const }))
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <WorkspaceSidebarTools tooling={{
        session: null,
        workspace: state.workspace,
        document: createSourcePaneState(state).document,
        bibliographyApi: undefined,
        documentNodesApi: { documentNodes: vi.fn(async () => nodes) },
        bibliographyInsertionState: { stage: 'idle' },
        selectedDocumentSourceRange: createRange(filePath, 33, 33, 4),
        onNavigate,
        onSelectDocumentNode,
        onInsertCitation: vi.fn(),
        onCopy,
        onPreviewDocumentNode,
        onPreviewDocumentNodeMove,
        onCancelDocumentNodeMovePreview,
        onMoveDocumentNode,
        onChangeDocumentNodeHierarchy,
        onDuplicateDocumentNodeBelow,
        onInsertDocumentNodeBelow,
        onOpenDocumentNodeLens
      }} />
    ))

    const dockButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.workspaceSidebarToolDock button')
    )
    expect(dockButtons.map((button) => button.textContent)).toEqual([
      'Outline', 'Labels', 'Bib', 'Nodes'
    ])
    expect(container.textContent).not.toContain('Symbols')

    await act(async () => {
      dockButtons.at(-1)?.click()
      await Promise.resolve()
    })

    expect(container.textContent).toContain('Heading')
    expect(container.textContent).toContain('#figure([Caption])')
    expect(container.textContent).toContain('Line 1')
    expect(container.querySelectorAll('[data-document-node-id]').length).toBe(5)
    expect(
      container.querySelector('[data-document-node-id="root.2.caption"]')
        ?.getAttribute('data-selected')
    ).toBe('true')
    expect(
      container.querySelector('[data-document-node-id="root.2"]')
        ?.getAttribute('data-selection-ancestor')
    ).toBe('true')
    expect(
      container.querySelector('[data-document-node-id="root.2.content"]')
        ?.getAttribute('data-selection-ancestor')
    ).toBe('true')
    expect(container.querySelectorAll('[data-node-layer]').length).toBe(3)
    expect(onPreviewDocumentNode).toHaveBeenCalledWith(
      figure.children[0].children[0].range
    )

    act(() => container.querySelector<HTMLButtonElement>(
      '[data-node-layer="root.2"]'
    )?.click())
    expect(onNavigate).toHaveBeenCalledWith(
      filePath,
      { start: figure.range.start.offset, end: figure.range.end.offset },
      { preserveExactSelection: true }
    )

    const captionRow = container.querySelector<HTMLElement>(
      '[data-document-node-id="root.2.caption"]'
    )!
    act(() => captionRow.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      altKey: true,
      key: 'ArrowLeft'
    })))
    expect(onNavigate).toHaveBeenCalledWith(
      filePath,
      {
        start: figure.children[0].range.start.offset,
        end: figure.children[0].range.end.offset
      },
      { preserveExactSelection: true }
    )

    const headingRow = container.querySelector<HTMLElement>('[data-document-node-id="root.0"]')!
    const paragraphRow = container.querySelector<HTMLElement>(
      '[data-document-node-id="root.1"]'
    )!
    onPreviewDocumentNode.mockClear()
    act(() => {
      headingRow.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      paragraphRow.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
    })
    expect(onPreviewDocumentNode).not.toHaveBeenCalled()
    await act(async () => new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined))))
    expect(onPreviewDocumentNode).toHaveBeenCalledOnce()
    expect(onPreviewDocumentNode).toHaveBeenLastCalledWith(paragraph.range)

    onPreviewDocumentNode.mockClear()
    act(() => {
      headingRow.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
      container.querySelector<HTMLElement>('.documentNodes')?.dispatchEvent(new MouseEvent(
        'mouseout',
        { bubbles: true, relatedTarget: document.body }
      ))
    })
    await act(async () => new Promise((resolve) => window.requestAnimationFrame(() => resolve(undefined))))
    expect(onPreviewDocumentNode).toHaveBeenCalledOnce()
    expect(onPreviewDocumentNode).toHaveBeenLastCalledWith(
      figure.children[0].children[0].range
    )

    act(() => headingRow.querySelector<HTMLButtonElement>('.documentNodeSelect')?.click())
    expect(onSelectDocumentNode).toHaveBeenLastCalledWith(heading)
    expect(onNavigate).toHaveBeenCalledWith(
      filePath,
      { start: 0, end: 9 },
      { preserveExactSelection: true }
    )

    act(() => headingRow.dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true,
      clientX: 32,
      clientY: 48
    })))
    expect(container.querySelector('[data-document-node-menu]')).toBeTruthy()
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-node-action="duplicate-below"]')?.click()
      await Promise.resolve()
    })
    expect(onDuplicateDocumentNodeBelow).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: heading.range,
      nodeId: heading.id
    })
    expect(container.textContent).toContain('Node duplicated below')

    act(() => headingRow.querySelector<HTMLButtonElement>('[data-node-menu]')?.click())
    act(() => container.querySelector<HTMLButtonElement>('[data-node-action="copy-source"]')?.click())
    expect(onCopy).toHaveBeenCalledWith('= Heading')
    expect(container.textContent).toContain('Node source copied')

    act(() => headingRow.querySelector<HTMLButtonElement>('[data-node-menu]')?.click())
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-node-action="open-lens"]')?.click()
      await Promise.resolve()
    })
    expect(onOpenDocumentNodeLens).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: heading.range
    })

    act(() => headingRow.querySelector<HTMLButtonElement>('[data-node-menu]')?.click())
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-node-action="insert-below"]')?.click()
      await Promise.resolve()
    })
    expect(onInsertDocumentNodeBelow).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: heading.range
    })

    onInsertDocumentNodeBelow.mockClear()
    await act(async () => {
      headingRow.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        altKey: true,
        key: 'Enter'
      }))
      await Promise.resolve()
    })
    expect(onInsertDocumentNodeBelow).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: heading.range
    })

    act(() => headingRow.querySelector<HTMLButtonElement>('[data-node-menu]')?.click())
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-node-action="move-down"]')?.click()
      await Promise.resolve()
    })
    expect(onMoveDocumentNode).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: heading.range,
      nodeId: 'root.0',
      targetId: 'root.1',
      position: 'after'
    })
    expect(headingRow.getAttribute('draggable')).toBeNull()
    expect(
      headingRow.querySelector<HTMLElement>('.documentNodeGrip')?.getAttribute('draggable')
    ).toBe('true')

    act(() => captionRow.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true,
      shiftKey: true,
      key: 'F10'
    })))
    expect(container.querySelector('[data-document-node-menu]')).toBeTruthy()
    act(() => container.querySelector<HTMLButtonElement>(
      '[data-node-action="select-parent"]'
    )?.click())
    expect(onNavigate).toHaveBeenCalledWith(
      filePath,
      {
        start: figure.children[0].range.start.offset,
        end: figure.children[0].range.end.offset
      },
      { preserveExactSelection: true }
    )

    act(() => headingRow.querySelector<HTMLButtonElement>('[data-node-menu]')?.click())
    expect(container.querySelector('[data-document-node-menu]')).toBeTruthy()
    act(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    expect(container.querySelector('[data-document-node-menu]')).toBeNull()

    const headingSelect = headingRow.querySelector<HTMLButtonElement>('.documentNodeSelect')!
    headingSelect.focus()
    await act(async () => {
      headingSelect.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        shiftKey: true,
        key: 'F10'
      }))
      await new Promise((resolve) => window.requestAnimationFrame(resolve))
    })
    expect(document.activeElement?.getAttribute('data-node-action')).toBe('duplicate-below')
    await act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', {
        bubbles: true,
        key: 'Escape'
      }))
      await new Promise((resolve) => window.requestAnimationFrame(resolve))
    })
    expect(container.querySelector('[data-document-node-menu]')).toBeNull()
    expect(document.activeElement).toBe(headingSelect)

    onMoveDocumentNode.mockClear()
    onPreviewDocumentNodeMove.mockClear()
    onCancelDocumentNodeMovePreview.mockClear()
    const dataTransfer = new DataTransfer()
    act(() => paragraphRow.querySelector('.documentNodeGrip')?.dispatchEvent(new DragEvent('dragstart', {
      bubbles: true,
      dataTransfer
    })))
    act(() => headingRow.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      clientY: -1,
      dataTransfer
    })))
    expect(onPreviewDocumentNodeMove).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: paragraph.range,
      nodeId: 'root.1',
      targetId: 'root.0',
      position: 'after'
    })
    act(() => headingRow.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      clientY: -1,
      dataTransfer
    })))
    expect(onPreviewDocumentNodeMove).toHaveBeenCalledOnce()
    await act(async () => {
      headingRow.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer }))
      await Promise.resolve()
    })
    expect(onMoveDocumentNode).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: paragraph.range,
      nodeId: 'root.1',
      targetId: 'root.0',
      position: 'after'
    })
    expect(onCancelDocumentNodeMovePreview).toHaveBeenCalledOnce()

    onMoveDocumentNode.mockClear()
    onPreviewDocumentNodeMove.mockClear()
    const contentRow = container.querySelector<HTMLElement>(
      '[data-document-node-id="root.2.content"]'
    )!
    const contentDataTransfer = new DataTransfer()
    act(() => paragraphRow.querySelector('.documentNodeGrip')?.dispatchEvent(new DragEvent(
      'dragstart',
      { bubbles: true, dataTransfer: contentDataTransfer }
    )))
    act(() => contentRow.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      dataTransfer: contentDataTransfer
    })))
    expect(contentRow.getAttribute('data-drop-inside')).toBe('true')
    expect(onPreviewDocumentNodeMove).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: paragraph.range,
      nodeId: paragraph.id,
      targetId: figure.children[0].id,
      position: 'inside'
    })
    act(() => captionRow.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      dataTransfer: contentDataTransfer
    })))
    expect(contentRow.getAttribute('data-drop-inside')).toBe('false')
    expect(onCancelDocumentNodeMovePreview).toHaveBeenCalled()
    act(() => contentRow.dispatchEvent(new DragEvent('dragover', {
      bubbles: true,
      dataTransfer: contentDataTransfer
    })))
    await act(async () => {
      contentRow.dispatchEvent(new DragEvent('drop', {
        bubbles: true,
        dataTransfer: contentDataTransfer
      }))
      await Promise.resolve()
    })
    expect(onMoveDocumentNode).toHaveBeenCalledWith({
      filePath,
      sourceRevision: state.workspace.sourceRevision,
      range: paragraph.range,
      nodeId: paragraph.id,
      targetId: figure.children[0].id,
      position: 'inside'
    })
  })
})

function createNode({
  id,
  kind,
  preview,
  range,
  children = [],
  movable = true,
  duplicable = true,
  insertableBelow = true,
  moveScope = 'root',
  sourceRevision = 0
}: {
  id: string
  kind: DocumentNode['kind']
  preview: string
  range: SourceRange
  children?: DocumentNode[]
  movable?: boolean
  duplicable?: boolean
  insertableBelow?: boolean
  moveScope?: string
  sourceRevision?: number
}): DocumentNode {
  return {
    id,
    sourceRevision,
    kind,
    preview,
    range,
    children,
    movable,
    duplicable,
    insertableBelow,
    moveScope
  }
}

function createRange(
  filePath: string,
  start: number,
  end: number,
  line: number
): SourceRange {
  return {
    filePath,
    start: { path: filePath, line, column: 0, offset: start },
    end: { path: filePath, line, column: end - start, offset: end }
  }
}
