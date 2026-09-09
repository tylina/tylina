/** Real model must discover the human selection; its prompt does not reveal the selected text. */
export async function verifyLiveSelection({ page, expect, saved, prompt, panel }) {
  const before = await saved()
  const selected = 'Edited by a real model through browser tools.'
  const replacement = 'Selection verified by DeepSeek.'
  const start = before.indexOf(selected)
  expect(start).toBeGreaterThanOrEqual(0)
  expect(before.indexOf(selected, start + 1)).toBe(-1)
  const source = page.getByTestId('monaco-source-editor')
  if (!await source.isVisible()) await page.getByRole('button', { name: 'Split', exact: true }).click()
  await source.click({ position: { x: 100, y: 12 } })
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowUp' : 'Control+Home')
  for (const _ of Array.from(before.slice(0, start))) await page.keyboard.press('ArrowRight')
  for (const _ of selected) await page.keyboard.press('Shift+ArrowRight')
  const commands = new Set()
  const tools = new Set()
  const previousCalls = new Set()
  let firstRequest = true
  const observe = (request) => {
    if (request.url() !== 'https://api.deepseek.com/chat/completions') return
    for (const message of request.postDataJSON().messages ?? []) {
      for (const call of message.tool_calls ?? []) {
        if (previousCalls.has(call.id)) continue
        previousCalls.add(call.id)
        if (firstRequest) continue
        try {
          tools.add(call.function?.name)
          const args = JSON.parse(call.function?.arguments ?? '{}')
          if (typeof args.command === 'string') commands.add(args.command)
        } catch { /* A partially streamed call is not a completed command. */ }
      }
    }
    firstRequest = false
  }
  page.on('request', observe)
  try {
    await prompt.fill('Read my current editor selection using Tylina editor.state. Replace only that selected text with "Selection verified by DeepSeek." using your ordinary edit tool. Preserve every character outside the selection. Validate and save, without exporting or changing other files. Keep your answer short.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Stop', exact: true })).not.toBeVisible({ timeout: 180_000 })
    expect((await panel.getByRole('alert').allTextContents()).filter((text) => text.trim())).toEqual([])
    await expect.poll(saved).toBe(before.slice(0, start) + replacement + before.slice(start + selected.length))
    expect(commands.has('editor.state')).toBe(true)
    expect(tools.has('edit')).toBe(true)
    expect([...commands].some(command => command.startsWith('file.'))).toBe(false)
    await source.click({ position: { x: 100, y: 12 } })
    await page.keyboard.press('ControlOrMeta+Z')
    await expect.poll(saved).toBe(before)
    await page.keyboard.press('ControlOrMeta+Shift+Z')
    await expect.poll(saved).toContain(replacement)
    await page.reload()
    await expect.poll(saved).toBe(before.slice(0, start) + replacement + before.slice(start + selected.length))
    console.log('PASS: real model reads the human selection after Agent focus, edits only its exact range, saves and preserves Undo/Redo and reload.')
  } finally { page.off('request', observe) }
}
