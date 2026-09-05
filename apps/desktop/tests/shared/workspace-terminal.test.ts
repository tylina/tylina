import { describe, expect, test } from 'vitest'

import {
  chunkTerminalInput,
  normalizeTerminalDimensions,
  normalizeTerminalInput,
  normalizeTerminalSessionId
} from '@tylina/editor-host/workspace-terminal'

describe('workspace terminal IPC values', () => {
  test('normalizes PTY dimensions into a bounded integer range', () => {
    expect(normalizeTerminalDimensions(120.8, 40.2)).toEqual({ cols: 120, rows: 40 })
    expect(normalizeTerminalDimensions(0, 900)).toEqual({ cols: 2, rows: 300 })
    expect(normalizeTerminalDimensions(Number.NaN, 20)).toBeNull()
  })

  test('rejects invalid session ids and oversized renderer input', () => {
    expect(normalizeTerminalSessionId('terminal-id')).toBe('terminal-id')
    expect(normalizeTerminalSessionId('')).toBeNull()
    expect(normalizeTerminalInput('codex\r')).toBe('codex\r')
    expect(normalizeTerminalInput('x'.repeat(64 * 1024 + 1))).toBeNull()
  })

  test('chunks a large paste without dropping or reordering input', () => {
    const input = `${'a'.repeat(64 * 1024 - 1)}😀${'b'.repeat(500)}`
    const chunks = chunkTerminalInput(input)
    expect(chunks).toHaveLength(2)
    expect(chunks.join('')).toBe(input)
    expect(chunks[0]?.endsWith('😀')).toBe(false)
    expect(chunks[1]?.startsWith('😀')).toBe(true)
  })
})
