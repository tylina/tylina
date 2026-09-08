import { describe, expect, it, vi } from 'vitest'
import { decodedBase64ByteLength, decodeBase64, encodeBase64 } from '../../../../../packages/editor-host/src/base64'

describe('resource byte accounting without decoded allocations', () => {
  it('matches the existing decoder for padded, unpadded and whitespace transport', () => {
    for (let size = 0; size < 130; size++) {
      const encoded = encodeBase64(Uint8Array.from({ length: size }, (_, index) => index % 256))
      for (const value of [encoded, encoded.replace(/=+$/u, ''), ` \t${encoded}\r\n\f`]) {
        expect(decodedBase64ByteLength(value)).toBe(decodeBase64(value).length)
      }
    }
  })
  it('rejects malformed inputs and preserves the decoder byte budget', () => {
    for (const value of ['A', 'A===', 'AA=', 'A=AA', '=AAA', 'AAAA=', '====', 'AA-_', 'AA\u00a0', '☃']) {
      expect(() => decodeBase64(value)).toThrow()
      expect(() => decodedBase64ByteLength(value)).toThrow()
    }
    expect(decodedBase64ByteLength('AAAA', 3)).toBe(3)
    expect(() => decodedBase64ByteLength('AAAA', 2)).toThrow('byte limit')
    expect(() => decodedBase64ByteLength('    ', 0)).toThrow('byte limit')
    expect(decodedBase64ByteLength('', 0)).toBe(0)
  })
  it('counts a large resource without invoking the binary decoder', () => {
    const value = 'AAAA'.repeat(1024 * 1024)
    const decoder = vi.spyOn(globalThis, 'atob').mockImplementation(() => { throw new Error('Unexpected allocation') })
    try { expect(decodedBase64ByteLength(value)).toBe(3 * 1024 * 1024) }
    finally { decoder.mockRestore() }
  })
})
