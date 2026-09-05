import { describe, expect, test } from 'vitest'

import {
  normalizePresenterCommandRequest,
  normalizePresenterDeck
} from '@tylina/editor-host/presenter'

describe('presenter IPC payloads', () => {
  test('accepts a bounded SVG deck with sparse physical-page notes', () => {
    expect(normalizePresenterDeck({
      title: 'Deck',
      locale: 'zh-CN',
      pages: [
        { pageIndex: 0, pageSize: { width: 160, height: 90 }, svg: '<svg />' },
        { pageIndex: 1, pageSize: { width: 160, height: 90 }, svg: '<svg />' }
      ],
      notesByPageIndex: { 1: 'second page note' }
    })).toEqual(expect.objectContaining({
      title: 'Deck',
      locale: 'zh-CN',
      notesByPageIndex: { 1: 'second page note' }
    }))
  })

  test('rejects empty decks and malformed commands', () => {
    expect(normalizePresenterDeck({ title: '', pages: [], notesByPageIndex: {} })).toBeNull()
    expect(normalizePresenterCommandRequest({
      sessionId: 'session',
      command: { kind: 'jump', page: -1 }
    })).toBeNull()
  })
})
