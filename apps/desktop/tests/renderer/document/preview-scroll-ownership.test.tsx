// @vitest-environment happy-dom

import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PreviewPane } from '../../../../../packages/editor/src/document/preview-pane'
import type { EditorState } from '../../../../../packages/editor/src/editor/state'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let mountedRoot: Root | null = null
let mountedContainer: HTMLDivElement | null = null

afterEach(() => {
  vi.restoreAllMocks()
  if (!mountedRoot || !mountedContainer) return

  act(() => {
    mountedRoot?.unmount()
    mountedContainer?.remove()
    mountedRoot = null
    mountedContainer = null
  })
})

describe('Document scroll reveal ownership', () => {
  test('does not reveal an unchanged caret again when rendered mapping arrives again', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('data-testid') === 'source-caret') {
        return DOMRect.fromRect({ x: 80, y: 450, width: 2, height: 14 })
      }
      return DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 200 })
    })
    const scrollTo = vi
      .spyOn(HTMLElement.prototype, 'scrollTo')
      .mockImplementation(() => undefined)
    const { root } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane())
    })
    expect(scrollTo).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.render(createPreviewPane())
    })

    expect(scrollTo).toHaveBeenCalledTimes(1)
  })

  test('keeps a manual scroll made while the same caret mapping is pending', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('data-testid') === 'source-caret') {
        return DOMRect.fromRect({ x: 80, y: 450, width: 2, height: 14 })
      }
      return DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 200 })
    })
    const scrollTo = vi
      .spyOn(HTMLElement.prototype, 'scrollTo')
      .mockImplementation(() => undefined)
    const { root } = mountPreviewPane()
    const revealKey = 'document:/workspace:/main.typ:12:12'

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: false, revealKey }))
    })
    const preview = mountedContainer?.querySelector(
      '[data-testid="document-preview"]'
    )
    preview?.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }))
    preview?.dispatchEvent(new Event('scroll'))

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: true, revealKey }))
    })

    expect(scrollTo).not.toHaveBeenCalled()
  })

  test('reveals pending feedback after a layout-generated scroll', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('data-testid') === 'source-selection-box') {
        return DOMRect.fromRect({ x: 80, y: 450, width: 80, height: 18 })
      }
      return DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 200 })
    })
    const scrollTo = vi
      .spyOn(HTMLElement.prototype, 'scrollTo')
      .mockImplementation(() => undefined)
    const { root } = mountPreviewPane()
    const revealKey = 'document:/workspace:/main.typ:12:18'

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        revealKey,
        selectionMappingPending: true
      }))
    })
    mountedContainer
      ?.querySelector('[data-testid="document-preview"]')
      ?.dispatchEvent(new Event('scroll'))

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        revealKey,
        presentedSelectionBoxes: [
          { pageIndex: 0, x: 24, y: 32, width: 20, height: 14 }
        ]
      }))
    })

    expect(scrollTo).toHaveBeenCalledOnce()
  })

  test('does not reveal retained selection geometry while the new mapping is pending', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('data-testid') === 'source-selection-box') {
        return DOMRect.fromRect({ x: 80, y: 450, width: 80, height: 18 })
      }
      return DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 200 })
    })
    const scrollTo = vi
      .spyOn(HTMLElement.prototype, 'scrollTo')
      .mockImplementation(() => undefined)
    const { root } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        revealKey: 'document:/workspace:/main.typ:12:18',
        selectionMappingPending: true,
        presentedSelectionBoxes: [
          { pageIndex: 0, x: 24, y: 32, width: 20, height: 14 }
        ]
      }))
    })

    expect(scrollTo).not.toHaveBeenCalled()
  })

  test('does not reveal a retained caret while its new mapping is pending', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      if (this.getAttribute('data-testid') === 'source-caret') {
        return DOMRect.fromRect({ x: 80, y: 450, width: 2, height: 14 })
      }
      return DOMRect.fromRect({ x: 0, y: 0, width: 320, height: 200 })
    })
    const scrollTo = vi
      .spyOn(HTMLElement.prototype, 'scrollTo')
      .mockImplementation(() => undefined)
    const { root } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        revealKey: 'document:/workspace:/main.typ:13:13',
        caretMappingPending: true,
        presentedCaretPositions: [
          { pageIndex: 0, x: 24, y: 32, height: 14, kind: 'text' }
        ]
      }))
    })

    expect(
      mountedContainer?.querySelector('[data-testid="source-caret"]')
    ).not.toBeNull()
    expect(scrollTo).not.toHaveBeenCalled()
  })
})

function mountPreviewPane(): { root: Root } {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  mountedRoot = root
  mountedContainer = container
  return { root }
}

function createPreviewPane({
  hasCaret = true,
  revealKey,
  caretMappingPending = false,
  presentedCaretPositions,
  selectionMappingPending = false,
  presentedSelectionBoxes = []
}: {
  hasCaret?: boolean
  revealKey?: string
  caretMappingPending?: boolean
  presentedCaretPositions?: EditorState['selectedRenderedPositions']
  selectionMappingPending?: boolean
  presentedSelectionBoxes?: EditorState['selectedRenderedSelectionBoxes']
} = {}): ReactElement {
  const svgPages: EditorState['preview']['svgPages'] = [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
  }]

  return (
    <PreviewPane
      svgPages={svgPages}
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={hasCaret
        ? [{ pageIndex: 0, x: 24, y: 32, height: 14, kind: 'text' }]
        : []}
      presentedRenderedPositions={presentedCaretPositions}
      selectedRenderedSelectionBoxes={[]}
      presentedRenderedSelectionBoxes={presentedSelectionBoxes}
      caretMappingPending={caretMappingPending}
      selectionMappingPending={selectionMappingPending}
      renderedFeedbackRevealKey={revealKey}
      sourceLensDraft={null}
      canCommitSourceLensDraft={false}
      canOpenSourceLens={false}
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      previewKind="typst"
      compileStatus="success"
      compileError={null}
      onActivateDocumentSurface={vi.fn()}
    />
  )
}
