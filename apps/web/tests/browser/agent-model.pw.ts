import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { startAgentApi } from './fixtures/agent-api'
import { append } from './fixtures/git-ui'

test('browser model transport runs the shared tool loop over CORS and SSE with real WASM validation and explicit image delivery', async ({ page }) => {
  const api = await startAgentApi()
  try {
    await page.addInitScript(() => localStorage.setItem('tylina.locale', 'en'))
    await page.goto('/')
    await expect(page.getByTestId('tylina-root')).toHaveAttribute('data-compile-status', 'success')
    const fixture = fileURLToPath(new URL('./fixtures/model-loop.ts', import.meta.url))
    for (const images of [false, true]) {
      const mode = images ? 'vision' : 'text'
      const pending = page.evaluate(async ({ path, baseUrl, images }) => (await import(`/@fs/${path}`)).verifyModelLoop(baseUrl, images),
        { path: fixture, baseUrl: `${api.baseUrl}${mode}/`, images })
      await append(page, `\nEditing during ${mode} tool calls.\n`)
      const result = await pending
      expect(result.models).toEqual(['fixture-model'])
      expect(result.last).toMatchObject({ role: 'assistant', content: 'The document compiles.' })
      expect(result.states).toEqual(['tylina:running', 'tylina:completed', 'tylina:running', 'tylina:completed'])
      expect(result.deltas).toContain('先编译文档。')
      const requests = api.requests.filter((request) => request.mode === mode)
      expect(requests).toHaveLength(3)
      expect(requests[0].headers.authorization).toBe('Bearer browser-test-key')
      expect(requests[1].body.messages[1].reasoning_content).toBe('先编译文档。')
      expect(JSON.parse(requests[1].body.messages[2].content)).toMatchObject({ valid: true, mainFile: 'main.typ' })
      const last = requests[2].body.messages
      const imageMessages = last.filter((message: { content: unknown }) => Array.isArray(message.content) &&
        message.content.some((part: { image_url?: unknown }) => part.image_url))
      expect(imageMessages.length).toBe(images ? 1 : 0)
      if (images) expect(imageMessages[0].content[1].image_url.url).toMatch(/^data:image\/png;base64,iVBOR/)
      else expect(last.at(-1).content).toContain('model has not seen these images')
    }
    await page.evaluate(async ({ path, baseUrl }) => (await import(`/@fs/${path}`)).verifyModelCancel(baseUrl),
      { path: fixture, baseUrl: `${api.baseUrl}stalled/` })
    await expect.poll(api.cancelled).toBe(true)
    expect(api.preflights()).toBeGreaterThanOrEqual(3)
  } finally { await api.close() }
})
