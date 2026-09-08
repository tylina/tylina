import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { measureWorkerIsolates } from './isolate-memory.mjs'
const { chromium, expect } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@playwright/test')

test('real Chromium Worker measurements include retained ArrayBuffer backing storage', async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    const cdp = await browser.newBrowserCDPSession()
    assert.deepEqual(await measureWorkerIsolates(cdp), [])
    await page.evaluate(async () => {
      const url = URL.createObjectURL(new Blob(['self.buffer = new Uint8Array(8 * 1024 * 1024); self.buffer.fill(42); postMessage("ready")'], { type: 'text/javascript' }))
      window.worker = new Worker(url)
      await new Promise(resolve => { window.worker.onmessage = resolve })
      URL.revokeObjectURL(url)
    })
    const samples = await measureWorkerIsolates(cdp)
    assert.equal(samples.length, 1)
    assert.ok(samples[0].heapUsedBytes > 0)
    assert.ok(samples[0].backingStorageBytes >= 8 * 1024 * 1024)
    await page.evaluate(() => window.worker.terminate())
    await expect.poll(async () => (await cdp.send('Target.getTargets')).targetInfos.filter(t => t.type === 'worker').length).toBe(0)
    assert.deepEqual(await measureWorkerIsolates(cdp), [])
  } finally { await browser.close() }
})
