// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test } from 'vitest'

import { DocumentChromeSurface } from '../../../../../packages/editor/src/app/chrome'
import { PreviewPane } from '../../../../../packages/editor/src/document/preview-pane'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Document preview zoom UI', () => {
  test('uses a pinch-style wheel event to zoom a document around its viewport', async () => {
    await renderPreview(false)
    const surface = previewSurface()
    const partialDeltas = [-7, -7, -5]
    for (const deltaY of partialDeltas) {
      const partial = wheel({ ctrlKey: true, deltaY })
      await act(async () => surface.dispatchEvent(partial))
      expect(partial.defaultPrevented).toBe(true)
      expect(surface.dataset.previewZoom).toBe('1')
    }
    const zoom = wheel({ ctrlKey: true, deltaY: -1 })
    expect([zoom.ctrlKey, zoom.metaKey, zoom.deltaY]).toEqual([true, false, -1])

    await act(async () => surface.dispatchEvent(zoom))

    expect(zoom.defaultPrevented).toBe(true)
    expect(surface.dataset.previewZoom).toBe('1.1')
    expect(container!.querySelector<HTMLElement>('.typstPreviewStack')?.style.width)
      .toBe('110%')
  })

  test('zooms instead of changing slides and exposes reset in the titlebar chrome', async () => {
    await renderPreview(true)
    const surface = previewSurface()
    const zoom = wheel({ metaKey: true, deltaY: -20 })
    expect([zoom.ctrlKey, zoom.metaKey, zoom.deltaY]).toEqual([false, true, -20])

    await act(async () => surface.dispatchEvent(zoom))

    expect(zoom.defaultPrevented).toBe(true)
    expect(surface.dataset.slidesPageIndex).toBe('0')
    expect(surface.dataset.previewZoom).toBe('1.1')
    const reset = container!.querySelector<HTMLButtonElement>(
      '[data-action="reset-preview-zoom"]'
    )
    expect(reset).not.toBeNull()
    expect(reset?.closest('.appTitlebar')).not.toBeNull()
    expect(reset?.closest('.slidesModeControls')).toBeNull()

    await act(async () => reset?.click())

    expect(surface.dataset.previewZoom).toBe('1')
    expect(container!.querySelector('[data-action="reset-preview-zoom"]')).toBeNull()
  })
})

async function renderPreview(slidesModeEnabled: boolean): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(
      <DocumentChromeSurface
        chromeEnabled
        editorMode="document"
        isWorkspaceHistoryAvailable
        isWorkspaceSidebarCollapsed={false}
        isSlidesModeEnabled={slidesModeEnabled}
        onShowWorkspaceHistory={() => undefined}
        onSwitchMode={() => undefined}
        onToggleSlidesMode={() => undefined}
        onToggleWorkspaceSidebar={() => undefined}
      >
        <PreviewPane
          svgPages={[
            {
              pageIndex: 0,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 0, y: 0 },
              svg: ''
            },
            {
              pageIndex: 1,
              pageSize: { width: 160, height: 90 },
              pageOffset: { x: 0, y: 95 },
              svg: ''
            }
          ]}
          slidesModeEnabled={slidesModeEnabled}
          documentWhitespaceHint={null}
          whitespaceHintDisplay={null}
          selectedRenderedPositions={[]}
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
        />
      </DocumentChromeSurface>
    )
  })
}

function previewSurface(): HTMLElement {
  return container!.querySelector<HTMLElement>('[data-testid="document-preview"]')!
}

function wheel({
  ctrlKey = false,
  metaKey = false,
  deltaY
}: {
  ctrlKey?: boolean
  metaKey?: boolean
  deltaY: number
}): WheelEvent {
  const event = new WheelEvent('wheel', {
    bubbles: true,
    cancelable: true,
    clientX: 120,
    clientY: 90,
    ctrlKey,
    metaKey,
    deltaY
  })
  Object.defineProperties(event, {
    ctrlKey: { configurable: true, value: ctrlKey },
    metaKey: { configurable: true, value: metaKey }
  })
  return event
}
