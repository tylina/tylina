import { basename } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

import {
  createImageInsertCommandFromBytes,
  readLocalImageInsertCommand
} from '../../../src/main/application/image-insertion'
import { normalizeInsertImageCommand } from '@tylina/editor-host/editor-commands'

describe('application image insertion', () => {
  test('serializes native clipboard PNG bytes for the renderer command', () => {
    expect(createImageInsertCommandFromBytes({
      contents: new Uint8Array([1, 2, 3]),
      mimeType: 'image/png',
      suggestedName: 'image.png'
    })).toEqual({
      kind: 'insert',
      contentsBase64: 'AQID',
      mimeType: 'image/png',
      suggestedName: 'image.png'
    })
  })

  test('reads a supported local image without exposing arbitrary file access', async () => {
    const readFile = vi.fn(async () => new Uint8Array([4, 5, 6]))
    const path = '/workspace/diagram.svg'

    await expect(readLocalImageInsertCommand({ path, readFile })).resolves.toEqual({
      kind: 'insert',
      contentsBase64: 'BAUG',
      mimeType: 'image/svg+xml',
      suggestedName: basename(path)
    })
    expect(readFile).toHaveBeenCalledWith(path)
  })

  test('reports empty clipboard and unsupported local files as explicit commands', async () => {
    expect(createImageInsertCommandFromBytes({
      contents: new Uint8Array(),
      mimeType: 'image/png',
      suggestedName: 'image.png',
      emptyReason: 'empty-clipboard'
    })).toEqual({ kind: 'error', reason: 'empty-clipboard' })

    await expect(readLocalImageInsertCommand({
      path: '/workspace/image.tiff',
      readFile: vi.fn()
    })).resolves.toEqual({ kind: 'error', reason: 'unsupported-type' })
  })

  test('rejects malformed image commands at the preload boundary', () => {
    expect(normalizeInsertImageCommand({
      kind: 'insert',
      mimeType: 'text/plain',
      contentsBase64: 'AQID'
    })).toBeNull()
    expect(normalizeInsertImageCommand({
      kind: 'error',
      reason: 'arbitrary-error'
    })).toBeNull()
  })
})
