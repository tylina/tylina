import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import {
  dispatchKey,
  measureSourceDraft,
  measureSourceEdit
} from './source-interactions.mjs'

const BACKSPACE_KEY = {
  key: 'Backspace',
  code: 'Backspace',
  windowsVirtualKeyCode: 8
}
const ENTER_KEY = {
  key: 'Enter',
  code: 'Enter',
  windowsVirtualKeyCode: 13
}
const UNDO_KEY = {
  key: 'z',
  code: 'KeyZ',
  windowsVirtualKeyCode: 90,
  modifiers: process.platform === 'darwin' ? 4 : 2
}

export const ELECTRON_PASTE_TEXT = '粘贴'
export const ELECTRON_IME_TEXT = '中'

export async function measureDocumentPaste(
  client,
  text = ELECTRON_PASTE_TEXT
) {
  const edit = await measureSourceEdit(
    client,
    () => dispatchDocumentPaste(client, text),
    {
      expectedSelectionDelta: { start: 0, end: text.length },
      traceLabel: 'paste'
    }
  )
  return { edit, text }
}

export async function restoreDocumentAfterPaste(client) {
  await measureSourceEdit(
    client,
    () => dispatchKey(client, BACKSPACE_KEY),
    {
      expectedSelectionDelta: { start: 0, end: 0 }
    }
  )
}

export async function measureDocumentImeComposition(
  client,
  text = ELECTRON_IME_TEXT
) {
  await resetImeEventTrace(client)
  const draft = await measureSourceDraft(
    client,
    () => client.send('Input.imeSetComposition', {
      text,
      selectionStart: text.length,
      selectionEnd: text.length
    }),
    {
      expectedCaretDelta: text.length,
      traceLabel: 'ime-preedit'
    }
  )
  const commit = await measureSourceEdit(
    client,
    () => client.send('Input.insertText', { text }),
    {
      expectedCaretDelta: 0,
      traceLabel: 'ime-commit'
    }
  )
  assertImeTransition(draft, commit)
  try {
    await waitForCdpValue(
      client,
      `document.querySelector('[data-testid="document-input-bridge"]')
        ?.dataset.composing !== 'true'`,
      {
        timeoutMs: 1_000,
        description: 'the Document input bridge to leave composition'
      }
    )
  } catch (error) {
    const trace = await readImeEventTrace(client)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; ` +
      `IME event trace=${JSON.stringify(trace)}`
    )
  }
  return { draft, commit, text }
}

export async function restoreDocumentAfterIme(
  client,
  text = ELECTRON_IME_TEXT
) {
  await measureSourceEdit(
    client,
    () => dispatchKey(client, BACKSPACE_KEY),
    {
      expectedCaretDelta: -text.length
    }
  )
}

export async function verifyConsecutiveDocumentParagraphs(
  client,
  {
    source,
    readPersistedSource
  }
) {
  const first = await measureSourceEdit(
    client,
    () => dispatchKey(client, ENTER_KEY),
    {
      expectedCaretDelta: 2,
      expectedRevisionDelta: 2,
      traceLabel: 'consecutive-enter-first'
    }
  )
  const second = await measureSourceEdit(
    client,
    () => dispatchKey(client, ENTER_KEY),
    {
      expectedCaretDelta: 2,
      expectedRevisionDelta: 2,
      traceLabel: 'consecutive-enter-second'
    }
  )
  const insertionOffset = first.baseSelectionStartOffset
  const expectedSources = {
    inserted:
      source.slice(0, insertionOffset) +
      '\n\n\n\n' +
      source.slice(insertionOffset),
    deleted:
      source.slice(0, insertionOffset) +
      '\n\n' +
      source.slice(insertionOffset),
    restored:
      source.slice(0, insertionOffset) +
      '\n\n\n\n' +
      source.slice(insertionOffset),
    original: source
  }
  const insertedSource = await waitForPersistedSource(
    readPersistedSource,
    expectedSources.inserted,
    'two consecutive paragraph slots'
  )

  const deletion = await measureSourceEdit(
    client,
    () => dispatchKey(client, BACKSPACE_KEY),
    {
      expectedCaretDelta: -2,
      traceLabel: 'consecutive-enter-delete'
    }
  )
  const deletedSource = await waitForPersistedSource(
    readPersistedSource,
    expectedSources.deleted,
    'Backspace to remove one paragraph slot'
  )

  const restoreDeletion = await measureSourceEdit(
    client,
    () => dispatchKey(client, UNDO_KEY),
    {
      expectedCaretDelta: 2,
      traceLabel: 'consecutive-enter-restore'
    }
  )
  const restoredSource = await waitForPersistedSource(
    readPersistedSource,
    expectedSources.restored,
    'Undo to restore the deleted paragraph slot'
  )

  const undoSecond = await measureSourceEdit(
    client,
    () => dispatchKey(client, UNDO_KEY),
    {
      expectedCaretDelta: -2,
      traceLabel: 'consecutive-enter-undo-second'
    }
  )
  const undoFirst = await measureSourceEdit(
    client,
    () => dispatchKey(client, UNDO_KEY),
    {
      expectedCaretDelta: -2,
      traceLabel: 'consecutive-enter-undo-first'
    }
  )
  const originalSource = await waitForPersistedSource(
    readPersistedSource,
    expectedSources.original,
    'two paragraph Undo operations'
  )

  const result = {
    first,
    second,
    deletion,
    restoreDeletion,
    undoSecond,
    undoFirst,
    persistedSources: [
      insertedSource,
      deletedSource,
      restoredSource,
      originalSource
    ],
    expectedSources
  }
  assertConsecutiveParagraphTransitions(result)
  return {
    firstCaretOffset: first.finalSelectionStartOffset,
    secondCaretOffset: second.finalSelectionStartOffset,
    deletedCaretOffset: deletion.finalSelectionStartOffset,
    restoredCaretOffset: restoreDeletion.finalSelectionStartOffset,
    finalCaretOffset: undoFirst.finalSelectionStartOffset,
    renderedPositionCounts: [
      first,
      second,
      deletion,
      restoreDeletion,
      undoSecond,
      undoFirst
    ].map((sample) => sample.renderedPositionCount)
  }
}

export function assertConsecutiveParagraphTransitions({
  first,
  second,
  deletion,
  restoreDeletion,
  undoSecond,
  undoFirst,
  persistedSources,
  expectedSources
}) {
  const transitions = [
    ['first Enter', first, 2],
    ['second Enter', second, 2],
    ['Backspace', deletion, -2],
    ['Backspace Undo', restoreDeletion, 2],
    ['second Enter Undo', undoSecond, -2],
    ['first Enter Undo', undoFirst, -2]
  ]
  for (const [label, sample, expectedDelta] of transitions) {
    if (
      sample.baseSelectionStartOffset !== sample.baseSelectionEndOffset ||
      sample.finalSelectionStartOffset !== sample.finalSelectionEndOffset ||
      sample.finalSelectionStartOffset !==
        sample.baseSelectionStartOffset + expectedDelta
    ) {
      throw new Error(`${label} did not preserve the exact collapsed caret transition`)
    }
    if (sample.renderedPositionCount < 1) {
      throw new Error(`${label} did not retain rendered caret feedback`)
    }
  }
  const canonicalRevisionTransitions = [
    ['first Enter', first, 2],
    ['second Enter', second, 2],
    ['Backspace', deletion, 1],
    ['Backspace Undo', restoreDeletion, 1],
    ['second Enter Undo', undoSecond, 1],
    ['first Enter Undo', undoFirst, 1]
  ]
  for (const [label, sample, expectedRevisionDelta] of canonicalRevisionTransitions) {
    const actualRevisionDelta = sample.finalRevision - sample.baseRevision
    if (
      actualRevisionDelta !== expectedRevisionDelta ||
      sample.observedSourceRevisions !== expectedRevisionDelta
    ) {
      throw new Error(
        expectedRevisionDelta === 2
          ? `${label} must publish the safe pending and final source as two canonical revisions`
          : `${label} must publish exactly one canonical revision`
      )
    }
  }
  if (persistedSources.some((persistedSource) => persistedSource.includes('\u00A0'))) {
    throw new Error('A preview-only placeholder anchor entered canonical source')
  }
  const expectedSequence = [
    expectedSources.inserted,
    expectedSources.deleted,
    expectedSources.restored,
    expectedSources.original
  ]
  if (
    persistedSources.length !== expectedSequence.length ||
    persistedSources.some((persistedSource, index) =>
      persistedSource !== expectedSequence[index]
    )
  ) {
    throw new Error('Consecutive paragraph edits did not persist the exact source sequence')
  }
}

export function assertImeTransition(draft, commit) {
  if (commit.baseRevision !== draft.baseRevision) {
    throw new Error(
      `IME preedit changed canonical revision ${draft.baseRevision} to ` +
      `${commit.baseRevision}`
    )
  }
  if (
    commit.baseSelectionStartOffset !== draft.finalSelectionStartOffset ||
    commit.baseSelectionEndOffset !== draft.finalSelectionEndOffset
  ) {
    throw new Error(
      'IME commit did not start from the rendered preedit selection'
    )
  }
}

export async function waitForPersistedSource(
  readPersistedSource,
  expectedSource,
  description
) {
  const deadline = Date.now() + 5_000
  let source = null
  while (Date.now() < deadline) {
    source = await readPersistedSource()
    if (source === expectedSource) return source
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(
    `Timed out waiting for ${description}; expected ${expectedSource.length} ` +
    `characters, received ${source?.length ?? 'no source'}`
  )
}

export async function dispatchDocumentPaste(
  client,
  text,
  { typstSource } = {}
) {
  const result = await evaluateCdp(client, `(() => {
    const bridge = document.querySelector('[data-testid="document-input-bridge"]')
    if (!(bridge instanceof HTMLTextAreaElement)) {
      throw new Error('Cannot locate the Document input bridge')
    }
    bridge.focus()
    const clipboardData = new DataTransfer()
    const text = ${JSON.stringify(text)}
    clipboardData.setData('text/plain', text)
    const typstSource = ${JSON.stringify(typstSource ?? null)}
    if (typstSource !== null) {
      clipboardData.setData('application/x-tylina-typst-source', typstSource)
    }
    const event = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData
    })
    const dispatchReturned = bridge.dispatchEvent(event)
    return {
      defaultPrevented: event.defaultPrevented,
      dispatchReturned
    }
  })()`)
  if (!result.defaultPrevented || result.dispatchReturned) {
    throw new Error('The Document paste event was not accepted by the editor')
  }
}

async function resetImeEventTrace(client) {
  await evaluateCdp(client, `(() => {
    const state = window.__tylinaBenchmarkImeTrace ??= {
      events: [],
      installed: false
    }
    state.events.length = 0
    if (state.installed) return
    state.installed = true
    for (const type of ['compositionstart', 'compositionupdate', 'compositionend', 'beforeinput', 'input']) {
      document.addEventListener(type, (event) => {
        const target = event.target
        if (!(target instanceof HTMLTextAreaElement) ||
          target.dataset.testid !== 'document-input-bridge') return
        state.events.push({
          type,
          data: typeof event.data === 'string' ? event.data : null,
          inputType: typeof event.inputType === 'string' ? event.inputType : null,
          isComposing: event.isComposing === true,
          bridgeComposing: target.dataset.composing ?? null,
          value: target.value
        })
      }, true)
    }
  })()`)
}

async function readImeEventTrace(client) {
  return evaluateCdp(client, `(() => {
    const bridge = document.querySelector('[data-testid="document-input-bridge"]')
    return {
      events: window.__tylinaBenchmarkImeTrace?.events ?? [],
      bridgeComposing: bridge?.dataset.composing ?? null,
      bridgeValue: bridge instanceof HTMLTextAreaElement ? bridge.value : null,
      bridgeFocused: document.activeElement === bridge
    }
  })()`)
}
