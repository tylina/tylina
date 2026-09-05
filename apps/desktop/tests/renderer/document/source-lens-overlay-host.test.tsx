// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  findNearestPreviewPage,
  projectSourceLensBox,
  SourceLensOverlayHost
} from '../../../../../packages/editor/src/document/source-lens-overlay-host'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

vi.mock('../../../../../packages/editor/src/source-lens/ui', () => ({
  SourceLensEditor: ({ value }: { value: string }) => (
    <input data-testid="source-lens" defaultValue={value} />
  )
}))

const reactActEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT: boolean
}
reactActEnvironment.IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Source Lens overlay host', () => {
  test('keeps the same focused editor when the draft preview removes its anchor page', async () => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    const draft = createDraft()

    await act(async () => {
      root?.render(createHost(draft, [createPage(0), createPage(1)]))
    })
    const editor = container.querySelector<HTMLInputElement>('[data-testid="source-lens"]')!
    editor.focus()
    expect(document.activeElement).toBe(editor)
    expect(container.querySelector('.sourceLensPageHost')
      ?.getAttribute('data-source-lens-host-page')).toBe('1')

    await act(async () => {
      root?.render(createHost(draft, [createPage(0)]))
    })

    expect(container.querySelector('[data-testid="source-lens"]')).toBe(editor)
    expect(document.activeElement).toBe(editor)
    expect(container.querySelector('.sourceLensPageHost')
      ?.getAttribute('data-source-lens-retained-anchor')).toBe('true')
    expect(container.querySelector('.sourceLensPageHost')
      ?.getAttribute('data-source-lens-host-page')).toBe('0')
  })

  test('projects a retained anchor into a differently sized fallback page', () => {
    const sourcePage = createPage(3, 100, 200)
    const hostPage = createPage(2, 200, 100)

    expect(projectSourceLensBox({
      box: { pageIndex: 3, x: 90, y: 190, width: 20, height: 20 },
      sourcePage,
      hostPage
    })).toEqual({
      pageIndex: 2,
      x: 160,
      y: 90,
      width: 40,
      height: 10
    })
    expect(findNearestPreviewPage([createPage(0), createPage(4)], 3)?.pageIndex).toBe(4)
  })
})

function createHost(
  sourceLensDraft: SourceLensDraft,
  pages: ReturnType<typeof createPage>[]
) {
  return (
    <SourceLensOverlayHost
      sourceLensDraft={sourceLensDraft}
      sourceLensHistoryRequest={null}
      sourceLensPendingFinish={false}
      sourceLensOwnedToolActive={false}
      canCommitSourceLensDraft
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      pages={pages}
      documentSize={{ width: 100, height: 205 }}
      slidesPage={null}
      onChangeSourceLensDraft={() => undefined}
      onCommitSourceLens={() => undefined}
      onCancelSourceLens={() => undefined}
      onDismissSourceLens={() => undefined}
      onRequestSourceLensFinish={() => undefined}
    />
  )
}

function createDraft(): SourceLensDraft {
  const filePath = '/workspace/main.typ'
  return {
    sessionId: 1,
    range: {
      filePath,
      start: { path: filePath, offset: 10, line: 1, column: 0 },
      end: { path: filePath, offset: 22, line: 1, column: 12 }
    },
    value: '#pagebreak()',
    originalValue: '#pagebreak()',
    anchorBoxes: [{ pageIndex: 1, x: 24, y: 32, width: 40, height: 14 }],
    sourceRevision: 1,
    triggerKind: 'invisible-source'
  }
}

function createPage(
  pageIndex: number,
  width = 100,
  height = 100
) {
  return {
    pageIndex,
    pageSize: { width, height },
    pageOffset: { x: 0, y: pageIndex * (height + 5) },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }
}
