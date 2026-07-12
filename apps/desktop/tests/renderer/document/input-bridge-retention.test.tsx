// @vitest-environment happy-dom

import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { PreviewPane } from '../../../src/renderer/src/document/preview-pane'
import type { EditorState } from '../../../src/renderer/src/editor/state'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let mountedRoot: Root | null = null
let mountedContainer: HTMLDivElement | null = null

afterEach(() => {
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
  test('keeps the input bridge mounted during pending document edits without reusing it after provider miss', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: true, preserveInputBridgePlacement: false }))
    })
    expect(container.querySelector('[data-testid="document-input-bridge"]')).not.toBeNull()

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: false, preserveInputBridgePlacement: true }))
    })
    expect(container.querySelector('[data-testid="document-input-bridge"]')).not.toBeNull()

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: false, preserveInputBridgePlacement: false }))
    })
    expect(container.querySelector('[data-testid="document-input-bridge"]')).toBeNull()
  })

  test('does not invent an input bridge when pending edit has no previous provider-backed caret', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: false, preserveInputBridgePlacement: true }))
    })

    expect(container.querySelector('[data-testid="document-input-bridge"]')).toBeNull()
  })

  test('shows every IME composition update synchronously without waiting for compilation', async () => {
    const { root, container } = mountPreviewPane()

    await act(async () => {
      root.render(createPreviewPane({ hasCaret: true, preserveInputBridgePlacement: false }))
    })
    const inputBridge = container.querySelector<HTMLTextAreaElement>(
      '[data-testid="document-input-bridge"]'
    )
    expect(inputBridge).not.toBeNull()

    await act(async () => {
      inputBridge?.dispatchEvent(
        createCompositionEvent('compositionstart', '')
      )
      inputBridge?.dispatchEvent(
        createCompositionEvent('compositionupdate', 'ce')
      )
    })

    expect(
      container.querySelector('[data-testid="document-composition-preedit"]')?.textContent
    ).toBe('ce')

    await act(async () => {
      inputBridge?.dispatchEvent(
        createCompositionEvent('compositionupdate', 'ces')
      )
    })
    expect(
      container.querySelector('[data-testid="document-composition-preedit"]')?.textContent
    ).toBe('ces')
  })
})

function createCompositionEvent(type: string, data: string): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, composed: true })
  Object.defineProperty(event, 'data', { value: data })
  return event
}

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
  preserveInputBridgePlacement
}: {
  hasCaret: boolean
  preserveInputBridgePlacement: boolean
}): ReactElement {
  const svgPages: EditorState['preview']['svgPages'] = [
    {
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" />'
    }
  ]
  const selectedRenderedPositions: EditorState['selectedRenderedPositions'] = hasCaret
    ? [{ pageIndex: 0, x: 24, y: 32, height: 14, kind: 'text' }]
    : []

  return (
    <PreviewPane
      lines={[]}
      svgPages={svgPages}
      documentWhitespaceHint={null}
      whitespaceHintDisplay={null}
      selectedRenderedPositions={selectedRenderedPositions}
      selectedRenderedSelectionBoxes={[]}
      sourceLensDraft={null}
      preserveInputBridgePlacement={preserveInputBridgePlacement}
      canCommitSourceLensDraft={false}
      canOpenSourceLens={false}
      sourceLensLanguageContext={null}
      isSourceLensLanguageServiceDocumentSynced={false}
      sourceEditorLanguageServiceSession={null}
      sourceEditorDiagnosticMarkers={[]}
      previewKind="typst"
      compileStatus="success"
      compileError={null}
      onKeyDown={vi.fn()}
      onCopy={vi.fn()}
      onCut={vi.fn()}
      onPaste={vi.fn()}
      onCompositionStart={vi.fn()}
      onCompositionEnd={vi.fn()}
      onInput={vi.fn()}
      onActivateDocumentSurface={vi.fn()}
    />
  )
}
