import { expect, test, vi } from 'vitest'

import { createSkillResourceReader } from '../src/skills'

test('cancelling a slow Skill read does not wait for a non-cooperative backing store', async () => {
  let observedSignal: AbortSignal | undefined
  const read = vi.fn((_path: string, _limit: number, signal?: AbortSignal) => {
    observedSignal = signal
    return new Promise<Uint8Array<ArrayBuffer>>(() => undefined)
  })
  const resource = createSkillResourceReader({ read })
  const controller = new AbortController()
  const pending = resource({ path: 'typst-music/SKILL.md' }, controller.signal)

  controller.abort(new Error('Stopped by the user'))

  await expect(pending).rejects.toThrow('Stopped by the user')
  expect(observedSignal).toBe(controller.signal)
})
