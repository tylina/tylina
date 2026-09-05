// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { createInitialEditorState, createSourcePaneState } from '../../../../../packages/editor/src/editor/state'
import { WorkspaceSidebarTools } from '../../../../../packages/editor/src/workspace/sidebar-tools'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
  root = null
})

describe('workspace bibliography tool', () => {
  test('lists compiled entries, filters them, inserts citations, and copies keys', async () => {
    const state = createInitialEditorState('= Paper\n')
    const entries = [{
      key: 'knuth1984',
      title: 'Literate Programming',
      citationSource: '@knuth1984'
    }, {
      key: 'DBLP:books/lib/Knuth86a',
      title: 'The TeXbook',
      citationSource: '#cite(label("DBLP:books/lib/Knuth86a"))'
    }]
    const onInsertCitation = vi.fn(async () => undefined)
    const onCopy = vi.fn()
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)

    await act(async () => root?.render(
      <WorkspaceSidebarTools tooling={{
        session: null,
        workspace: state.workspace,
        document: createSourcePaneState(state).document,
        bibliographyApi: {
          bibliographyEntries: vi.fn(async () => entries)
        },
        documentNodesApi: undefined,
        bibliographyInsertionState: { stage: 'idle' },
        selectedDocumentSourceRange: null,
        onNavigate: vi.fn(),
        onInsertCitation,
        onCopy,
        onPreviewDocumentNode: vi.fn(),
        onPreviewDocumentNodeMove: vi.fn(async () => undefined),
        onCancelDocumentNodeMovePreview: vi.fn(),
        onMoveDocumentNode: vi.fn(async () => ({ status: 'noop' as const })),
        onChangeDocumentNodeHierarchy: vi.fn(async () => ({ status: 'noop' as const })),
        onDuplicateDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
        onInsertDocumentNodeBelow: vi.fn(async () => ({ status: 'noop' as const })),
        onOpenDocumentNodeLens: vi.fn(async () => ({ status: 'unavailable' as const }))
      }} />
    ))
    const dockButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.workspaceSidebarToolDock button')
    )
    expect(container.querySelector('.workspaceSidebarTools')?.getAttribute('data-active'))
      .toBe('false')
    await act(async () => {
      dockButtons.find((button) => button.textContent === 'Bib')?.click()
      await Promise.resolve()
    })

    expect(container.querySelector('.workspaceSidebarTools')?.getAttribute('data-active'))
      .toBe('true')
    expect(container.querySelector('.workspaceSidebarToolPanel')).toBeTruthy()
    expect(container.textContent).toContain('Literate Programming')
    expect(container.textContent).toContain('The TeXbook')

    const search = container.querySelector<HTMLInputElement>(
      '.workspaceSidebarBibliographySearch input'
    )!
    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set
      valueSetter?.call(search, 'dblp')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(container.textContent).not.toContain('Literate Programming')
    expect(container.textContent).toContain('The TeXbook')

    const row = container.querySelector('.workspaceSidebarBibliographyRow')!
    await act(async () => {
      row.querySelector<HTMLButtonElement>('.workspaceSidebarBibliographyEntry')?.click()
    })
    expect(onInsertCitation).toHaveBeenCalledWith(entries[1])

    act(() => {
      row.querySelector<HTMLButtonElement>('.workspaceSidebarBibliographyAction')?.click()
    })
    expect(onCopy).toHaveBeenCalledWith('DBLP:books/lib/Knuth86a')
  })
})
