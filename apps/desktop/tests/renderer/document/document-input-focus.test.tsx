// @vitest-environment happy-dom

import { act, useLayoutEffect, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test } from 'vitest'

import type { DocumentInputBridgePlacement } from '../../../../../packages/editor/src/document/input-bridge'
import { useDocumentInputFocus } from '../../../../../packages/editor/src/document/use-document-input-focus'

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

describe('Document input focus', () => {
  test('returns keyboard ownership during the commit before the next native input event', () => {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    const placement: DocumentInputBridgePlacement = {
      pageIndex: 0, style: { height: '2%', left: '10%', top: '20%' }
    }
    let focusAtCommit: Element | null = null
    act(() => root!.render(<Harness placement={placement} />))
    const previous = container.appendChild(document.createElement('input'))
    previous.focus()
    act(() => root!.render(<Harness placement={placement} focusRequest={1}
      onLayout={() => { focusAtCommit = document.activeElement }} />))
    expect(focusAtCommit).toBe(container.querySelector('[data-testid="document-input-bridge"]'))
  })

  test('retains keyboard ownership while a caret bridge is remounted', () => {
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
    const placement: DocumentInputBridgePlacement = {
      pageIndex: 0,
      style: { height: '2%', left: '10%', top: '20%' }
    }

    act(() => root!.render(<Harness placement={placement} />))
    expect(document.activeElement?.getAttribute('data-testid'))
      .toBe('document-input-bridge')

    act(() => root!.render(<Harness placement={null} />))
    expect(document.activeElement?.getAttribute('data-testid'))
      .toBe('document-preview')
  })
})

function Harness({
  placement, focusRequest = 0, onLayout
}: {
  placement: DocumentInputBridgePlacement | null
  focusRequest?: number
  onLayout?(): void
}): React.JSX.Element {
  const documentSurfaceRef = useRef<HTMLElement | null>(null)
  const inputBridgeRef = useRef<HTMLTextAreaElement | null>(null)
  const handledDocumentFocusRequestRef = useRef(0)
  useDocumentInputFocus({
    documentSurfaceRef,
    inputBridgeRef,
    handledDocumentFocusRequestRef,
    documentFocusRequest: focusRequest,
    hasDocumentInputBridge: true,
    hasSourceLensDraft: false,
    inputBridgePageIndex: placement?.pageIndex,
    visibleDocumentPageIndex: undefined,
    activeInputBridgePlacement: placement
  })
  useLayoutEffect(() => { onLayout?.() })

  return (
    <section ref={documentSurfaceRef} data-testid="document-preview" tabIndex={0}>
      {placement
        ? <textarea ref={inputBridgeRef} data-testid="document-input-bridge" />
        : null}
    </section>
  )
}
