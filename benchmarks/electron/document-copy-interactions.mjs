import { delay, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'

const TYPST_SOURCE_MIME = 'application/x-tylina-typst-source'

export async function verifyDocumentCopyInteraction(
  client,
  {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  }
) {
  const exactSource = source.slice(startOffset, endOffset)
  const baseRevision = await evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.at(-1)?.detail?.sourceRevision'
  )
  await installCopyRecorder(client)
  const dragPoints = await selectDocumentSourceRange(client, {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  })

  const candidate = await readStandaloneCandidate(client, {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  })
  if (
    !candidate ||
    candidate.start.offset > startOffset ||
    candidate.end.offset < endOffset
  ) {
    throw new Error('Document copy selection has no enclosing standalone candidate')
  }
  const completeSource = source.slice(candidate.start.offset, candidate.end.offset)
  if (!completeSource || completeSource === exactSource) {
    throw new Error('Document copy candidate must be larger than the exact fragment')
  }

  const firstRecord = await executeCopyAndWait(client, 0)
  assertClipboardSource(firstRecord, exactSource, 'initial exact copy')
  await assertSystemClipboardSource(client, exactSource, 'initial exact copy')
  await waitForPickerChoice(client, 'exact')

  await clickPickerChoice(client, 1)
  const completeRecord = await waitForCopyRecord(client, 2)
  assertClipboardSource(completeRecord, completeSource, 'complete structure copy')
  await assertSystemClipboardSource(client, completeSource, 'complete structure copy')
  if (
    candidate.clipboardText &&
    completeRecord.plainText !== candidate.clipboardText
  ) {
    throw new Error('Complete structure copy lost its semantic plain-text projection')
  }
  await waitForPickerDismissal(client)
  const repeatedExactRecord = await executeCopyAndWait(client, 2)
  assertClipboardSource(repeatedExactRecord, exactSource, 'repeated exact copy')
  await waitForPickerChoice(client, 'exact')
  await clickPickerChoice(client, 0)
  const chosenExactRecord = await waitForCopyRecord(client, 4)
  assertClipboardSource(chosenExactRecord, exactSource, 'chosen exact copy')
  await assertSystemClipboardSource(client, exactSource, 'chosen exact copy')
  await waitForPickerDismissal(client)
  const dismissedState = await evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const range = detail?.selectedSourceRange
    const active = document.activeElement
    return {
      activeTag: active?.tagName ?? null,
      activeTestId: active?.getAttribute?.('data-testid') ?? null,
      inputEnabled: active?.getAttribute?.('data-input-enabled') === 'true',
      readOnly: active?.readOnly ?? true,
      disabled: active?.disabled ?? true,
      sourceRevision: detail?.sourceRevision ?? null,
      selectionStart: range?.start.offset ?? null,
      selectionEnd: range?.end.offset ?? null
    }
  })()`)
  if (
    dismissedState.activeTestId !== 'document-input-bridge' ||
    !dismissedState.inputEnabled || dismissedState.readOnly || dismissedState.disabled ||
    dismissedState.sourceRevision !== baseRevision ||
    dismissedState.selectionStart !== startOffset ||
    dismissedState.selectionEnd !== endOffset
  ) {
    throw new Error(
      'Document copy dismissal did not preserve input state: ' +
      JSON.stringify({ baseRevision, startOffset, endOffset, dismissedState })
    )
  }
  await dispatchSelectionDrag(client, {
    anchor: dragPoints.focus,
    focus: dragPoints.anchor
  })
  await waitForExactRange(client, startOffset, endOffset)
  await waitForVisibleSelection(client)

  return {
    exactBytes: Buffer.byteLength(exactSource, 'utf8'),
    completeBytes: Buffer.byteLength(completeSource, 'utf8'),
    sourceRevisionDelta: dismissedState.sourceRevision - baseRevision,
    returnedFocus: dismissedState.activeTestId,
    clipboardChoicesVerified: 4,
    reverseSelectionVerified: true
  }
}

export async function selectDocumentSourceRange(
  client,
  {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  }
) {
  const dragPoints = await readSelectionDragPoints(client, {
    startOffset,
    endOffset,
    workspaceRootPath,
    mainFilePath,
    source
  })
  await dispatchSelectionDrag(client, dragPoints)
  await waitForExactRange(client, startOffset, endOffset)
  await waitForVisibleSelection(client)
  return dragPoints
}

async function assertSystemClipboardSource(client, expected, label) {
  const payload = await evaluateCdp(
    client,
    'window.tylina?.contentImport?.readClipboard?.()'
  )
  if (payload?.typstSource !== expected) {
    throw new Error(
      `${label} was not retained by the system clipboard: ` +
      JSON.stringify(payload)
    )
  }
}

async function installCopyRecorder(client) {
  await evaluateCdp(client, `(() => {
    window.__tylinaBenchmark.copyRecords = []
    if (window.__tylinaBenchmark.copyRecorderInstalled) return true
    window.__tylinaBenchmark.copyRecorderInstalled = true
    const originalSetData = DataTransfer.prototype.setData
    DataTransfer.prototype.setData = function (format, value) {
      const record = window.__tylinaBenchmark.activeCopyRecord
      if (record && format === 'text/plain') record.plainText = value
      if (record && format === ${JSON.stringify(TYPST_SOURCE_MIME)}) {
        record.typstSource = value
      }
      return originalSetData.call(this, format, value)
    }
    document.addEventListener('copy', () => {
      const record = { plainText: '', typstSource: '' }
      window.__tylinaBenchmark.copyRecords.push(record)
      window.__tylinaBenchmark.activeCopyRecord = record
      queueMicrotask(() => {
        if (window.__tylinaBenchmark.activeCopyRecord === record) {
          window.__tylinaBenchmark.activeCopyRecord = null
        }
      })
    }, true)
    return true
  })()`)
}

async function executeCopyAndWait(client, previousCount) {
  const copied = await evaluateCdp(client, 'document.execCommand("copy")')
  if (!copied) throw new Error('Document exact copy command was not handled')
  return waitForCopyRecord(client, previousCount + 1)
}

function waitForCopyRecord(client, count) {
  return waitForCdpValue(
    client,
    `window.__tylinaBenchmark.copyRecords.length >= ${count}
      ? window.__tylinaBenchmark.copyRecords[${count - 1}]
      : null`,
    { timeoutMs: 3_000, description: `Document copy record ${count}` }
  )
}

function assertClipboardSource(record, expected, label) {
  if (record.typstSource !== expected) {
    throw new Error(
      `${label} wrote the wrong Typst source: ${JSON.stringify(record)}`
    )
  }
}

function waitForPickerChoice(client, choice) {
  const index = choice === 'exact' ? 0 : 1
  return waitForCdpValue(
    client,
    `(() => {
      const picker = document.querySelector('[data-testid="document-copy-picker"]')
      const buttons = picker?.querySelectorAll('button')
      return buttons?.length === 2 &&
        buttons[${index}]?.getAttribute('aria-pressed') === 'true'
        ? true
        : null
    })()`,
    { timeoutMs: 3_000, description: `${choice} Document copy picker choice` }
  )
}

function waitForPickerDismissal(client) {
  return waitForCdpValue(
    client,
    `!document.querySelector('[data-testid="document-copy-picker"]')`,
    {
      timeoutMs: 3_000,
      description: 'Document copy picker dismissal'
    }
  )
}

async function clickPickerChoice(client, index) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelectorAll(
      '[data-testid="document-copy-picker"] button'
    )[${index}]
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Document copy picker choice is missing')
    }
    button.focus({ preventScroll: true })
    button.click()
    return true
  })()`)
}

async function readStandaloneCandidate(
  client,
  { startOffset, endOffset, workspaceRootPath, mainFilePath, source }
) {
  return evaluateCdp(client, `(async () => {
    const api = window.tylina?.documentIntelligence
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    if (!api || !detail) return null
    const mainFilePath = ${JSON.stringify(mainFilePath)}
    return api.standaloneCopyCandidateForSourceRange({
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
      startOffset: ${startOffset},
      endOffset: ${endOffset}
    })
  })()`)
}

async function readSelectionDragPoints(
  client,
  { startOffset, endOffset, workspaceRootPath, mainFilePath, source }
) {
  const points = await evaluateCdp(client, `(async () => {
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
    const readBoxes = (startOffset, endOffset) =>
      api.renderedSelectionBoxesForSourceRange({
        workspace,
        filePath: mainFilePath,
        startOffset,
        endOffset
      })
    const [anchorBoxes, focusBoxes] = await Promise.all([
      readBoxes(${startOffset}, ${startOffset + 1}),
      readBoxes(${endOffset - 1}, ${endOffset})
    ])
    const pointForBox = (box, xRatio) => {
      const page = detail.pageMetadata.find(
        (candidate) => candidate.pageIndex === box.pageIndex
      )
      const element = document.querySelector(
        '.typstPage[data-page-index="' + box.pageIndex + '"]'
      )
      if (!page || !element) return null
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return null
      return {
        x: rect.left + ((box.x + box.width * xRatio) / page.pageSize.width) * rect.width,
        y: rect.top + ((box.y - box.height / 2) / page.pageSize.height) * rect.height
      }
    }
    const readPoints = () => ({
      anchor: anchorBoxes.map((box) => pointForBox(box, 0.25)).find(Boolean),
      focus: focusBoxes.map((box) => pointForBox(box, 0.75)).find(Boolean)
    })
    const initial = readPoints()
    const surface = document.querySelector('[data-testid="document-preview"]')
    if (!initial.anchor || !initial.focus || !(surface instanceof HTMLElement)) {
      return null
    }
    const surfaceRect = surface.getBoundingClientRect()
    const targetCenterY = (initial.anchor.y + initial.focus.y) / 2
    const viewportCenterY = surfaceRect.top + surface.clientHeight / 2
    surface.scrollTop += targetCenterY - viewportCenterY
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))
    )
    const points = readPoints()
    if (!points.anchor || !points.focus) return null
    const settledSurfaceRect = surface.getBoundingClientRect()
    const isVisible = (point) =>
      point.y >= settledSurfaceRect.top &&
      point.y <= settledSurfaceRect.bottom &&
      point.x >= settledSurfaceRect.left &&
      point.x <= settledSurfaceRect.right
    return isVisible(points.anchor) && isVisible(points.focus) ? points : null
  })()`)
  if (!points) {
    throw new Error('Document copy selection endpoints have no rendered text geometry')
  }
  return points
}

async function dispatchSelectionDrag(client, { anchor, focus }) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: anchor.x,
    y: anchor.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: focus.x,
    y: focus.y,
    button: 'left',
    buttons: 1
  })
  await delay(24)
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: focus.x,
    y: focus.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

function waitForVisibleSelection(client) {
  return waitForCdpValue(
    client,
    `(() => [...document.querySelectorAll('[data-testid="source-selection-box"]')]
      .some((element) => {
        const rect = element.getBoundingClientRect()
        return rect.width > 0 && rect.height > 0
      }))()`,
    { timeoutMs: 3_000, description: 'visible partial Document copy selection' }
  )
}

function waitForExactRange(client, startOffset, endOffset) {
  return waitForCdpValue(
    client,
    `(() => {
      const events = window.__tylinaBenchmark.events
      const range = events.at(-1)?.detail?.selectedSourceRange
      return range?.start.offset === ${startOffset} &&
        range?.end.offset === ${endOffset}
        ? { eventCount: events.length, start: range.start.offset, end: range.end.offset }
        : null
    })()`,
    { timeoutMs: 2_000, description: `Document range [${startOffset}, ${endOffset}]` }
  )
}
