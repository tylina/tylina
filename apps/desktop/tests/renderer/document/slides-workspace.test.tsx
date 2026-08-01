// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  applyRenderedSvgPages,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { useSlidesWorkspace } from '../../../src/renderer/src/document/slides-workspace'
import type { SourceEditorLanguageServiceSession } from '../../../src/renderer/src/source-editor/language-service/session'
import { createDeferred } from '../test-support/deferred'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

describe('Slides workspace orchestration', () => {
  test('shares one in-flight constructor discovery and reuses its revision cache', async () => {
    const completion = createDeferred<unknown>()
    const requestEphemeralCompletion = vi.fn(() => completion.promise)
    const discoverSlideConstructors = vi.fn(async () => [])
    const harness = createHarness({
      discoverSlideConstructors,
      requestEphemeralCompletion
    })
    await harness.render(createRenderedState())

    await act(async () => harness.discoverButton().click())
    expect(requestEphemeralCompletion).toHaveBeenCalledOnce()

    await act(async () => {
      completion.resolve({
        items: [{ label: 'canvas', kind: 3, insertTextFormat: 2, insertText: 'canvas(${1:})' }]
      })
      await completion.promise
    })
    await vi.waitFor(() => expect(discoverSlideConstructors).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(harness.stage()).toBe('ready'))

    await act(async () => harness.discoverButton().click())
    expect(requestEphemeralCompletion).toHaveBeenCalledOnce()
    expect(discoverSlideConstructors).toHaveBeenCalledOnce()
  })

  test('does not reinspect the deck for unrelated editor-state changes', async () => {
    const inspectSlideDeck = vi.fn(async () => slideInspection())
    const harness = createHarness({ inspectSlideDeck })
    const state = createRenderedState()
    await harness.render(state)
    await vi.waitFor(() => expect(inspectSlideDeck).toHaveBeenCalledOnce())

    await harness.render({ ...state, documentSelectionAnchorOffset: 4 })
    await Promise.resolve()

    expect(inspectSlideDeck).toHaveBeenCalledOnce()
  })
})

function createHarness({
  discoverSlideConstructors = vi.fn(async () => []),
  inspectSlideDeck = vi.fn(async () => slideInspection()),
  requestEphemeralCompletion = vi.fn(async () => ({ items: [] }))
}: {
  discoverSlideConstructors?: ReturnType<typeof vi.fn>
  inspectSlideDeck?: ReturnType<typeof vi.fn>
  requestEphemeralCompletion?: ReturnType<typeof vi.fn>
}) {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  const documentIntelligence = {
    discoverSlideConstructors,
    inspectSlideDeck,
    prepareSlideEdit: vi.fn(async () => null),
    validateWorkspace: vi.fn(async () => ({ valid: true, diagnostics: [] }))
  } as NonNullable<Parameters<typeof useSlidesWorkspace>[0]['documentIntelligence']>
  const languageServiceSession = {
    requestEphemeralCompletion
  } as unknown as SourceEditorLanguageServiceSession
  const sourceCommands = {} as NonNullable<
    Parameters<typeof useSlidesWorkspace>[0]['sourceCommands']
  >

  return {
    async render(state: EditorState): Promise<void> {
      await act(async () => {
        root?.render(
          <Harness
            documentIntelligence={documentIntelligence}
            languageServiceSession={languageServiceSession}
            sourceCommands={sourceCommands}
            state={state}
          />
        )
      })
    },
    discoverButton(): HTMLButtonElement {
      return container!.querySelector<HTMLButtonElement>('[data-testid="discover"]')!
    },
    stage(): string | null {
      return container!.querySelector('[data-testid="constructor-stage"]')?.textContent ?? null
    }
  }
}

function Harness({
  documentIntelligence,
  languageServiceSession,
  sourceCommands,
  state
}: {
  documentIntelligence: NonNullable<
    Parameters<typeof useSlidesWorkspace>[0]['documentIntelligence']
  >
  languageServiceSession: SourceEditorLanguageServiceSession
  sourceCommands: NonNullable<Parameters<typeof useSlidesWorkspace>[0]['sourceCommands']>
  state: EditorState
}) {
  const model = useSlidesWorkspace({
    enabled: true,
    documentIntelligence,
    feedbackPageIndex: null,
    languageServiceSession,
    sourceCommands,
    state
  })
  return (
    <>
      <button
        data-testid="discover"
        disabled={!model.actions}
        onClick={() => {
          model.actions?.discoverConstructors(0)
          model.actions?.discoverConstructors(0)
        }}
        type="button"
      >
        Discover
      </button>
      <output data-testid="constructor-stage">{model.constructors.stage}</output>
    </>
  )
}

function createRenderedState(): EditorState {
  return applyRenderedSvgPages(createInitialEditorState('= Section\n== Slide\n'), [{
    pageIndex: 0,
    pageSize: { width: 160, height: 90 },
    pageOffset: { x: 0, y: 0 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90" />'
  }])
}

function slideInspection() {
  return {
    kind: 'touying' as const,
    pages: [{ pageIndex: 0, logicalSlideIndex: 0, overlayIndex: 0, title: 'Slide' }],
    logicalSlides: [{
      logicalSlideIndex: 0,
      firstPageIndex: 0,
      lastPageIndex: 0,
      outlineKind: 'slide' as const,
      title: 'Slide',
      range: {
        filePath: '/untitled/main.typ',
        start: { path: '/untitled/main.typ', line: 0, column: 0, offset: 0 },
        end: { path: '/untitled/main.typ', line: 1, column: 8, offset: 18 }
      }
    }],
    insertions: ['section', 'heading', 'slide'] as const,
    supportsSpeakerNotes: true
  }
}
