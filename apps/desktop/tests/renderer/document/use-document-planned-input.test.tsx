// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import type { SourceEditPlan } from '@tylina/document-intelligence'
import type { TylinaApi } from '../../../src/shared/document-intelligence'
import {
  applySelectedSourceRange,
  createInitialEditorState,
  type EditorState
} from '../../../src/renderer/src/editor/state'
import { DocumentSourceCommands } from '../../../src/renderer/src/editor/source-repository/document-source-commands'
import { EditorSourceRuntime } from '../../../src/renderer/src/editor/source-repository/editor-source-runtime'
import {
  useDocumentPlannedInput,
  type DocumentPlannedInputController
} from '../../../src/renderer/src/document/use-document-planned-input'

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true

let root: ReturnType<typeof createRoot> | null = null
let runtime: EditorSourceRuntime | null = null

afterEach(() => {
  act(() => root?.unmount())
  root = null
  runtime?.dispose()
  runtime = null
})

describe('Document provider-planned input', () => {
  test('keeps rapid delimiter input escaped until the latest provider plan promotes it', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState('\n'), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const planResolvers: Array<(plan: SourceEditPlan) => void> = []
    const prepareSourceEdit = vi.fn(
      () => new Promise<SourceEditPlan>((resolve) => planResolvers.push(resolve))
    )
    const input = await renderPlannedInput({
      stateRef,
      sourceCommands,
      prepareSourceEdit
    })

    for (const character of '*text*') input.insertText(character)

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\*text\\*\n')
    expect(prepareSourceEdit).toHaveBeenCalledTimes('*text*'.length)
    expect(prepareSourceEdit).toHaveBeenLastCalledWith(expect.objectContaining({
      startOffset: 0,
      endOffset: '\\*text\\*'.length,
      replacement: '*text*',
      documentInput: { kind: 'strong', typedText: '*text*' }
    }))

    await act(async () => {
      planResolvers.at(-1)?.({
        replacement: '*text*',
        selectionOffset: '*text*'.length,
        documentInputState: 'complete'
      })
      await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('*text*\n')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('*text*'.length)

    await act(async () => {
      planResolvers[0]?.({
        replacement: '\\*',
        selectionOffset: 2,
        documentInputState: 'continue'
      })
      await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('*text*\n')

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\n')
  })

  test.each([
    ['strong', '*text*'],
    ['emphasis', '_text_']
  ])('promotes %s input after rendered feedback reclassifies its exact range', async (
    _name,
    typed
  ) => {
    const initial = applySelectedSourceRange(createInitialEditorState('\n'), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const planResolvers: Array<(plan: SourceEditPlan) => void> = []
    const prepareSourceEdit = vi.fn(
      () => new Promise<SourceEditPlan>((resolve) => planResolvers.push(resolve))
    )
    const input = await renderPlannedInput({ stateRef, sourceCommands, prepareSourceEdit })

    for (const character of typed) input.insertText(character)
    const marker = typed[0]
    const escaped = typed.replaceAll(marker, `\\${marker}`)
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(`${escaped}\n`)

    stateRef.current = applySelectedSourceRange(
      stateRef.current,
      sourceRange(0, escaped.length)
    )
    await act(async () => {
      planResolvers.at(-1)?.({
        replacement: typed,
        selectionOffset: typed.length,
        documentInputState: 'complete'
      })
      await Promise.resolve()
    })

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(`${typed}\n`)
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(typed.length)
  })

  test('turns a fenced raw header Enter into a complete editable block', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState(''), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceEdit = vi.fn(async (request: {
      documentInput?: { typedText: string }
    }): Promise<SourceEditPlan> => {
      const typed = request.documentInput?.typedText ?? ''
      if (typed === '```py\n') {
        return {
          replacement: '```py\n\n```',
          selectionOffset: '```py\n'.length,
          documentInputState: 'complete'
        }
      }
      const replacement = [...typed].map((character) =>
        character === '`' ? `\\${character}` : character
      ).join('')
      return {
        replacement,
        selectionOffset: replacement.length,
        documentInputState: 'continue'
      }
    })
    const input = await renderPlannedInput({ stateRef, sourceCommands, prepareSourceEdit })

    for (const character of '```py') input.insertText(character)
    input.insertText('\n')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\`\\`\\`py\n')

    await act(async () => {
      for (let index = 0; index < 8; index += 1) await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('```py\n\n```')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('```py\n'.length)
  })

  test('Backspace removes progressive input as user characters without leaving escapes', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState(''), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceEdit = vi.fn(() => new Promise<SourceEditPlan>(() => undefined))
    const input = await renderPlannedInput({ stateRef, sourceCommands, prepareSourceEdit })

    input.insertText('*')
    input.insertText('t')
    input.insertText('e')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\*te')

    expect(input.deleteProgressiveInputBackward()).toBe(true)
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\*t')
    expect(input.deleteProgressiveInputBackward()).toBe(true)
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\*')
    expect(input.deleteProgressiveInputBackward()).toBe(true)
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('')
    expect(input.deleteProgressiveInputBackward()).toBe(false)
  })

  test('keeps IME composition synchronous inside a progressive delimiter session', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState(''), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceEdit = vi.fn(async (request: {
      documentInput?: { typedText: string }
    }): Promise<SourceEditPlan> => {
      const typed = request.documentInput?.typedText ?? ''
      const complete = typed.length > 1 && typed.endsWith('*')
      const replacement = complete ? typed : typed.replaceAll('*', '\\*')
      return {
        replacement,
        selectionOffset: replacement.length,
        documentInputState: complete ? 'complete' : 'continue'
      }
    })
    const input = await renderPlannedInput({ stateRef, sourceCommands, prepareSourceEdit })

    input.insertText('*')
    await act(async () => { await Promise.resolve() })
    expect(sourceCommands.beginComposition()).toBe(true)
    sourceCommands.updateComposition('中')
    expect(input.commitComposition('中')).toEqual(expect.objectContaining({ status: 'applied' }))
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\*中')

    input.insertText('*')
    await act(async () => {
      for (let index = 0; index < 4; index += 1) await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('*中*')
  })

  test('collapses a synchronously doubled backslash when the next character arrives', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState(''), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceEdit = vi.fn(async (request: {
      documentInput?: { typedText: string }
    }): Promise<SourceEditPlan> => {
      const typed = request.documentInput?.typedText ?? ''
      return typed === '\\'
        ? {
            replacement: '\\\\',
            selectionOffset: 2,
            documentInputState: 'continue'
          }
        : {
            replacement: typed,
            selectionOffset: typed.length,
            documentInputState: 'complete'
          }
    })
    const input = await renderPlannedInput({ stateRef, sourceCommands, prepareSourceEdit })

    input.insertText('\\')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\\\')
    input.insertText('@')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\\\@')

    await act(async () => {
      for (let index = 0; index < 4; index += 1) await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\\@')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(2)
  })

  test('creates and upgrades an empty heading through provider-owned edit ranges', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState('\n'), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceEdit = vi.fn(async ({ workspace, startOffset }: {
      workspace: EditorState['workspace']
      startOffset: number
    }): Promise<SourceEditPlan> => {
      const source = workspace.files['/untitled/main.typ'].contents
      return source === '=\n'
        ? {
            replacement: '= ',
            selectionOffset: 2,
            replaceStartOffset: 0,
            replaceEndOffset: 1
          }
        : {
            replacement: '== ',
            selectionOffset: 3,
            replaceStartOffset: 0,
            replaceEndOffset: startOffset + 1
          }
    })
    const input = await renderPlannedInput({
      stateRef,
      sourceCommands,
      prepareSourceEdit
    })

    input.insertText('=')
    await act(async () => {
      await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('= \n')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(2)

    input.insertText('=')
    await act(async () => {
      await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('== \n')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(3)
  })

  test('replans a rapid marker while retaining all following heading text', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState('\n'), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const planResolvers: Array<(plan: SourceEditPlan) => void> = []
    const prepareSourceEdit = vi.fn(
      () => new Promise<SourceEditPlan>((resolve) => planResolvers.push(resolve))
    )
    const input = await renderPlannedInput({
      stateRef,
      sourceCommands,
      prepareSourceEdit
    })

    input.insertText('=')
    input.insertText('=')
    input.insertText('T')
    input.insertText('e')
    input.insertText('s')
    input.insertText('t')

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('==Test\n')
    expect(prepareSourceEdit).toHaveBeenCalledTimes(2)
    expect(prepareSourceEdit).toHaveBeenLastCalledWith(expect.objectContaining({
      startOffset: 1,
      endOffset: 2,
      replacement: '=',
      workspace: expect.objectContaining({
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({ contents: '==\n' })
        })
      })
    }))

    await act(async () => {
      planResolvers[1]?.({
        replacement: '== ',
        selectionOffset: 3,
        replaceStartOffset: 0,
        replaceEndOffset: 2
      })
      await Promise.resolve()
    })

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('== Test\n')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('== Test'.length)

    await act(async () => {
      planResolvers[0]?.({
        replacement: '= ',
        selectionOffset: 2,
        replaceStartOffset: 0,
        replaceEndOffset: 1
      })
      await Promise.resolve()
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('== Test\n')

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\n')
  })

  test('rebases rapid text into the provider slot without delaying or dropping input', async () => {
    const initial = applySelectedSourceRange(createInitialEditorState('\n'), sourceRange(0))
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = new DocumentSourceCommands({
      repository: () => runtime!.repository,
      getState: () => stateRef.current,
      setState(update) {
        stateRef.current = update(stateRef.current)
      }
    })
    let resolvePlan: ((plan: SourceEditPlan) => void) | null = null
    const prepareSourceEdit = vi.fn(
      () =>
        new Promise<SourceEditPlan>((resolve) => {
          resolvePlan = resolve
        })
    )
    let controller: DocumentPlannedInputController | null = null
    root = createRoot(document.createElement('div'))

    await act(async () => {
      root?.render(
        <Harness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={
            { prepareSourceEdit } as unknown as TylinaApi['documentIntelligence']
          }
          onController={(value) => {
            controller = value
          }}
        />
      )
    })

    const input = controller as DocumentPlannedInputController | null
    if (!input) {
      throw new Error('planned input controller did not render')
    }
    input.insertText('/')
    input.insertText('t')
    input.insertText('e')
    input.insertText('s')
    input.insertText('t')

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('/test\n')
    expect(prepareSourceEdit).toHaveBeenCalledWith({
      workspace: expect.objectContaining({
        sourceRevision: 1,
        files: expect.objectContaining({
          '/untitled/main.typ': expect.objectContaining({ contents: '/\n' })
        })
      }),
      filePath: '/untitled/main.typ',
      startOffset: 0,
      endOffset: 1,
      replacement: '/'
    })

    await act(async () => {
      resolvePlan?.({ replacement: '/ :', selectionOffset: 2 })
      await Promise.resolve()
    })

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('/ test:\n')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('/ test'.length)
    expect(stateRef.current.documentAnchor?.selectedSourceRange).toEqual(
      stateRef.current.selectedSourceRange
    )

    await runtime.repository.undo('/untitled/main.typ')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('\n')
  })

  test('continues a real list after synchronous Enter without dropping following text', async () => {
    const source = '- item'
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(source.length)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const firstRequest = {
      resolve: undefined as ((value: null) => void) | undefined
    }
    let continueRequests = 0
    const prepareSourceCommand = vi.fn(async (request: {
      command: string
      source: string
      startOffset: number
    }) => {
      if (request.command !== 'continueList') return null
      continueRequests += 1
      if (continueRequests === 1) {
        return new Promise<null>((resolve) => { firstRequest.resolve = resolve })
      }
      return {
        edits: [{
          startOffset: request.startOffset,
          endOffset: request.startOffset,
          replacement: '- '
        }],
        selectionStartOffset: request.startOffset + 2,
        selectionEndOffset: request.startOffset + 2
      }
    })
    let controller: DocumentPlannedInputController | null = null
    root = createRoot(document.createElement('div'))
    await act(async () => {
      root?.render(
        <Harness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            prepareSourceEdit: vi.fn(),
            prepareSourceCommand
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(value) => { controller = value }}
        />
      )
    })
    const input = controller as DocumentPlannedInputController | null
    if (!input) throw new Error('planned input controller did not render')

    input.insertText('\n')
    input.insertText('h')
    input.insertText('e')
    input.insertText('l')
    input.insertText('l')
    input.insertText('o')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('- item\nhello')

    await act(async () => {
      firstRequest.resolve?.(null)
      for (let index = 0; index < 8; index += 1) await Promise.resolve()
    })

    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe('- item\n- hello')
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe('- item\n- hello'.length)
    expect(continueRequests).toBeGreaterThanOrEqual(2)
  })

  test.each([
    {
      name: 'splits before existing list text',
      source: '- item',
      caretOffset: 2,
      sourceAfterEnter: '- \nitem',
      plan: {
        edits: [{ startOffset: 3, endOffset: 3, replacement: '- ' }],
        selectionStartOffset: 5,
        selectionEndOffset: 5
      },
      expected: '- \n- item',
      expectedCaret: 5
    },
    {
      name: 'outdents an empty indented item',
      source: '  - ',
      caretOffset: 4,
      sourceAfterEnter: '  - \n',
      plan: {
        edits: [{ startOffset: 0, endOffset: 5, replacement: '- ' }],
        selectionStartOffset: 2,
        selectionEndOffset: 2
      },
      expected: '- ',
      expectedCaret: 2
    }
  ])('$name without delaying the newline edit', async ({
    source,
    caretOffset,
    sourceAfterEnter,
    plan,
    expected,
    expectedCaret
  }) => {
    const initial = applySelectedSourceRange(
      createInitialEditorState(source),
      sourceRange(caretOffset)
    )
    const stateRef = { current: initial }
    runtime = new EditorSourceRuntime({ workspace: initial.workspace })
    const sourceCommands = createSourceCommands(stateRef)
    const prepareSourceCommand = vi.fn(async () => plan)
    let controller: DocumentPlannedInputController | null = null
    root = createRoot(document.createElement('div'))
    await act(async () => {
      root?.render(
        <Harness
          stateRef={stateRef}
          sourceCommands={sourceCommands}
          documentIntelligence={{
            prepareSourceEdit: vi.fn(),
            prepareSourceCommand
          } as unknown as TylinaApi['documentIntelligence']}
          onController={(value) => { controller = value }}
        />
      )
    })
    const input = controller as DocumentPlannedInputController | null
    if (!input) throw new Error('planned input controller did not render')

    input.insertText('\n')
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(sourceAfterEnter)
    await act(async () => {
      for (let index = 0; index < 4; index += 1) await Promise.resolve()
    })

    expect(prepareSourceCommand).toHaveBeenCalledWith({
      source: sourceAfterEnter,
      startOffset: caretOffset + 1,
      endOffset: caretOffset + 1,
      command: 'continueList'
    })
    expect(runtime.repository.getModel('/untitled/main.typ').getValue()).toBe(expected)
    expect(stateRef.current.selectedSourceRange?.start.offset).toBe(expectedCaret)
  })
})

function createSourceCommands(stateRef: { current: EditorState }): DocumentSourceCommands {
  return new DocumentSourceCommands({
    repository: () => runtime!.repository,
    getState: () => stateRef.current,
    setState(update) {
      stateRef.current = update(stateRef.current)
    }
  })
}

async function renderPlannedInput({
  stateRef,
  sourceCommands,
  prepareSourceEdit
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  prepareSourceEdit: ReturnType<typeof vi.fn>
}): Promise<DocumentPlannedInputController> {
  let controller: DocumentPlannedInputController | null = null
  root = createRoot(document.createElement('div'))
  await act(async () => {
    root?.render(
      <Harness
        stateRef={stateRef}
        sourceCommands={sourceCommands}
        documentIntelligence={
          { prepareSourceEdit } as unknown as TylinaApi['documentIntelligence']
        }
        onController={(value) => {
          controller = value
        }}
      />
    )
  })
  if (!controller) throw new Error('planned input controller did not render')
  return controller
}

function Harness({
  stateRef,
  sourceCommands,
  documentIntelligence,
  onController
}: {
  stateRef: { current: EditorState }
  sourceCommands: DocumentSourceCommands
  documentIntelligence: TylinaApi['documentIntelligence']
  onController(controller: DocumentPlannedInputController): void
}): null {
  onController(
    useDocumentPlannedInput({
      documentIntelligence,
      editorStateRef: stateRef,
      sourceCommands
    })
  )
  return null
}

function sourceRange(offset: number, endOffset = offset) {
  return {
    filePath: '/untitled/main.typ',
    start: { path: '/untitled/main.typ', offset, line: 0, column: offset },
    end: { path: '/untitled/main.typ', offset: endOffset, line: 0, column: endOffset }
  }
}
