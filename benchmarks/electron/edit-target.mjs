import {
  delay,
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'

export async function focusFixtureEditTarget(
  client,
  {
    markerOffset,
    markerLength,
    workspaceRootPath,
    mainFilePath,
    source
  }
) {
  const observedRanges = []
  const mappedCandidates = await readMappedMarkerCandidates(client, {
    markerOffset,
    markerLength,
    workspaceRootPath,
    mainFilePath,
    source
  })
  for (const candidate of mappedCandidates) {
    if (await focusCandidate(client, candidate, {
      markerOffset,
      markerLength,
      observedRanges
    })) {
      await waitForStableCompile(client)
      return candidate
    }
  }

  const pageRect = await evaluateCdp(client, `(() => {
    const rect = document
      .querySelector('.typst-page-inner[data-page-number="0"]')
      ?.getBoundingClientRect()
    return rect && {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height
    }
  })()`)
  if (!pageRect?.width || !pageRect?.height) {
    throw new Error('Cannot locate the first rendered page')
  }

  const xRatios = [0.5, 0.35, 0.65, 0.2, 0.8]
  const yRatios = [
    0.04,
    0.07,
    0.1,
    0.14,
    0.18,
    0.25,
    0.32,
    0.4,
    0.48,
    0.58,
    0.7,
    0.82,
    0.92
  ]
  let nearestCandidate = null
  for (const yRatio of yRatios) {
    for (const xRatio of xRatios) {
      const candidate = {
        x: pageRect.left + pageRect.width * xRatio,
        y: pageRect.top + pageRect.height * yRatio
      }
      const range = await clickAndReadRange(client, candidate)
      if (!range) continue
      observedRanges.push([range.start, range.end])
      const distance = distanceFromMarker(range, markerOffset, markerLength)
      if (!nearestCandidate || distance < nearestCandidate.distance) {
        nearestCandidate = { ...candidate, range, distance }
      }
      if (distance === 0 && await collapseCaretIntoMarker(
        client,
        range,
        markerOffset,
        markerLength
      )) {
        await waitForStableCompile(client)
        return candidate
      }
    }
  }

  if (nearestCandidate) {
    const range = await clickAndReadRange(client, nearestCandidate)
    if (
      range &&
      await collapseCaretIntoMarker(client, range, markerOffset, markerLength)
    ) {
      await waitForStableCompile(client)
      return nearestCandidate
    }
  }

  throw new Error(
    `Could not focus benchmark marker at ${markerOffset}; ` +
    `observed source ranges: ${JSON.stringify(observedRanges)}`
  )
}

export async function focusCurrentDocumentEditTarget(client) {
  await waitForCdpValue(
    client,
    `(() => {
      const bridge = document.querySelector(
        '[data-testid="document-input-bridge"]'
      )
      if (!(bridge instanceof HTMLTextAreaElement)) return false
      bridge.focus()
      return document.activeElement === bridge
    })()`,
    {
      timeoutMs: 3_000,
      description: 'the current Document edit target focus'
    }
  )
}

export async function resolveFixtureEditTargetPoint(client, options) {
  const candidates = await readMappedMarkerCandidates(client, options)
  if (candidates.length === 0) {
    throw new Error(
      `Cannot map benchmark marker at ${options.markerOffset} to the Document`
    )
  }
  return candidates[0]
}

export async function verifyCompileInputVariant(client, expectedVariant) {
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return (
        detail?.compileStatus === 'success' &&
        detail.compileInputVariant === ${JSON.stringify(expectedVariant)} &&
        detail.previewSourceRevision ===
          detail.sourceRevision +
            (detail.compileInputVariant === 'canonical' ? 0 : 1)
      )
    })()`,
    {
      timeoutMs: 15_000,
      description: `${expectedVariant} compile input`
    }
  )
}

async function clickAndReadRange(client, point) {
  const previousEventCount = await evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.length'
  )
  await dispatchClick(client, point.x, point.y)
  await delay(45)
  const range = await evaluateCdp(client, `(() => {
    const events = window.__tylinaBenchmark.events
    const range = events.at(-1)?.detail?.selectedSourceRange
    return range && {
      eventCount: events.length,
      start: range.start.offset,
      end: range.end.offset
    }
  })()`)
  return range?.eventCount > previousEventCount ? range : null
}

async function focusCandidate(
  client,
  candidate,
  {
    markerOffset,
    markerLength,
    observedRanges
  }
) {
  const range = await clickAndReadRange(client, candidate)
  if (!range) return false
  observedRanges.push([range.start, range.end])
  return distanceFromMarker(range, markerOffset, markerLength) === 0 &&
    collapseCaretIntoMarker(client, range, markerOffset, markerLength)
}

async function readMappedMarkerCandidates(
  client,
  {
    markerOffset,
    markerLength,
    workspaceRootPath,
    mainFilePath,
    source
  }
) {
  const offsets = fixtureMarkerProbeOffsets(markerOffset, markerLength)
  return evaluateCdp(client, `(async () => {
    const api = window.tylina?.documentIntelligence
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    if (!api || !detail) return []
    const mainFilePath = ${JSON.stringify(mainFilePath)}
    const workspace = {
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
    }
    const mappedBoxes = []
    const mappedPositions = []
    for (const offset of ${JSON.stringify(offsets)}) {
      const [boxes, positions] = await Promise.all([
        api.renderedSelectionBoxesForSourceRange({
          workspace,
          filePath: mainFilePath,
          startOffset: offset,
          endOffset: Math.min(offset + 1, ${source.length})
        }),
        api.renderedPositionsForSourceOffset({
          workspace,
          filePath: mainFilePath,
          offset
        })
      ])
      for (const box of boxes) {
        mappedBoxes.push(box)
      }
      for (const position of positions) {
        mappedPositions.push(position)
      }
    }
    const pointForPosition = (position) => {
      const page = detail.pageMetadata.find(
        (candidate) => candidate.pageIndex === position.pageIndex
      )
      const element = document.querySelector(
        \`.typstPage[data-page-index="\${position.pageIndex}"]\`
      )
      if (!page || !element) return null
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return null
      return {
        x: rect.left + (position.x / page.pageSize.width) * rect.width,
        y: rect.top +
          ((position.y - position.height / 2) / page.pageSize.height) *
            rect.height,
        pageIndex: position.pageIndex,
        pagePoint: {
          x: position.x,
          y: position.y - position.height / 2
        }
      }
    }
    const pointForBox = (box) => {
      const page = detail.pageMetadata.find(
        (candidate) => candidate.pageIndex === box.pageIndex
      )
      const element = document.querySelector(
        \`.typstPage[data-page-index="\${box.pageIndex}"]\`
      )
      if (!page || !element) return null
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return null
      return {
        x: rect.left + ((box.x + box.width * 0.5) / page.pageSize.width) * rect.width,
        y: rect.top + ((box.y - box.height / 2) / page.pageSize.height) * rect.height,
        pageIndex: box.pageIndex,
        pagePoint: {
          x: box.x + box.width * 0.5,
          y: box.y - box.height / 2
        }
      }
    }
    const mapped = [
      ...mappedBoxes.map(pointForBox),
      ...mappedPositions.map(pointForPosition)
    ].filter(Boolean)
    const initial = mapped
    const surface = document.querySelector('[data-testid="document-preview"]')
    if (initial.length > 0 && surface instanceof HTMLElement) {
      const surfaceRect = surface.getBoundingClientRect()
      surface.scrollTop +=
        initial[0].y - (surfaceRect.top + surface.clientHeight / 2)
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
    }
    return [
      ...mappedBoxes.map(pointForBox),
      ...mappedPositions.map(pointForPosition)
    ].filter(Boolean)
  })()`)
}

async function collapseCaretIntoMarker(
  client,
  initialRange,
  markerOffset,
  markerLength
) {
  const firstSelectableOffset = firstSelectableFixtureMarkerOffset(
    markerOffset,
    markerLength
  )
  let range = initialRange
  if (range.start !== range.end) {
    await dispatchArrow(
      client,
      selectionCollapseDirection(range, firstSelectableOffset)
    )
    range = await readLatestRange(client)
  }

  const visitedOffsets = new Set()
  for (let step = 0; step < 64 && range; step += 1) {
    if (
      range.start === range.end &&
      range.start === firstSelectableOffset
    ) {
      return true
    }
    if (range.start !== range.end || visitedOffsets.has(range.start)) {
      return false
    }
    visitedOffsets.add(range.start)
    const direction = range.start < firstSelectableOffset ? 'ArrowRight' : 'ArrowLeft'
    const previousEventCount = range.eventCount
    await dispatchArrow(client, direction)
    range = await waitForCdpValue(
      client,
      `(() => {
        const events = window.__tylinaBenchmark.events
        for (let index = ${previousEventCount}; index < events.length; index += 1) {
          const nextRange = events[index]?.detail?.selectedSourceRange
          if (
            nextRange &&
            (
              nextRange.start.offset !== ${range.start} ||
              nextRange.end.offset !== ${range.end}
            )
          ) {
            return {
              eventCount: index + 1,
              start: nextRange.start.offset,
              end: nextRange.end.offset
            }
          }
        }
        return null
      })()`,
      {
        timeoutMs: 1_000,
        description: 'changed Document caret range toward the benchmark marker'
      }
    ).catch(() => undefined)
  }
  return false
}

export function firstSelectableFixtureMarkerOffset(markerOffset, markerLength) {
  if (!Number.isInteger(markerOffset) || markerOffset < 0) {
    throw new Error('Fixture marker offset must be a non-negative integer')
  }
  if (!Number.isInteger(markerLength) || markerLength < 1) {
    throw new Error('Fixture edit marker must contain at least one UTF-16 code unit')
  }

  return markerOffset + 1
}

export function fixtureMarkerProbeOffsets(markerOffset, markerLength) {
  const firstSelectableOffset = firstSelectableFixtureMarkerOffset(
    markerOffset,
    markerLength
  )
  return [...new Set([
    firstSelectableOffset,
    markerOffset,
    markerOffset + markerLength - 1
  ])]
}

export function selectionCollapseDirection(range, targetOffset) {
  if (targetOffset <= range.start) return 'ArrowLeft'
  if (targetOffset >= range.end) return 'ArrowRight'
  return targetOffset - range.start <= range.end - targetOffset
    ? 'ArrowLeft'
    : 'ArrowRight'
}

function readLatestRange(client) {
  return evaluateCdp(client, `(() => {
    const events = window.__tylinaBenchmark.events
    const range = events.at(-1)?.detail?.selectedSourceRange
    return range && {
      eventCount: events.length,
      start: range.start.offset,
      end: range.end.offset
    }
  })()`)
}

function distanceFromMarker(range, markerOffset, markerLength) {
  const markerEnd = markerOffset + markerLength
  if (range.end < markerOffset) return markerOffset - range.end
  if (range.start > markerEnd) return range.start - markerEnd
  return 0
}

async function waitForStableCompile(client) {
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return detail?.compileStatus === 'success'
    })()`,
    { timeoutMs: 15_000, description: 'stable compile before sampling' }
  )
}

async function dispatchClick(client, x, y) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x,
    y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

async function dispatchArrow(client, key) {
  const windowsVirtualKeyCode = key === 'ArrowRight' ? 39 : 37
  for (const type of ['rawKeyDown', 'keyUp']) {
    await client.send('Input.dispatchKeyEvent', {
      type,
      key,
      code: key,
      windowsVirtualKeyCode,
      nativeVirtualKeyCode: windowsVirtualKeyCode
    })
  }
}
