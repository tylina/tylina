// @vitest-environment happy-dom

import { act, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  createSourceRangeForSelection,
  type EditorState
} from '../../../../../packages/editor/src/editor/state'
import { EditorSourceRuntime } from '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import { initializeTylinaMonacoServices } from '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import { usePackagePrefixController } from '../../../../../packages/editor/src/package-tools/use-package-prefix-controller'
import { useTheoremInsertionController } from '../../../../../packages/editor/src/package-tools/use-theorem-insertion-controller'
import { useFontPreambleController } from '../../../../../packages/editor/src/fonts/use-font-preamble-controller'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let container: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null
let harness: {
  packagePrefix: ReturnType<typeof usePackagePrefixController>
  fontPreamble: ReturnType<typeof useFontPreambleController>
  theorem: ReturnType<typeof useTheoremInsertionController>
  state: EditorState
} | null = null

beforeAll(() => initializeTylinaMonacoServices())

afterEach(() => {
  vi.useRealTimers()
  act(() => {
    root?.unmount()
    container?.remove()
  })
  runtime?.dispose()
  for (const model of monaco.editor.getModels()) model.dispose()
  container = null
  root = null
  runtime = null
  harness = null
})

describe('package source tools', () => {
  test('inserts a font setting through the provider preamble plan without compiling a preview', async () => {
    const source = '= Notes\n'
    const fontSetting = '#set text(font: "A \\"Quoted\\" Font")\n\n'
    const initial = createCaretState(source, source.length)
    const api = createBaseApi({
      preparePreambleInsertion: vi.fn(async () => ({
        replacement: fontSetting,
        replaceStartOffset: 0,
        replaceEndOffset: 0
      }))
    })
    await renderHarness(initial, api.value)

    expect(harness?.fontPreamble.browserOpenRequestId).toBe(0)
    act(() => harness?.fontPreamble.openBrowser())
    expect(harness?.fontPreamble.browserOpenRequestId).toBe(1)
    act(() => harness?.fontPreamble.insert('A "Quoted" Font'))
    await settleUntil(() => readSource() === fontSetting + source)

    expect(api.preparePreambleInsertion).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: initial.workspace.mainFilePath,
        preamble: '#set text(font: "A \\"Quoted\\" Font")'
      })
    )
    expect(api.compileToSvgPages).not.toHaveBeenCalled()
    expect(harness?.fontPreamble.successfulInsertionCount).toBe(1)

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })

  test('preserves CRLF when the provider returns an LF font preamble plan', async () => {
    const source = '= Notes\r\n\r\nBody\r\n'
    const initial = createCaretState(source, source.length)
    const api = createBaseApi({
      preparePreambleInsertion: vi.fn(async () => ({
        replacement: '#set text(font: "Arial")\n\n',
        replaceStartOffset: 0,
        replaceEndOffset: 0
      }))
    })
    await renderHarness(initial, api.value)

    act(() => harness?.fontPreamble.insert('Arial'))
    await settleUntil(() => harness?.fontPreamble.successfulInsertionCount === 1)

    expect(readSource()).toBe('#set text(font: "Arial")\r\n\r\n' + source)
  })

  test('previews and inserts a package prefix as one undoable provider edit', async () => {
    vi.useFakeTimers()
    const source = '= Notes\n'
    const prefix = '#import "@preview/theorion:0.6.0": *\n\n'
    const initial = createCaretState(source, source.length)
    const api = createBaseApi({
      preparePackagePrefix: vi.fn(async () => ({
        replacement: prefix,
        replaceStartOffset: 0,
        replaceEndOffset: 0
      }))
    })
    await renderHarness(initial, api.value)

    act(() => harness?.packagePrefix.open())
    await act(async () => vi.advanceTimersByTimeAsync(180))
    expect(api.preparePackagePrefix).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath,
      model: expect.objectContaining({ preset: 'theorion', theorionVariant: 'fancy' })
    }))
    expect(harness?.packagePrefix.toolState.stage).toBe('ready')

    act(() => harness?.packagePrefix.insert())
    expect(readSource()).toBe(prefix + source)
    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })

  test('prepares a package prefix for the active file without a caret selection', async () => {
    vi.useFakeTimers()
    const source = '= Notes\n'
    const prefix = '#import "@preview/cheq:0.4.0": checklist\n\n'
    const initial = createInitialEditorState(source)
    const api = createBaseApi({
      preparePackagePrefix: vi.fn(async () => ({
        replacement: prefix,
        replaceStartOffset: 0,
        replaceEndOffset: 0
      }))
    })
    await renderHarness(initial, api.value)

    act(() => harness?.packagePrefix.open())
    await act(async () => vi.advanceTimersByTimeAsync(180))
    expect(api.preparePackagePrefix).toHaveBeenCalledWith(expect.objectContaining({
      filePath: initial.workspace.mainFilePath
    }))
    expect(harness?.packagePrefix.toolState.stage).toBe('ready')

    act(() => harness?.packagePrefix.insert())
    expect(readSource()).toBe(prefix + source)
  })

  test('previews an existing binding and waits for environment confirmation', async () => {
    const source = '#let theorem(title, body) = block[#title: #body]\n\n= Notes\n'
    const theorem = '\n#theorem[Euclid][There are infinitely many primes.]'
    const initial = createCaretState(source, source.length)
    const prepareTheoremInsertion = vi.fn(async () => ({
      replacement: theorem,
      selectionOffset: theorem.length,
      replaceStartOffset: source.length,
      replaceEndOffset: source.length
    }))
    const api = createBaseApi({
      inspectTheoremInsertion: vi.fn(async () => ({ bindingAvailable: true })),
      prepareTheoremInsertion
    })
    await renderHarness(initial, api.value)

    act(() => harness?.theorem.open())
    await settleUntil(() =>
      harness?.theorem.configurationMode === 'existing' &&
      harness.theorem.toolState.stage === 'ready')

    expect(prepareTheoremInsertion).toHaveBeenCalledWith(expect.objectContaining({
      blockKind: 'theorem',
      numbered: true
    }))
    expect(prepareTheoremInsertion).toHaveBeenCalledWith(
      expect.not.objectContaining({ variant: expect.anything() })
    )
    expect(harness?.theorem.isConfigurationOpen).toBe(true)
    expect(readSource()).toBe(source)

    act(() => harness?.theorem.insert())
    expect(readSource()).toBe(source + theorem)
    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })

  test('shows a visible error when an existing theorem binding rejects the block', async () => {
    const source = '#let theorem(body) = body\n\n= Notes\n'
    const initial = createCaretState(source, source.length)
    const api = createBaseApi({
      inspectTheoremInsertion: vi.fn(async () => ({ bindingAvailable: true })),
      prepareTheoremInsertion: vi.fn(async () => ({
        replacement: '\n#theorem[Euclid][Body]',
        selectionOffset: 23,
        replaceStartOffset: source.length,
        replaceEndOffset: source.length
      })),
      compileToSvgPages: vi.fn(async () => {
        throw new Error('theorem takes one argument')
      })
    })
    await renderHarness(initial, api.value)

    act(() => harness?.theorem.open())
    await settleUntil(() =>
      harness?.theorem.isConfigurationOpen === true &&
      harness.theorem.toolState.stage === 'error')

    expect(harness?.theorem.configurationMode).toBe('existing')
    expect(harness?.theorem.toolState.issue).toEqual({
      code: 'compile',
      detail: 'theorem takes one argument'
    })
    expect(readSource()).toBe(source)
  })

  test('configures Theorion only when theorem is absent and applies the chosen variant once', async () => {
    const source = '= Notes\n'
    const initial = createCaretState(source, source.length)
    const blankPreviewSource =
      '#import "@preview/theorion:0.6.0": *\n' +
      '#import cosmos.fancy: *\n\n' +
      '#theorem[Content]'
    const prepareTheoremInsertion = vi.fn(async ({
      variant,
      blockKind,
      numbered
    }) => {
      const binding = blockKind === 'definition' && !numbered
        ? 'definition-box'
        : blockKind
      const replacement =
        `#import "@preview/theorion:0.6.0": *\n#import cosmos.${variant}: *\n\n` +
        source +
        `\n#${binding}[Content]`
      return {
        replacement,
        blankPreviewSource,
        selectionOffset: replacement.length,
        replaceStartOffset: 0,
        replaceEndOffset: source.length
      }
    })
    const compileToSvgPages = vi.fn(async (_request: {
      workspace: EditorState['workspace']
    }) => [{
      pageIndex: 0,
      pageSize: { width: 100, height: 100 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
    }])
    const api = createBaseApi({
      inspectTheoremInsertion: vi.fn(async () => ({ bindingAvailable: false })),
      prepareTheoremInsertion,
      compileToSvgPages
    })
    await renderHarness(initial, api.value)

    act(() => harness?.theorem.open())
    await settleUntil(() =>
      harness?.theorem.isConfigurationOpen === true &&
      harness.theorem.toolState.stage === 'ready')
    expect(prepareTheoremInsertion).toHaveBeenLastCalledWith(expect.objectContaining({
      blockKind: 'theorem',
      numbered: true,
      variant: 'fancy'
    }))

    const preparationCount = prepareTheoremInsertion.mock.calls.length
    act(() => harness?.theorem.setPreviewOnBlankDocument(true))
    await settleUntil(() =>
      harness?.theorem.previewOnBlankDocument === true &&
      prepareTheoremInsertion.mock.calls.length > preparationCount &&
      harness.theorem.toolState.stage === 'ready')
    expect(
      compileToSvgPages.mock.calls.at(-1)?.[0].workspace.files[
        initial.workspace.mainFilePath
      ]?.contents
    ).toBe(blankPreviewSource)

    act(() => harness?.theorem.updateBlockKind('definition'))
    await settleUntil(() =>
      prepareTheoremInsertion.mock.calls.at(-1)?.[0].blockKind === 'definition' &&
      harness?.theorem.toolState.stage === 'ready')
    act(() => harness?.theorem.updateNumbered(false))
    await settleUntil(() =>
      prepareTheoremInsertion.mock.calls.at(-1)?.[0].numbered === false &&
      harness?.theorem.toolState.stage === 'ready')

    act(() => harness?.theorem.updateVariant('clouds'))
    await settleUntil(() =>
      prepareTheoremInsertion.mock.calls.at(-1)?.[0].variant === 'clouds' &&
      harness?.theorem.toolState.stage === 'ready')
    act(() => harness?.theorem.insert())
    expect(readSource()).toContain('#import cosmos.clouds: *')
    expect(readSource()).toContain('#definition-box[Content]')

    await act(async () => {
      await runtime?.repository.undo(initial.workspace.mainFilePath)
    })
    expect(readSource()).toBe(source)
  })

  test('keeps the resolved Theorion setup visible and confirms the pending environment', async () => {
    const source = '= Notes\n'
    const initial = createCaretState(source, source.length)
    let resolveNextInspection:
      ((result: { bindingAvailable: boolean }) => void) | null = null
    const inspectTheoremInsertion = vi.fn()
      .mockResolvedValueOnce({ bindingAvailable: false })
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveNextInspection = resolve
      }))
    const prepareTheoremInsertion = vi.fn(async ({ blockKind }) => ({
      replacement: `#${blockKind}[Title][Body]`,
      selectionOffset: 0,
      replaceStartOffset: source.length,
      replaceEndOffset: source.length
    }))
    const api = createBaseApi({
      inspectTheoremInsertion,
      prepareTheoremInsertion
    })
    await renderHarness(initial, api.value)

    act(() => harness?.theorem.open())
    await settleUntil(() =>
      harness?.theorem.configurationMode === 'setup' &&
      harness.theorem.toolState.stage === 'ready')
    const successfulPages = harness!.theorem.toolState.pages

    act(() => harness?.theorem.updateBlockKind('lemma'))
    await settleUntil(() =>
      inspectTheoremInsertion.mock.calls.length === 2 &&
      harness?.theorem.isInspecting === true)

    expect(harness?.theorem.configurationMode).toBe('setup')
    expect(harness?.theorem.toolState.pages).toBe(successfulPages)

    act(() => harness?.theorem.insert())
    expect(readSource()).toBe(source)

    await act(async () => {
      resolveNextInspection?.({ bindingAvailable: false })
      await Promise.resolve()
    })
    await settleUntil(() => readSource() === `${source}#lemma[Title][Body]`)
    expect(prepareTheoremInsertion.mock.calls.at(-1)?.[0].blockKind).toBe('lemma')
    expect(harness?.theorem.isOpen).toBe(false)
  })
})

async function renderHarness(
  initialState: EditorState,
  api: TylinaApi['documentIntelligence']
): Promise<void> {
  runtime = new EditorSourceRuntime({ workspace: initialState.workspace })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)

  function Harness(): null {
    const [state, setState] = useState(initialState)
    const stateRef = useRef(state)
    stateRef.current = state
    const shared = {
      showApi: undefined,
      documentIntelligence: api,
      hasActiveSourceLens: false,
      editorStateRef: stateRef,
      setEditorState: setState,
      sourceRepository: () => runtime!.repository,
      restorePreambleFocus: () => undefined
    }
    const packagePrefix = usePackagePrefixController(shared)
    const fontPreamble = useFontPreambleController(shared)
    const theorem = useTheoremInsertionController(shared)
    harness = { packagePrefix, fontPreamble, theorem, state }
    return null
  }
  await act(async () => root?.render(<Harness />))
}

function createCaretState(source: string, offset: number): EditorState {
  const initial = createInitialEditorState(source)
  return applySelectedSourceRange(initial, createSourceRangeForSelection({
    source,
    mainFilePath: initial.workspace.mainFilePath,
    selection: { start: offset, end: offset }
  })!)
}

function createBaseApi(overrides: {
  preparePackagePrefix?: ReturnType<typeof vi.fn>
  preparePreambleInsertion?: ReturnType<typeof vi.fn>
  inspectTheoremInsertion?: ReturnType<typeof vi.fn>
  prepareTheoremInsertion?: ReturnType<typeof vi.fn>
  compileToSvgPages?: ReturnType<typeof vi.fn>
}) {
  const preparePackagePrefix = overrides.preparePackagePrefix ?? vi.fn()
  const preparePreambleInsertion = overrides.preparePreambleInsertion ?? vi.fn()
  const inspectTheoremInsertion = overrides.inspectTheoremInsertion ?? vi.fn()
  const prepareTheoremInsertion = overrides.prepareTheoremInsertion ?? vi.fn()
  const compileToSvgPages = overrides.compileToSvgPages ?? vi.fn(async () => [{
    pageIndex: 0,
    pageSize: { width: 100, height: 100 },
    svg: '<svg xmlns="http://www.w3.org/2000/svg" />'
  }])
  return {
    preparePackagePrefix,
    preparePreambleInsertion,
    inspectTheoremInsertion,
    prepareTheoremInsertion,
    compileToSvgPages,
    value: {
      preparePackagePrefix,
      preparePreambleInsertion,
      inspectTheoremInsertion,
      prepareTheoremInsertion,
      compileToSvgPages,
      renderedSelectionBoxesForSourceRange: vi.fn(async () => [{
        pageIndex: 0,
        x: 0,
        y: 0,
        width: 10,
        height: 10
      }])
    } as unknown as TylinaApi['documentIntelligence']
  }
}

async function settleUntil(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await act(async () => {
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    })
    if (predicate()) return
  }
  throw new Error('package source tool did not settle')
}

function readSource(): string {
  return runtime!.repository.getSnapshot().files.values().next().value!.text.getText()
}
