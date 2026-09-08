// @vitest-environment happy-dom

import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import { createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'

import {
  type EditorState,
  createEditorCompileWorkspace,
  createInitialLoadingEditorState
} from '../../../../../packages/editor/src/editor/state'
import { DocumentSourceCommands } from
  '../../../../../packages/editor/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from
  '../../../../../packages/editor/src/editor/source-repository/editor-source-runtime'
import {
  projectWorkspaceSourceChange
} from '../../../../../packages/editor/src/editor/source-repository/editor-state-projection'
import { initializeTylinaMonacoServices } from
  '../../../../../packages/editor/src/editor/source-repository/monaco-workspace-edit-bridge'
import {
  createStringSourceTextSnapshot
} from '../../../../../packages/editor/src/editor/source-repository'
import { createIncrementalSvgDomRenderer } from
  '../../../../../packages/editor/src/preview/incremental-svg-dom-renderer'
import { findRepoRootPath } from '../../repo-root'

const repoRootPath = findRepoRootPath()
const mainFilePath = '/workspace/main.typ'
const sidecarCommand = process.env.TYLINA_TINYMIST_SIDECAR
  ?? resolve(
    repoRootPath,
    `target/debug/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`
  )
const requireFromTest = createRequire(import.meta.url)
const rendererWasm = readFileSync(
  requireFromTest.resolve('@myriaddreamin/typst-ts-renderer/wasm')
)

describe('incremental SVG DOM renderer empty documents', () => {
  const renderers: Array<{ dispose(): void }> = []
  const sidecars: Array<{ dispose(): void }> = []
  const runtimes: EditorSourceRuntime[] = []

  beforeAll(() => initializeTylinaMonacoServices())

  afterEach(() => {
    for (const renderer of renderers.splice(0)) renderer.dispose()
    for (const sidecar of sidecars.splice(0)) sidecar.dispose()
    for (const runtime of runtimes.splice(0)) runtime.dispose()
    for (const model of monaco.editor.getModels()) model.dispose()
  })

  test('parses a full SVG fallback whose embedded script is not valid XML text', async () => {
    const fakeSession = {
      doc_width: 200,
      doc_height: 100,
      pages_info: {
        page_count: 1,
        page: () => ({ width_pt: 200, height_pt: 100 })
      },
      free() {}
    }
    const fullSvg =
      '<svg xmlns="http://www.w3.org/2000/svg">' +
      '<stylesheet data-name="not-a-style-tag"/>' +
      '<g class="typst-page" data-page-width="200" data-page-height="100">' +
      '<text>restored</text></g><script>if (a && b) { ready() }</script></svg>'
    const fakeRenderer = {
      create_session: () => fakeSession,
      reset: () => undefined,
      manipulate_data: () => undefined,
      render_svg_diff: () => '',
      svg_data: () => fullSvg
    }
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      renderer: fakeRenderer as never
    })
    renderers.push(renderer)

    const result = await renderer.applyFrame({
      sourceRevision: 1,
      pageCount: 1,
      frameKind: 'new',
      frameBase64: btoa('new,script-fallback'),
      byteLength: 'new,script-fallback'.length
    })

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelector('.typst-page')?.textContent).toBe('restored')
    expect(rootElement.querySelector('script')?.textContent).toContain('a && b')
  })

  test('renders a real document after deleting its complete source', async () => {
    const firstWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: {
        [mainFilePath]:
          '#set page(width: 220pt, height: 120pt, margin: 10pt)\nDelete this text.'
      }
    })
    const emptyWorkspace = {
      ...firstWorkspace,
      sourceRevision: firstWorkspace.sourceRevision + 1,
      files: {
        [mainFilePath]: {
          path: mainFilePath,
          contents: ''
        }
      }
    }
    const sidecar = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })
    sidecars.push(sidecar)
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      wasmModule: rendererWasm
    })
    renderers.push(renderer)

    const firstFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: firstWorkspace,
      full: true
    })
    await renderer.applyFrame(firstFrame)
    const emptyFrame = await sidecar.compileToIncrementalSvgFrame({
      workspace: emptyWorkspace,
      full: false
    })
    const result = await renderer.applyFrame(emptyFrame)

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelector('svg')).not.toBeNull()
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(1)
  }, 60_000)

  test('renders a real document whose initial source is empty', async () => {
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '' }
    })
    const sidecar = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })
    sidecars.push(sidecar)
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      wasmModule: rendererWasm
    })
    renderers.push(renderer)

    const frame = await sidecar.compileToIncrementalSvgFrame({
      workspace,
      full: true
    })
    const result = await renderer.applyFrame(frame)

    expect(result.pageCount).toBe(1)
    expect(rootElement.querySelector('svg')).not.toBeNull()
    expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(1)
  }, 60_000)

  test('restores new glyph definitions after the source becomes empty', async () => {
    const initialWorkspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: '测试' }
    })
    const sources = ['测试', '', 'X']
    const sidecar = createTinymistSidecarClient({
      command: sidecarCommand,
      args: ['--serve'],
      cwd: repoRootPath
    })
    sidecars.push(sidecar)
    const rootElement = document.createElement('div')
    const renderer = await createIncrementalSvgDomRenderer({
      rootElement,
      wasmModule: rendererWasm
    })
    renderers.push(renderer)

    for (const [index, contents] of sources.entries()) {
      const frame = await sidecar.compileToIncrementalSvgFrame({
        workspace: {
          ...initialWorkspace,
          sourceRevision: initialWorkspace.sourceRevision + index,
          files: { [mainFilePath]: { path: mainFilePath, contents } }
        },
        full: index === 0
      })
      await renderer.applyFrame(frame)
    }

    const glyphHrefs = [...rootElement.querySelectorAll('.typst-page use')]
      .map((use) => use.getAttribute('href'))
      .filter((href): href is string => Boolean(href))
    expect(glyphHrefs).toHaveLength(1)
    for (const href of glyphHrefs) {
      expect(rootElement.querySelector(href)).not.toBeNull()
    }
  }, 60_000)

  test.each(['A', '测试'])(
    'renders source composition %s after the empty-document caret anchor',
    async (draftSource) => {
      const anchoredState = createInitialLoadingEditorState('')
      const filePath = anchoredState.workspace.mainFilePath
      const previewedState = projectWorkspaceSourceChange(anchoredState, {
        origin: 'composition-preview',
        workspaceId: 'workspace-1',
        rootPath: anchoredState.workspace.rootPath,
        mainFilePath: filePath,
        workspaceRevision: anchoredState.workspace.sourceRevision,
        sourceRevision: anchoredState.workspace.sourceRevision,
        filePath,
        startModelVersion: 1,
        currentModelVersion: 2,
        text: createStringSourceTextSnapshot(draftSource)
      })
      const anchoredWorkspace = createEditorCompileWorkspace(anchoredState)
      const filledWorkspace = createEditorCompileWorkspace(previewedState)
      const sidecar = createTinymistSidecarClient({
        command: sidecarCommand,
        args: ['--serve'],
        cwd: repoRootPath
      })
      sidecars.push(sidecar)
      const rootElement = document.createElement('div')
      const renderer = await createIncrementalSvgDomRenderer({
        rootElement,
        wasmModule: rendererWasm
      })
      renderers.push(renderer)

      const emptyFrame = await sidecar.compileToIncrementalSvgFrame({
        workspace: anchoredWorkspace,
        full: true
      })
      await renderer.applyFrame(emptyFrame)
      const anchorGlyphHref = rootElement.querySelector('.typst-page use')?.getAttribute('href')
      expect(anchorGlyphHref).toBeTruthy()

      const filledFrame = await sidecar.compileToIncrementalSvgFrame({
        workspace: filledWorkspace,
        full: false
      })
      await renderer.applyFrame(filledFrame)

      expect(filledFrame.frameKind).toBe('diff-v1')
      const filledGlyphHrefs = [...rootElement.querySelectorAll('.typst-page use')]
        .map((use) => use.getAttribute('href'))
        .filter((href): href is string => Boolean(href))
      expect(filledGlyphHrefs).not.toContain(anchorGlyphHref)
      expect(filledGlyphHrefs.length).toBeGreaterThanOrEqual(draftSource.length)
      for (const href of filledGlyphHrefs) {
        expect(rootElement.querySelector(href)).not.toBeNull()
      }
    },
    60_000
  )

  test.each([
    { label: 'Document-only', mode: 'document', surface: 'document' },
    { label: 'Split Document', mode: 'split', surface: 'document' },
    { label: 'Source-only', mode: 'source', surface: 'source' },
    { label: 'Split Source', mode: 'split', surface: 'source' }
  ] as const)(
    'keeps the complete empty-document input matrix visible in $label',
    async ({ mode, surface }) => {
      const harness = createEmptyDocumentInputHarness({ mode, surface })
      runtimes.push(harness.runtime)
      const sidecar = createTinymistSidecarClient({
        command: sidecarCommand,
        args: ['--serve'],
        cwd: repoRootPath
      })
      sidecars.push(sidecar)
      const rootElement = document.createElement('div')
      const renderer = await createIncrementalSvgDomRenderer({
        rootElement,
        wasmModule: rendererWasm
      })
      renderers.push(renderer)
      let firstFrame = true

      const renderCurrentState = async (visibleText?: string): Promise<void> => {
        const frame = await sidecar.compileToIncrementalSvgFrame({
          workspace: createEditorCompileWorkspace(harness.flush()),
          full: firstFrame
        })
        firstFrame = false
        await renderer.applyFrame(frame)
        expect(rootElement.querySelectorAll('.typst-page')).toHaveLength(1)
        if (visibleText) {
          expectResolvedGlyphReferences(rootElement, visibleText.length)
        }
      }

      await renderCurrentState()

      harness.insertText('A')
      expect(harness.canonicalSource()).toBe('A')
      await renderCurrentState('A')

      harness.backspace()
      expect(harness.canonicalSource()).toBe('')
      await renderCurrentState()

      harness.beginComposition()
      harness.updateComposition('测')
      harness.updateComposition('测试')
      expect(harness.canonicalSource()).toBe('')
      expect(createEditorCompileWorkspace(harness.flush()).files[harness.filePath]?.contents)
        .toBe('测试')
      await renderCurrentState('测试')

      harness.cancelComposition()
      expect(harness.canonicalSource()).toBe('')
      await renderCurrentState()

      harness.beginComposition()
      harness.updateComposition('神')
      harness.updateComposition('神奇')
      await renderCurrentState('神奇')
      harness.commitComposition('神奇')
      expect(harness.canonicalSource()).toBe('神奇')
      await renderCurrentState('神奇')

      await harness.undo()
      expect(harness.canonicalSource()).toBe('')
      await renderCurrentState()

      await harness.redo()
      expect(harness.canonicalSource()).toBe('神奇')
      await renderCurrentState('神奇')
    },
    60_000
  )
})

function createEmptyDocumentInputHarness({
  mode,
  surface
}: {
  mode: EditorState['mode']
  surface: EditorState['activeEditingSurface']
}) {
  let state: EditorState = {
    ...createInitialLoadingEditorState(''),
    mode,
    activeEditingSurface: surface
  }
  const updates: Array<(current: EditorState) => EditorState> = []
  const runtime = new EditorSourceRuntime({
    workspace: state.workspace,
    onChange(change) {
      updates.push((current) => projectWorkspaceSourceChange(current, change))
    }
  })
  const commands = new DocumentSourceCommands({
    repository: () => runtime.repository,
    getState: () => state,
    setState(update) {
      updates.push(update)
    }
  })
  const filePath = state.workspace.mainFilePath
  const model = runtime.repository.getModel(filePath)
  let sourceCompositionActive = false

  const flush = (): EditorState => {
    for (const update of updates.splice(0)) state = update(state)
    return state
  }
  const replaceSourceModel = (text: string): void => {
    model.pushEditOperations(
      null,
      [{ range: model.getFullModelRange(), text }],
      () => null
    )
    flush()
  }

  return {
    runtime,
    filePath,
    flush,
    canonicalSource: () => flush().workspace.files[filePath]?.contents ?? '',
    insertText(text: string) {
      if (surface === 'document') {
        expect(commands.insertText(text)?.status).toBe('applied')
        flush()
        return
      }
      replaceSourceModel(`${model.getValue()}${text}`)
    },
    backspace() {
      if (surface === 'document') {
        expect(commands.delete('backspace')?.status).toBe('applied')
        flush()
        return
      }
      replaceSourceModel(model.getValue().slice(0, -1))
    },
    beginComposition() {
      if (surface === 'document') {
        expect(commands.beginComposition()).toBe(true)
        return
      }
      runtime.repository.beginComposition(filePath)
      sourceCompositionActive = true
    },
    updateComposition(text: string) {
      if (surface === 'document') {
        commands.updateComposition(text)
        flush()
        return
      }
      expect(sourceCompositionActive).toBe(true)
      replaceSourceModel(text)
    },
    commitComposition(text: string) {
      if (surface === 'document') {
        expect(commands.commitComposition(text)?.status).toBe('applied')
        flush()
        return
      }
      runtime.repository.endComposition(filePath)
      sourceCompositionActive = false
      flush()
    },
    cancelComposition() {
      if (surface === 'document') {
        commands.cancelComposition()
        flush()
        return
      }
      replaceSourceModel('')
      runtime.repository.cancelComposition(filePath)
      sourceCompositionActive = false
      flush()
    },
    async undo() {
      await runtime.repository.undo(filePath)
      flush()
    },
    async redo() {
      await runtime.repository.redo(filePath)
      flush()
    }
  }
}

function expectResolvedGlyphReferences(
  rootElement: HTMLElement,
  minimumCount: number
): void {
  const svg = rootElement.querySelector('svg')
  expect(svg).not.toBeNull()
  const references = [...rootElement.querySelectorAll('.typst-page use')]
    .map((element) => element.getAttribute('href'))
    .filter((href): href is string => Boolean(href?.startsWith('#')))
  expect(references.length).toBeGreaterThanOrEqual(minimumCount)
  const definedIds = new Set(
    [...(svg?.querySelectorAll('[id]') ?? [])].map((element) => element.id)
  )
  for (const reference of references) {
    expect(definedIds.has(reference.slice(1))).toBe(true)
  }
}
