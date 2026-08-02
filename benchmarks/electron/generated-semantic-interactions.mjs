import { delay, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'

export async function verifyGeneratedSemanticInteraction(
  client,
  {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source,
    onSelectionVerified,
    onLensClosed
  }
) {
  const baseRevision = await evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.at(-1)?.detail?.sourceRevision'
  )
  const { selectionBoxes } = await selectGeneratedSemanticSourceRange(client, {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  })
  await onSelectionVerified?.()

  const activationCandidates = await readSemanticSelectionCandidates(client, {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  })
  const activationPoint = activationCandidates[0]
  if (!activationPoint) {
    throw new Error('Generated semantic selection moved outside its rendered geometry')
  }
  await dispatchMouseClick(client, activationPoint, 1)
  await delay(24)
  await dispatchMouseClick(client, activationPoint, 2)
  await waitForCdpValue(
    client,
    `(() => {
      const lens = document.querySelector('[data-testid="source-lens"]')
      const editor = document.querySelector(
        '[data-testid="source-lens-monaco-editor"]'
      )
      const range = window.__tylinaBenchmark.events.at(-1)
        ?.detail?.selectedSourceRange
      return Boolean(
        lens?.dataset.sourceLensMeasured === 'true' &&
        editor?.contains(document.activeElement) &&
        range?.start.offset === ${startOffset} &&
        range?.end.offset === ${endOffset}
      )
    })()`,
    {
      timeoutMs: 8_000,
      description: 'generated semantic double-click Source Lens'
    }
  )

  const activated = await evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    return {
      sourceRevision: detail?.sourceRevision ?? null,
      selectionStart: detail?.selectedSourceRange?.start.offset ?? null,
      selectionEnd: detail?.selectedSourceRange?.end.offset ?? null,
      lensMeasured:
        document.querySelector('[data-testid="source-lens"]')
          ?.dataset.sourceLensMeasured === 'true'
    }
  })()`)
  if (activated.sourceRevision !== baseRevision) {
    throw new Error('Opening a generated semantic Lens changed canonical source')
  }

  await evaluateCdp(client, `(() => {
    const cancel = document.querySelector('[data-testid="source-lens-cancel"]')
    if (!(cancel instanceof HTMLButtonElement)) {
      throw new Error('Generated semantic Lens has no cancel action')
    }
    cancel.click()
    return true
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return !document.querySelector('[data-testid="source-lens"]') &&
        !document.querySelector('[data-monaco-overflow-owner="source-lens"]') &&
        detail?.sourceRevision === ${baseRevision}
    })()`,
    {
      timeoutMs: 5_000,
      description: 'generated semantic Lens cancellation without a source edit'
    }
  )
  await onLensClosed?.()

  return {
    selectionBoxes,
    sourceRevision: activated.sourceRevision,
    sourceRevisionDelta: activated.sourceRevision - baseRevision,
    lensMeasured: activated.lensMeasured
  }
}

export async function selectGeneratedSemanticSourceRange(
  client,
  { startOffset, endOffset, workspaceRootPath, mainFilePath, source }
) {
  const target = await readSemanticDocumentTarget(client, {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  })
  if (
    target?.kind !== 'visibleStructure' ||
    target.startOffset !== startOffset ||
    target.endOffset !== endOffset
  ) {
    throw new Error(
      `Generated semantic range is not an exact visible structure: ${JSON.stringify(target)}`
    )
  }
  const candidates = await readSemanticSelectionCandidates(client, {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  })
  if (candidates.length === 0) {
    throw new Error('Generated semantic source range has no rendered selection geometry')
  }

  let selectedPoint = null
  for (const candidate of candidates) {
    const eventCount = await evaluateCdp(
      client,
      'window.__tylinaBenchmark.events.length'
    )
    await dispatchMouseClick(client, candidate, 1)
    const selected = await waitForExactSelection(
      client,
      { startOffset, endOffset, eventCount },
      1_500
    ).catch(() => false)
    if (selected) {
      selectedPoint = candidate
      break
    }
  }
  if (!selectedPoint) {
    throw new Error(
      `Generated semantic geometry did not select [${startOffset}, ${endOffset}]`
    )
  }

  const highlight = await waitForCdpValue(
    client,
    `(() => {
      const overlays = [...document.querySelectorAll(
        '[data-testid="source-selection-box"]'
      )].filter((element) => {
        const rect = element.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      })
      return overlays.length > 0 ? { count: overlays.length } : null
    })()`,
    {
      timeoutMs: 3_000,
      description: 'visible generated semantic selection highlight'
    }
  )
  await delay(200)
  const stableSelection = await evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const overlays = [...document.querySelectorAll(
      '[data-testid="source-selection-box"]'
    )].filter((element) => {
      const rect = element.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    })
    return {
      hasLens: Boolean(document.querySelector('[data-testid="source-lens"]')),
      selectionStart: detail?.selectedSourceRange?.start.offset ?? null,
      selectionEnd: detail?.selectedSourceRange?.end.offset ?? null,
      selectionBoxes: overlays.length
    }
  })()`)
  if (
    stableSelection.hasLens ||
    stableSelection.selectionStart !== startOffset ||
    stableSelection.selectionEnd !== endOffset ||
    stableSelection.selectionBoxes === 0
  ) {
    throw new Error(
      `Generated semantic single click did not remain selected: ${JSON.stringify(stableSelection)}`
    )
  }
  return { selectedPoint, selectionBoxes: highlight.count }
}

async function readSemanticDocumentTarget(
  client,
  { startOffset, endOffset, workspaceRootPath, mainFilePath, source }
) {
  return evaluateCdp(client, `(async () => {
    const api = window.tylina?.documentIntelligence
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    if (!api || !detail) return null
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
    const target = await api.documentTargetForSourceOffset({
      workspace,
      filePath: mainFilePath,
      offset: ${startOffset + 1},
      context: {
        selectedStartOffset: ${startOffset},
        selectedEndOffset: ${endOffset},
        originStartOffset: null,
        originEndOffset: null,
        direction: 'right',
        intent: 'point'
      }
    })
    return target && {
      kind: target.kind,
      startOffset: target.range.start.offset,
      endOffset: target.range.end.offset
    }
  })()`)
}

async function readSemanticSelectionCandidates(
  client,
  { startOffset, endOffset, workspaceRootPath, mainFilePath, source }
) {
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
    const boxes = await api.renderedSelectionBoxesForSourceRange({
      workspace,
      filePath: mainFilePath,
      startOffset: ${startOffset},
      endOffset: ${endOffset}
    })
    const firstBox = boxes[0]
    const firstPage = firstBox && detail.pageMetadata.find(
      (candidate) => candidate.pageIndex === firstBox.pageIndex
    )
    const firstElement = firstBox && document.querySelector(
      \`.typstPage[data-page-index="\${firstBox.pageIndex}"]\`
    )
    const surface = document.querySelector('[data-testid="document-preview"]')
    if (
      firstBox &&
      firstPage &&
      firstElement instanceof HTMLElement &&
      surface instanceof HTMLElement
    ) {
      const rect = firstElement.getBoundingClientRect()
      const surfaceRect = surface.getBoundingClientRect()
      const targetY = rect.top +
        ((firstBox.y - firstBox.height / 2) / firstPage.pageSize.height) *
          rect.height
      surface.scrollTop += targetY - (surfaceRect.top + surface.clientHeight / 2)
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
    }
    const xRatios = [0.5, 0.25, 0.75, 0.1, 0.9, 0.01, 0.99]
    const yRatios = [0.5, 0.01, 0.99, 0.25, 0.75]
    const candidates = []
    for (const box of boxes) {
      const page = detail.pageMetadata.find(
        (candidate) => candidate.pageIndex === box.pageIndex
      )
      const element = document.querySelector(
        \`.typstPage[data-page-index="\${box.pageIndex}"]\`
      )
      if (!page || !element) continue
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) continue
      for (const yRatio of yRatios) {
        for (const xRatio of xRatios) {
          const hit = {
            pageIndex: box.pageIndex,
            x: box.x + box.width * xRatio,
            y: box.y - box.height * yRatio
          }
          candidates.push({
            x: rect.left +
              (hit.x / page.pageSize.width) * rect.width,
            y: rect.top +
              (hit.y / page.pageSize.height) * rect.height
          })
        }
      }
    }
    return candidates
  })()`)
}

function waitForExactSelection(
  client,
  { startOffset, endOffset, eventCount },
  timeoutMs
) {
  return waitForCdpValue(
    client,
    `(() => {
      const events = window.__tylinaBenchmark.events
      const current = events.at(-1)?.detail
      const isExact = (detail) =>
        detail?.selectedSourceRange?.start.offset === ${startOffset} &&
        detail?.selectedSourceRange?.end.offset === ${endOffset}
      return (
        !document.querySelector('[data-testid="source-lens"]') &&
        isExact(current)
      ) || events.slice(${eventCount}).some(({ detail }) => isExact(detail))
    })()`,
    { timeoutMs, description: 'the exact generated semantic source selection' }
  )
}

async function dispatchMouseClick(client, point, clickCount) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 1,
    clickCount
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 0,
    clickCount
  })
}
