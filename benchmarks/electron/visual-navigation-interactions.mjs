import { waitForCdpValue } from './cdp-client.mjs'
import { focusFixtureEditTarget } from './edit-target.mjs'
import { dispatchKey } from './source-interactions.mjs'

const ARROW_DOWN_KEY = {
  key: 'ArrowDown',
  code: 'ArrowDown',
  windowsVirtualKeyCode: 40
}
const ARROW_UP_KEY = {
  key: 'ArrowUp',
  code: 'ArrowUp',
  windowsVirtualKeyCode: 38
}

export async function verifyMultilineParagraphVisualNavigation(
  client,
  {
    source,
    marker,
    workspaceRootPath,
    mainFilePath
  }
) {
  const markerOffset = uniqueSourceOffset(source, marker)
  await focusFixtureEditTarget(client, {
    markerOffset,
    markerLength: marker.length,
    workspaceRootPath,
    mainFilePath,
    source
  })
  const origin = await readSettledCaret(client)

  await dispatchKey(client, ARROW_DOWN_KEY)
  const down = await waitForMovedCaret(client, {
    eventCount: origin.eventCount,
    previousOffset: origin.offset,
    direction: 'down'
  })
  assertVisualMove('ArrowDown', origin, down, 1)
  if (down.line <= origin.line + 1) {
    throw new Error(
      `ArrowDown followed physical source lines instead of the rendered row: ` +
      `${JSON.stringify({ origin, down })}`
    )
  }

  await dispatchKey(client, ARROW_UP_KEY)
  const up = await waitForMovedCaret(client, {
    eventCount: down.eventCount,
    previousOffset: down.offset,
    direction: 'up'
  })
  assertVisualMove('ArrowUp', down, up, -1)
  if (up.offset !== origin.offset) {
    throw new Error(
      `ArrowDown then ArrowUp did not restore the visual column: ` +
      `${JSON.stringify({ origin, down, up })}`
    )
  }

  return {
    originOffset: origin.offset,
    downOffset: down.offset,
    sourceLinesSkipped: down.line - origin.line,
    restoredOffset: up.offset
  }
}

function uniqueSourceOffset(source, marker) {
  const offset = source.indexOf(marker)
  if (offset < 0 || source.indexOf(marker, offset + marker.length) >= 0) {
    throw new Error(`Visual-navigation fixture must contain one ${marker}`)
  }
  return offset
}

function readSettledCaret(client) {
  return waitForCdpValue(
    client,
    `(() => {
      const events = window.__tylinaBenchmark.events
      const detail = events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      const position = detail?.selectedRenderedPositions.find(
        (candidate) => candidate.kind === 'text'
      ) ?? detail?.selectedRenderedPositions[0]
      const bridge = document.querySelector(
        '[data-testid="document-input-bridge"]'
      )
      const caret = document.querySelector(
        '[data-testid="source-caret"][data-primary="true"]'
      )
      if (
        !range ||
        range.start.offset !== range.end.offset ||
        !position ||
        !(bridge instanceof HTMLTextAreaElement) ||
        document.activeElement !== bridge ||
        !(caret instanceof HTMLElement) ||
        caret.dataset.mappingPending === 'true'
      ) {
        return null
      }
      return {
        eventCount: events.length,
        offset: range.start.offset,
        line: range.start.line,
        sourceRevision: detail.sourceRevision,
        pageIndex: position.pageIndex,
        x: position.x,
        y: position.y
      }
    })()`,
    {
      timeoutMs: 5_000,
      description: 'the settled multiline-paragraph Document caret'
    }
  )
}

function waitForMovedCaret(
  client,
  {
    eventCount,
    previousOffset,
    direction
  }
) {
  return waitForCdpValue(
    client,
    `(() => {
      const events = window.__tylinaBenchmark.events
      for (let index = ${eventCount}; index < events.length; index += 1) {
        const detail = events[index]?.detail
        const range = detail?.selectedSourceRange
        const position = detail?.selectedRenderedPositions.find(
          (candidate) => candidate.kind === 'text'
        ) ?? detail?.selectedRenderedPositions[0]
        if (
          range &&
          range.start.offset === range.end.offset &&
          range.start.offset !== ${previousOffset} &&
          position
        ) {
          return {
            eventCount: index + 1,
            offset: range.start.offset,
            line: range.start.line,
            sourceRevision: detail.sourceRevision,
            pageIndex: position.pageIndex,
            x: position.x,
            y: position.y,
            compileStatus: detail.compileStatus,
            sourceLensOpen: Boolean(
              document.querySelector('[data-testid="source-lens"]')
            )
          }
        }
      }
      return null
    })()`,
    {
      timeoutMs: 5_000,
      description: `${direction} visual movement in a multiline source paragraph`
    }
  )
}

function assertVisualMove(label, from, to, direction) {
  const movedVisually = direction > 0
    ? to.pageIndex > from.pageIndex ||
      (to.pageIndex === from.pageIndex && to.y > from.y)
    : to.pageIndex < from.pageIndex ||
      (to.pageIndex === from.pageIndex && to.y < from.y)
  if (
    !movedVisually ||
    to.sourceRevision !== from.sourceRevision ||
    to.compileStatus === 'error' ||
    to.sourceLensOpen
  ) {
    throw new Error(
      `${label} did not preserve a collapsed, rendered Document caret: ` +
      `${JSON.stringify({ from, to })}`
    )
  }
}
