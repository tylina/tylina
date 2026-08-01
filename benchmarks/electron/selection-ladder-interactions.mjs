import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { dispatchKey } from './source-interactions.mjs'

export async function verifySelectionLadderInteraction(
  client,
  { expectedRanges }
) {
  const initial = await readSelectionState(client)
  if (
    !initial.range ||
    initial.range.start !== initial.range.end
  ) {
    throw new Error(
      `Selection ladder requires a collapsed caret: ${JSON.stringify(initial)}`
    )
  }

  const observedExpansions = []
  for (let index = 0; index < expectedRanges.length; index += 1) {
    const expected = expectedRanges[index]
    const previousEventCount = await readEventCount(client)
    if (index === 1) {
      await clickSelectionAction(client, 'expandSelection')
    } else {
      await dispatchSelectionLadderShortcut(client, 'expand')
    }
    const observed = await waitForSelectionRange(client, {
      expected,
      previousEventCount,
      sourceRevision: initial.sourceRevision
    })
    observedExpansions.push(observed)
  }

  await movePointerToSelection(client)
  const shortcutTitles = await waitForSelectionShortcutTitles(client)
  const expectedShortcut = process.platform === 'darwin'
    ? { expand: '⌃⌘↑', shrink: '⌃⌘↓' }
    : { expand: 'Ctrl+Alt+Shift+→', shrink: 'Ctrl+Alt+Shift+←' }
  if (
    !shortcutTitles.expand?.includes(expectedShortcut.expand) ||
    !shortcutTitles.shrink?.includes(expectedShortcut.shrink)
  ) {
    throw new Error(
      `Selection ladder shortcut tooltip mismatch: ${JSON.stringify(shortcutTitles)}`
    )
  }

  const shrinkTargets = [
    ...expectedRanges.slice(0, -1).reverse(),
    {
      startOffset: initial.range.start,
      endOffset: initial.range.end
    }
  ]
  const observedShrinks = []
  for (const expected of shrinkTargets) {
    const previousEventCount = await readEventCount(client)
    await dispatchSelectionLadderShortcut(client, 'shrink')
    observedShrinks.push(await waitForSelectionRange(client, {
      expected,
      previousEventCount,
      sourceRevision: initial.sourceRevision,
      requireBoxes: expected.startOffset !== expected.endOffset
    }))
  }

  return {
    initialRange: initial.range,
    expectedRanges,
    observedExpansions,
    observedShrinks,
    shortcutTitles,
    sourceRevision: initial.sourceRevision
  }
}

async function readSelectionState(client) {
  return evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const range = detail?.selectedSourceRange
    return {
      range: range && {
        start: range.start.offset,
        end: range.end.offset
      },
      sourceRevision: detail?.sourceRevision ?? null
    }
  })()`)
}

async function readEventCount(client) {
  return evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.length'
  )
}

async function waitForSelectionRange(
  client,
  {
    expected,
    previousEventCount,
    sourceRevision,
    requireBoxes = true
  }
) {
  return waitForCdpValue(
    client,
    `(() => {
      const events = window.__tylinaBenchmark.events
      const detail = events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      if (
        events.length <= ${previousEventCount} ||
        detail?.sourceRevision !== ${sourceRevision} ||
        range?.start.offset !== ${expected.startOffset} ||
        range?.end.offset !== ${expected.endOffset} ||
        (${requireBoxes} && detail.selectedRenderedSelectionBoxes.length === 0)
      ) {
        return null
      }
      return {
        start: range.start.offset,
        end: range.end.offset,
        boxes: detail.selectedRenderedSelectionBoxes.length,
        sourceRevision: detail.sourceRevision
      }
    })()`,
    {
      timeoutMs: 15_000,
      description:
        `selection ladder range ${expected.startOffset}-${expected.endOffset}`
    }
  )
}

async function dispatchSelectionLadderShortcut(client, action) {
  const expand = action === 'expand'
  const mac = process.platform === 'darwin'
  await dispatchKey(client, {
    key: mac
      ? expand ? 'ArrowUp' : 'ArrowDown'
      : expand ? 'ArrowRight' : 'ArrowLeft',
    code: mac
      ? expand ? 'ArrowUp' : 'ArrowDown'
      : expand ? 'ArrowRight' : 'ArrowLeft',
    windowsVirtualKeyCode: mac
      ? expand ? 38 : 40
      : expand ? 39 : 37,
    modifiers: mac
      ? 2 | 4
      : 1 | 2 | 8
  })
}

async function clickSelectionAction(client, action) {
  await movePointerToSelection(client)
  const rect = await waitForCdpValue(
    client,
    `(() => {
      const element = document.querySelector(
        '[data-selection-action="${action}"]'
      )
      const rect = element?.getBoundingClientRect()
      return rect?.width && rect?.height
        ? {
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2
          }
        : null
    })()`,
    { description: `${action} toolbar button` }
  )
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: rect.x,
    y: rect.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: rect.x,
    y: rect.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

async function movePointerToSelection(client) {
  const point = await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const box = detail?.selectedRenderedSelectionBoxes?.[0]
      const page = detail?.pageMetadata?.find(
        (candidate) => candidate.pageIndex === box?.pageIndex
      )
      const element = box && document.querySelector(
        \`.typstPage[data-page-index="\${box.pageIndex}"]\`
      )
      if (!box || !page || !(element instanceof HTMLElement)) return null
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return null
      return {
        x: rect.left + ((box.x + box.width / 2) / page.pageSize.width) * rect.width,
        y: rect.top + ((box.y + box.height / 2) / page.pageSize.height) * rect.height
      }
    })()`,
    { description: 'rendered selection point' }
  )
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: point.x,
    y: point.y,
    button: 'none',
    buttons: 0
  })
}

async function waitForSelectionShortcutTitles(client) {
  return waitForCdpValue(client, `(() => {
    const expand = document.querySelector(
      '[data-selection-action="expandSelection"]'
    )?.getAttribute('title') ?? null
    const shrink = document.querySelector(
      '[data-selection-action="shrinkSelection"]'
    )?.getAttribute('title') ?? null
    return expand && shrink ? { expand, shrink } : null
  })()`, { description: 'selection ladder shortcut tooltips' })
}
