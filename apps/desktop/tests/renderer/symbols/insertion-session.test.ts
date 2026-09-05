import { describe, expect, test } from 'vitest'

import {
  advanceSymbolInsertionSession,
  isCurrentSymbolInsertionSession,
  type SymbolInsertionSession
} from '../../../../../packages/editor/src/symbols/insertion-session'

const session: SymbolInsertionSession = {
  activeSurface: 'document',
  rootPath: '/project',
  sourceRevision: 4,
  target: {
    filePath: '/project/main.typ',
    startOffset: 7,
    endOffset: 10
  }
}

describe('symbol insertion session', () => {
  test('advances repeated insertion to the resulting caret and revision', () => {
    const next = advanceSymbolInsertionSession({
      session,
      sourceRevision: 5,
      insertionText: '#sym.alpha;'
    })

    expect(next).toEqual({
      ...session,
      sourceRevision: 5,
      target: {
        filePath: '/project/main.typ',
        startOffset: 18,
        endOffset: 18
      }
    })
    expect(isCurrentSymbolInsertionSession(next, {
      rootPath: '/project',
      revision: 5
    })).toBe(true)
  })

  test('rejects sessions after unrelated source or workspace changes', () => {
    expect(isCurrentSymbolInsertionSession(session, {
      rootPath: '/project',
      revision: 5
    })).toBe(false)
    expect(isCurrentSymbolInsertionSession(session, {
      rootPath: '/other',
      revision: 4
    })).toBe(false)
  })
})
