import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'
import { dispatchKey } from './source-interactions.mjs'

const ARROW_LEFT_KEY = {
  key: 'ArrowLeft',
  code: 'ArrowLeft',
  windowsVirtualKeyCode: 37
}
const ARROW_RIGHT_KEY = {
  key: 'ArrowRight',
  code: 'ArrowRight',
  windowsVirtualKeyCode: 39
}

export async function verifySoftWrapCaretOccurrence(
  client,
  {
    source,
    marker,
    workspaceRootPath,
    mainFilePath
  }
) {
  const markerOffset = uniqueSourceOffset(source, marker)
  const aliases = await readSoftWrapAliases(client, {
    source,
    offset: markerOffset,
    workspaceRootPath,
    mainFilePath
  })
  const downstream = aliases.find(
    (position) => position.caretAffinity === 'downstream'
  )
  const upstream = aliases.find(
    (position) => position.caretAffinity === 'upstream'
  )
  if (!downstream || !upstream) {
    throw new Error(
      `Soft-wrap fixture did not expose both caret affinities: ${JSON.stringify(aliases)}`
    )
  }

  await clickPagePoint(client, downstream)
  const clicked = await waitForSingleCaret(client, {
    offset: markerOffset,
    affinity: 'downstream'
  })

  await dispatchKey(client, ARROW_LEFT_KEY)
  await waitForCaretOffsetChange(client, markerOffset)
  await dispatchKey(client, ARROW_RIGHT_KEY)
  const returned = await waitForSingleCaret(client, {
    offset: markerOffset,
    affinity: 'upstream'
  })

  return {
    pageIndex: returned.pageIndex,
    aliasCount: aliases.length,
    clickedAffinity: clicked.caretAffinity,
    returnedAffinity: returned.caretAffinity
  }
}

async function readSoftWrapAliases(
  client,
  {
    source,
    offset,
    workspaceRootPath,
    mainFilePath
  }
) {
  return evaluateCdp(client, `(async () => {
    const api = window.tylina?.documentIntelligence
    const detail = window.__tylinaBenchmark?.events.at(-1)?.detail
    if (!api || !detail) return []
    const mainFilePath = ${JSON.stringify(mainFilePath)}
    const positions = await api.renderedPositionsForSourceOffset({
      workspace: {
        rootPath: ${JSON.stringify(workspaceRootPath)},
        mainFilePath,
        rootAccess: 'filesystem',
        filePaths: [mainFilePath],
        files: {
          [mainFilePath]: {
            path: mainFilePath,
            contents: ${JSON.stringify(source)}
          }
        },
        resources: {},
        sourceRevision: detail.sourceRevision,
        renderGeneration: detail.renderGeneration
      },
      filePath: mainFilePath,
      offset: ${offset}
    })
    const text = positions.filter(
      (position) => position.kind === 'text' && position.occurrenceId !== undefined
    )
    const group = text.find((candidate) => text.some(
      (other) =>
        other !== candidate &&
        other.pageIndex === candidate.pageIndex &&
        other.occurrenceId === candidate.occurrenceId
    ))
    if (!group) return []
    const aliases = text.filter(
      (position) =>
        position.pageIndex === group.pageIndex &&
        position.occurrenceId === group.occurrenceId
    )
    const page = document.querySelector(
      '.typstPage[data-page-index="' + group.pageIndex + '"]'
    )
    page?.scrollIntoView({ block: 'center', inline: 'center' })
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    )
    const metadata = detail.pageMetadata.find(
      (candidate) => candidate.pageIndex === group.pageIndex
    )
    const rect = page?.getBoundingClientRect()
    if (!metadata || !rect?.width || !rect.height) return []
    return aliases.map((position) => ({
      ...position,
      clientX: rect.left + (position.x / metadata.pageSize.width) * rect.width,
      clientY: rect.top +
        ((position.y - position.height / 2) / metadata.pageSize.height) * rect.height
    }))
  })()`)
}

async function clickPagePoint(client, point) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.clientX,
    y: point.clientY,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.clientX,
    y: point.clientY,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

function waitForSingleCaret(client, { offset, affinity }) {
  return waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark?.events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      const positions = detail?.selectedRenderedPositions.filter(
        (position) => position.kind === 'text'
      ) ?? []
      const carets = [...document.querySelectorAll('[data-testid="source-caret"]')]
      const primary = carets.filter((caret) => caret.dataset.primary === 'true')
      if (
        range?.start.offset !== ${offset} ||
        range?.end.offset !== ${offset} ||
        positions.length !== 1 ||
        positions[0].caretAffinity !== ${JSON.stringify(affinity)} ||
        carets.length !== 1 ||
        primary.length !== 1 ||
        primary[0].dataset.mappingPending === 'true'
      ) {
        return null
      }
      return positions[0]
    })()`,
    {
      timeoutMs: 5_000,
      description: `one ${affinity} caret at the soft-wrap boundary`
    }
  )
}

function waitForCaretOffsetChange(client, previousOffset) {
  return waitForCdpValue(
    client,
    `(() => {
      const range = window.__tylinaBenchmark?.events.at(-1)
        ?.detail?.selectedSourceRange
      return range &&
        range.start.offset === range.end.offset &&
        range.start.offset !== ${previousOffset}
        ? range.start.offset
        : null
    })()`,
    { timeoutMs: 3_000, description: 'Left from the soft-wrap boundary' }
  )
}

function uniqueSourceOffset(source, marker) {
  const offset = source.indexOf(marker)
  if (offset < 0 || source.indexOf(marker, offset + marker.length) >= 0) {
    throw new Error(`Caret occurrence fixture must contain one ${marker}`)
  }
  return offset
}
