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
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="document-input-bridge"]')
      ?.dataset.composing !== 'true'`,
    {
      timeoutMs: 1_000,
      description: 'the Document input bridge to leave composition'
    }
  )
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

async function dispatchDocumentPaste(client, text) {
  const result = await evaluateCdp(client, `(() => {
    const bridge = document.querySelector('[data-testid="document-input-bridge"]')
    if (!(bridge instanceof HTMLTextAreaElement)) {
      throw new Error('Cannot locate the Document input bridge')
    }
    bridge.focus()
    const clipboardData = new DataTransfer()
    const text = ${JSON.stringify(text)}
    clipboardData.setData('text/plain', text)
    clipboardData.setData('application/x-tylina-typst-source', text)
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
