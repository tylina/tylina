import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { evaluateCdp, waitForCdpValue } from '../../../../benchmarks/electron/cdp-client.mjs'

/** Actual disk refresh, canonical model admission and native document Undo share one line-ending policy. */
export async function verifyMixedLineEndings(client, file) {
  const mixed = '\ufeff= Native mixed endings\r\n\n中文.\rNative text.\n'
  const canonical = '\ufeff= Native mixed endings\r\n\r\n中文.\r\nNative text.\r\n'
  const waitBytes = async (expected) => {
    const deadline = Date.now() + 15_000
    let actual = null
    while (Date.now() < deadline) {
      actual = await readFile(file, 'utf8').catch((error) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (actual !== null && (expected === undefined || actual === expected)) return actual
      await delay(30)
    }
    assert.equal(actual, expected)
  }
  const before = await waitBytes()
  const settled = () => waitForCdpValue(client, `(() => {
    const root = document.querySelector('[data-testid="tylina-root"]')
    return root?.dataset.compileStatus === 'success' && !document.querySelector('[data-testid="external-edit-transition"]')
  })()`, { timeoutMs: 20_000, description: 'native compilation and external edit completion' })
  for (let index = 0; index < 2; index++) {
    await writeFile(file, mixed)
    await waitBytes(canonical)
    await settled()
  }
  const history = async (redo = false) => {
    await waitForCdpValue(client, `(() => {
      const input = document.querySelector('[data-testid="document-input-bridge"]')
      input?.focus(); return Boolean(input && document.activeElement === input)
    })()`, { timeoutMs: 5_000, description: 'document input focus for native source history' })
    const modifiers = (process.platform === 'darwin' ? 4 : 2) | (redo ? 8 : 0)
    for (const type of ['keyDown', 'keyUp']) await client.send('Input.dispatchKeyEvent', {
      type, key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers
    })
  }
  await history(); await waitBytes(before); await settled()
  await history(true); await waitBytes(canonical); await settled()
  await history(); await waitBytes(before); await settled()
  assert.equal(await evaluateCdp(client, `document.querySelector('.workspaceSaveNotice')?.dataset.kind ?? null`), null)
  console.log('PASS Electron: mixed external line endings, equivalent refresh, exact Undo/Redo and continued document focus')
  return { canonicalBytes: Buffer.byteLength(canonical), equivalentRefreshKeptHistory: true }
}
