// @vitest-environment happy-dom

import { act, type KeyboardEvent as ReactKeyboardEvent, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PreviewPane } from '../../../../../packages/editor/src/document/preview-pane'
import type { EditorState } from '../../../../../packages/editor/src/editor/state'
import type { SourceLensDraft } from '../../../../../packages/editor/src/source-lens/model'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let mountedRoot: Root | null = null
let mountedContainer: HTMLDivElement | null = null

afterEach(() => {
  vi.restoreAllMocks()
  if (!mountedRoot || !mountedContainer) {
    return
  }

  act(() => {
    mountedRoot?.unmount()
    mountedContainer?.remove()
    mountedRoot = null
    mountedContainer = null
  })
})

describe('Document input bridge retention', () => {
  test('does not capture composition events owned by a nested source surface', async () => {
    const { root, container } = mountPreviewPane()
    const onCompositionStart = vi.fn(), onCompositionEnd = vi.fn()
    await act(async () => {
      root.render(createPreviewPane({ hasCaret: true, preserveInputBridgePlacement: false,
        onCompositionStart, onCompositionEnd }))
    })
    const editorInput = document.createElement('textarea')
    container.querySelector('[data-testid="document-preview"]')!.append(editorInput)
    await act(async () => {
      editorInput.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      editorInput.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '测试' }))
    })
    expect(onCompositionStart).not.toHaveBeenCalled()
    expect(onCompositionEnd).not.toHaveBeenCalled()
    const bridge = container.querySelector('[data-testid="document-input-bridge"]')!
    await act(async () => {
      bridge.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      bridge.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '测试' }))
    })
    expect(onCompositionStart).toHaveBeenCalledOnce()
    expect(onCompositionEnd).toHaveBeenCalledOnce()
  })

  test('reveals rendered Source feedback even while Document input is inactive', async () => {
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
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        preserveInputBridgePlacement: false,
        enableInputBridge: false,
        renderedFeedbackScrollAlignment: 'center'
      }))
    })

    expect(container.querySelector('[data-testid="document-input-bridge"]')).toBeNull()
    expect(scrollTo).toHaveBeenCalledWith({
      left: 0,
      top: 357,
      behavior: 'auto'
    })
  })

  test('keeps native input mounted but clears retained geometry after a provider miss', async () => {
    const { root, container } = mountPreviewPane()
    const onKeyDown = vi.fn<(event: ReactKeyboardEvent<HTMLElement>) => void>()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        preserveInputBridgePlacement: false,
        onKeyDown
      }))
    })
    const inputBridge = container.querySelector('[data-testid="document-input-bridge"]')
    expect(inputBridge).not.toBeNull()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        preserveInputBridgePlacement: true,
        onKeyDown
      }))
    })
    expect(container.querySelector('[data-testid="document-input-bridge"]')).toBe(inputBridge)

    await act(async () => {
      inputBridge?.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', bubbles: true }))
    })
    expect(onKeyDown).toHaveBeenCalledTimes(1)

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        preserveInputBridgePlacement: false,
        onKeyDown
      }))
    })
    expect(container.querySelector('[data-testid="document-input-bridge"]')).toBe(inputBridge)
    expect((inputBridge as HTMLElement).style.left).toBe('0px')
    expect((inputBridge as HTMLElement).style.top).toBe('0px')
  })

  test('keeps native input available without inventing provider-backed caret geometry', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: false, preserveInputBridgePlacement: true }))
    })

    expect(container.querySelector('[data-testid="document-input-bridge"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="source-caret"]')).toBeNull()
  })

  test('leaves composition immediately when Chromium emits the non-composing commit input', async () => {
    vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 1)
    vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation(() => undefined)
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        preserveInputBridgePlacement: false
      }))
    })
    const inputBridge = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="document-input-bridge"]'
    )

    await act(async () => {
      inputBridge?.dispatchEvent(createCompositionEvent('compositionstart', ''))
    })
    expect(inputBridge?.dataset.composing).toBe('true')

    await act(async () => {
      inputBridge?.dispatchEvent(createCompositionEvent('compositionend', '中'))
      if (inputBridge) inputBridge.value = '中'
      inputBridge?.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        data: '中',
        inputType: 'insertText',
        isComposing: false
      }))
    })

    expect(inputBridge?.dataset.composing).toBeUndefined()
  })

  test('moves one stable caret track and restarts its fade at the new position', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        caretX: 24,
        preserveInputBridgePlacement: false
      }))
    })
    const firstCaret = container.querySelector<HTMLElement>(
      '[data-testid="source-caret"]'
    )
    const firstPulse = firstCaret?.querySelector('.sourceCaretPulse')
    const firstContinuity = firstCaret?.querySelector('.sourceCaretContinuity')

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        caretX: 36,
        preserveInputBridgePlacement: false
      }))
    })
    const nextCaret = container.querySelector<HTMLElement>(
      '[data-testid="source-caret"]'
    )
    const nextPulse = nextCaret?.querySelector('.sourceCaretPulse')
    const nextContinuity = nextCaret?.querySelector('.sourceCaretContinuity')

    expect(nextCaret).toBe(firstCaret)
    expect(nextCaret?.style.left).toBe('36%')
    expect(firstPulse).not.toBeNull()
    expect(nextPulse).not.toBe(firstPulse)
    expect(firstContinuity).not.toBeNull()
    expect(nextContinuity).not.toBe(firstContinuity)
  })

  test('restarts the solid caret pulse as soon as a new mapping becomes pending', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        caretX: 24,
        caretPresentationKey: 'revision:1',
        preserveInputBridgePlacement: false
      }))
    })
    const firstCaret = container.querySelector<HTMLElement>(
      '[data-testid="source-caret"]'
    )
    const firstPulse = firstCaret?.querySelector('.sourceCaretPulse')
    const firstContinuity = firstCaret?.querySelector('.sourceCaretContinuity')

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        presentedCaretX: 24,
        caretMappingPending: true,
        caretPresentationKey: 'revision:2',
        preserveInputBridgePlacement: true
      }))
    })
    const pendingCaret = container.querySelector<HTMLElement>(
      '[data-testid="source-caret"]'
    )
    const pendingPulse = pendingCaret?.querySelector('.sourceCaretPulse')
    const pendingContinuity = pendingCaret?.querySelector(
      '.sourceCaretContinuity'
    )

    expect(pendingCaret).toBe(firstCaret)
    expect(pendingCaret?.dataset.mappingPending).toBe('true')
    expect(firstPulse).not.toBeNull()
    expect(pendingPulse).not.toBe(firstPulse)
    expect(firstContinuity).not.toBeNull()
    expect(pendingContinuity).not.toBe(firstContinuity)
  })

  test('consumes each explicit document focus request only once', async () => {
    const { root, container } = mountPreviewPane()
    const externalInput = document.createElement('textarea')
    document.body.append(externalInput)

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        caretX: 24,
        preserveInputBridgePlacement: false,
        documentFocusRequest: 1
      }))
    })
    const inputBridge = container.querySelector('[data-testid="document-input-bridge"]')
    expect(document.activeElement).toBe(inputBridge)

    externalInput.focus()
    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        caretX: 36,
        preserveInputBridgePlacement: false,
        documentFocusRequest: 1
      }))
    })

    expect(document.activeElement).toBe(externalInput)
    externalInput.remove()
  })

  test('refocuses the input bridge after Slides follows the caret onto a new page', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createSlidesPreviewPane(0))
    })
    const firstInputBridge = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="document-input-bridge"]'
    )
    firstInputBridge?.focus()
    expect(document.activeElement).toBe(firstInputBridge)

    await act(async () => {
      root.render(createSlidesPreviewPane(1))
    })

    const nextInputBridge = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="document-input-bridge"]'
    )
    expect(container.querySelector('[data-testid="document-preview"]')?.getAttribute(
      'data-slides-page-index'
    )).toBe('1')
    expect(nextInputBridge).toBe(firstInputBridge)
    expect(document.activeElement).toBe(nextInputBridge)
  })

  test('keeps Document focused while a Prefix boundary waits for target mapping', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: false,
        preserveInputBridgePlacement: false,
        documentFocusRequest: 1
      }))
    })

    expect(document.activeElement).toBe(
      container.querySelector('[data-testid="document-input-bridge"]')
    )
  })

  test('does not let a document focus request steal focus while a source lens is active', async () => {
    const { root } = mountPreviewPane()
    const externalInput = document.createElement('textarea')
    document.body.append(externalInput)
    externalInput.focus()

    await act(async () => {
      root.render(createPreviewPane({
        hasCaret: true,
        preserveInputBridgePlacement: false,
        documentFocusRequest: 1,
        sourceLensDraft: createTestSourceLensDraft()
      }))
    })

    expect(document.activeElement).toBe(externalInput)
    externalInput.remove()
  })
})

function mountPreviewPane(): { root: Root; container: HTMLDivElement } {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  mountedRoot = root
  mountedContainer = container
  return { root, container }
}

function createPreviewPane({
  hasCaret,
  caretX = 24,
  presentedCaretX,
  caretMappingPending = false,
  caretPresentationKey = null,
  preserveInputBridgePlacement,
  enableInputBridge = true,
  renderedFeedbackScrollAlignment = 'nearest',
  documentFocusRequest = 0,
  sourceLensDraft = null,
  onKeyDown = () => undefined,
  onCompositionStart = vi.fn(),
  onCompositionEnd = vi.fn()
}: {
  hasCaret: boolean
  caretX?: number
  presentedCaretX?: number
  caretMappingPending?: boolean
  caretPresentationKey?: string | null
  preserveInputBridgePlacement: boolean
  enableInputBridge?: boolean
  renderedFeedbackScrollAlignment?: 'nearest' | 'center'
  documentFocusRequest?: number
  sourceLensDraft?: SourceLensDraft | null
  onKeyDown?: (event: ReactKeyboardEvent<HTMLElement>) => void
  onCompositionStart?: () => void
  onCompositionEnd?: () => void
}): ReactElement {
  const svgPages: EditorState['preview']['svgPages'] = [
    {
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }
  ]
  const selectedRenderedPositions: EditorState['selectedRenderedPositions'] = hasCaret
    ? [{ pageIndex: 0, x: caretX, y: 32, height: 14, kind: 'text' }]
    : []
  const presentedRenderedPositions: EditorState['selectedRenderedPositions'] =
    presentedCaretX === undefined
      ? selectedRenderedPositions
      : [{ pageIndex: 0, x: presentedCaretX, y: 32, height: 14, kind: 'text' }]

  return (
    <PreviewPane
      svgPages={svgPages}
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={selectedRenderedPositions}
      presentedRenderedPositions={presentedRenderedPositions}
      selectedRenderedSelectionBoxes={[]}
      caretMappingPending={caretMappingPending}
      caretPresentationKey={caretPresentationKey}
      renderedFeedbackScrollAlignment={renderedFeedbackScrollAlignment}
      sourceLensDraft={sourceLensDraft}
      preserveInputBridgePlacement={preserveInputBridgePlacement}
      documentFocusRequest={documentFocusRequest}
      canCommitSourceLensDraft={false}
      canOpenSourceLens={false}
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      previewKind="typst"
      compileStatus="success"
      compileError={null}
      onKeyDown={enableInputBridge ? onKeyDown : undefined}
      onCopy={enableInputBridge ? vi.fn() : undefined}
      onCut={enableInputBridge ? vi.fn() : undefined}
      onPaste={enableInputBridge ? vi.fn() : undefined}
      onCompositionStart={enableInputBridge ? onCompositionStart : undefined}
      onCompositionEnd={enableInputBridge ? onCompositionEnd : undefined}
      onInput={enableInputBridge ? vi.fn() : undefined}
      onActivateDocumentSurface={vi.fn()}
    />
  )
}

function createSlidesPreviewPane(pageIndex: number): ReactElement {
  const svgPages: EditorState['preview']['svgPages'] = [0, 1].map((index) => ({
    pageIndex: index,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: index * 95 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90" />'
  }))

  return (
    <PreviewPane
      svgPages={svgPages}
      slidesModeEnabled
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={[
        { pageIndex, x: 24, y: 32, height: 14, kind: 'text' }
      ]}
      selectedRenderedSelectionBoxes={[]}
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
      onKeyDown={() => undefined}
    />
  )
}

function createTestSourceLensDraft(): SourceLensDraft {
  return {
    sessionId: 1,
    range: {
      filePath: '/main.typ',
      start: { path: '/main.typ', offset: 0, line: 0, column: 0 },
      end: { path: '/main.typ', offset: 4, line: 0, column: 4 }
    },
    value: '#set',
    originalValue: '#set',
    anchorBoxes: [{ pageIndex: 0, x: 24, y: 32, width: 32, height: 14 }],
    sourceRevision: 0,
    triggerKind: 'provider-coarse'
  }
}

function createCompositionEvent(type: string, data: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
  Object.defineProperty(event, 'data', { value: data })
  return event
}
