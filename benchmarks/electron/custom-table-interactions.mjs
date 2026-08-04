import { delay, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { selectDocumentSourceRange } from './document-copy-interactions.mjs'
import { dispatchKey } from './source-interactions.mjs'

const UNDO_KEY = {
  key: 'z',
  code: 'KeyZ',
  windowsVirtualKeyCode: 90,
  modifiers: process.platform === 'darwin' ? 4 : 2
}

export async function verifyCustomTableInteraction(
  client,
  {
    source,
    cellMarker,
    cellReplacement,
    expandedColumnsMarker,
    preservedMarkers = [],
    replacementStartMarker,
    replacementEndMarker,
    captionEditable = true,
    workspaceRootPath,
    mainFilePath,
    readPersistedSource
  }
) {
  const markerOffset = source.indexOf(cellMarker)
  if (
    markerOffset < 0 ||
    source.indexOf(cellMarker, markerOffset + cellMarker.length) >= 0
  ) {
    throw new Error('Custom table benchmark cell marker must be unique')
  }
  if (typeof expandedColumnsMarker !== 'string' || expandedColumnsMarker.length === 0) {
    throw new Error('Custom table benchmark requires the expanded columns source')
  }
  const replacementStart = replacementStartMarker === undefined
    ? source.lastIndexOf('#figure(')
    : uniqueSourceMarkerOffset(source, replacementStartMarker)
  const replacementEnd = replacementEndMarker === undefined
    ? (source.endsWith('\n') ? source.length - 1 : source.length)
    : uniqueSourceMarkerOffset(source, replacementEndMarker)
  if (
    replacementStart < 0 ||
    replacementStart >= markerOffset ||
    replacementEnd <= markerOffset
  ) {
    throw new Error('Custom table benchmark has an invalid replacement range')
  }
  const baseRevision = await evaluateCdp(
    client,
    'window.__tylinaBenchmark.events.at(-1)?.detail?.sourceRevision'
  )
  await selectDocumentSourceRange(client, {
    startOffset: markerOffset,
    endOffset: markerOffset + cellMarker.length,
    workspaceRootPath,
    mainFilePath,
    source
  })

  await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '[data-selection-action="editTable"]'
      )
      if (!(button instanceof HTMLButtonElement) || button.disabled) return null
      const rect = button.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
        ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        : null
    })()`,
    {
      timeoutMs: 8_000,
      description: 'the selected table visual editor action'
    }
  ).then((point) => dispatchClick(client, point))

  const modalState = await waitForCdpValue(
    client,
    `(() => {
      const dialog = document.querySelector('[aria-labelledby="table-editor-title"]')
      const custom = dialog?.querySelector(
        '.tableEditorPresetList button[data-active="true"]'
      )
      const cells = [...(dialog?.querySelectorAll(
        '.tableEditorGrid textarea'
      ) ?? [])]
      const target = cells.find((cell) =>
        cell instanceof HTMLTextAreaElement &&
        cell.value === ${JSON.stringify(cellMarker)}
      )
      if (
        !(dialog instanceof HTMLElement) ||
        !(custom instanceof HTMLButtonElement) ||
        !(target instanceof HTMLTextAreaElement)
      ) return null
      const structureButtons = [...dialog.querySelectorAll(
        '.tableEditorGridActions button'
      )]
      const standardPresets = [...dialog.querySelectorAll(
        '.tableEditorPresetList button:not([data-active="true"])'
      )]
      const headerToggle = dialog.querySelector(
        '.tableEditorGridToolbar input[type="checkbox"]'
      )
      const figureToggle = dialog.querySelector(
        '.tableEditorFigureOptions input[type="checkbox"]'
      )
      const caption = dialog.querySelector(
        '.tableEditorCaptionField textarea'
      )
      return {
        customPresetDisabled: custom.disabled,
        targetEditable: !target.disabled,
        rowColumnControlsEnabled:
          structureButtons.length >= 6 &&
          structureButtons.slice(0, 6).every((button) => !button.disabled),
        cellCount: cells.length,
        columnCount: dialog.querySelectorAll('.tableEditorColumnHeader').length,
        rowCount: dialog.querySelectorAll('.tableEditorRowHeader').length,
        standardPresetConversionAvailable:
          standardPresets.length > 0 &&
          standardPresets.every((button) => !button.disabled),
        headerDisabled:
          headerToggle instanceof HTMLInputElement && headerToggle.disabled,
        figureDisabled:
          figureToggle instanceof HTMLInputElement && figureToggle.disabled,
        captionEditable:
          caption instanceof HTMLTextAreaElement && !caption.disabled
      }
    })()`,
    {
      timeoutMs: 15_000,
      description: 'the source-preserving custom table editor'
    }
  )
  assertCustomTableModalState(modalState, captionEditable)

  await verifyPresetConversionInSourceContext(client)

  await waitForCdpValue(
    client,
    `(() => {
      const target = [...document.querySelectorAll(
        '.tableEditorGrid textarea'
      )].find((cell) =>
        cell instanceof HTMLTextAreaElement &&
        cell.value === ${JSON.stringify(cellMarker)}
      )
      if (!(target instanceof HTMLTextAreaElement)) return false
      target.focus()
      target.select()
      return document.activeElement === target
    })()`,
    { timeoutMs: 3_000, description: 'the custom table cell edit target' }
  )
  await client.send('Input.insertText', { text: cellReplacement })

  await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '.tableEditorGridActions > [role="group"]:first-child button:nth-child(2)'
      )
      const target = [...document.querySelectorAll(
        '.tableEditorGrid textarea'
      )].find((cell) =>
        cell instanceof HTMLTextAreaElement &&
        cell.value === ${JSON.stringify(cellReplacement)}
      )
      if (!(button instanceof HTMLButtonElement) || button.disabled || !target) {
        return null
      }
      button.click()
      return true
    })()`,
    { timeoutMs: 3_000, description: 'a custom table row insertion' }
  )
  await waitForCdpValue(
    client,
    `document.querySelectorAll('.tableEditorGrid textarea').length ===
      ${modalState.cellCount + modalState.columnCount} ? true : null`,
    { timeoutMs: 3_000, description: 'the inserted custom table row' }
  )

  await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '.tableEditorGridActions > [role="group"]:nth-child(2) button:nth-child(2)'
      )
      if (!(button instanceof HTMLButtonElement) || button.disabled) return null
      button.click()
      return true
    })()`,
    { timeoutMs: 3_000, description: 'a custom table column insertion' }
  )
  const expandedCellCount =
    (modalState.rowCount + 1) * (modalState.columnCount + 1)
  await waitForCdpValue(
    client,
    `document.querySelectorAll('.tableEditorGrid textarea').length ===
      ${expandedCellCount} ? true : null`,
    { timeoutMs: 3_000, description: 'the inserted custom table column' }
  )

  const selectionPoints = await waitForCdpValue(
    client,
    `(async () => {
      const cells = [...document.querySelectorAll('.tableEditorGrid textarea')]
      const target = cells.find((cell) =>
        cell instanceof HTMLTextAreaElement &&
        cell.value === ${JSON.stringify(cellReplacement)}
      )
      const targetIndex = cells.indexOf(target)
      const neighbor = cells[targetIndex + 1]
      if (
        !(target instanceof HTMLTextAreaElement) ||
        !(neighbor instanceof HTMLTextAreaElement)
      ) return null
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
      )
      const start = target.getBoundingClientRect()
      const end = neighbor.getBoundingClientRect()
      if (!start.width || !start.height || !end.width || !end.height) return null
      return {
        start: { x: start.left + start.width / 2, y: start.top + start.height / 2 },
        end: { x: end.left + end.width / 2, y: end.top + end.height / 2 }
      }
    })()`,
    { timeoutMs: 3_000, description: 'two adjacent custom table cell centers' }
  )
  await dispatchDrag(client, selectionPoints.start, selectionPoints.end)
  await delay(80)
  const pointerSelection = await evaluateCdp(client, `(() => {
    const selected = [...document.querySelectorAll(
      '.tableEditorGrid textarea[data-selected="true"]'
    )]
    const active = document.querySelector(
      '.tableEditorGrid textarea[data-active="true"]'
    )
    const merge = document.querySelector(
      '.tableEditorCellActions button:first-child'
    )
    return {
      selectedCount: selected.length,
      selectedValues: selected.map((cell) => cell.value),
      activeValue: active?.value ?? null,
      activeElementValue:
        document.activeElement instanceof HTMLTextAreaElement
          ? document.activeElement.value
          : null,
      mergeDisabled:
        merge instanceof HTMLButtonElement ? merge.disabled : null,
      range:
        document.querySelector('.tableEditorSelectionRange')?.textContent ?? null
    }
  })()`)
  if (pointerSelection.selectedCount !== 2 || pointerSelection.mergeDisabled) {
    throw new Error(
      `Real pointer drag did not select two table cells: ` +
      JSON.stringify(pointerSelection)
    )
  }
  await waitForCdpValue(
    client,
    `(() => {
      const selected = document.querySelectorAll(
        '.tableEditorGrid textarea[data-selected="true"]'
      )
      const merge = document.querySelector(
        '.tableEditorCellActions button:first-child'
      )
      if (
        selected.length !== 2 ||
        !(merge instanceof HTMLButtonElement) ||
        merge.disabled
      ) return null
      merge.click()
      return true
    })()`,
    { timeoutMs: 3_000, description: 'a custom table cell merge' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const merged = [...document.querySelectorAll(
        '.tableEditorGrid textarea[data-merged="true"]'
      )].find((cell) =>
        cell instanceof HTMLTextAreaElement &&
        cell.value === ${JSON.stringify(cellReplacement)}
      )
      const split = document.querySelector(
        '.tableEditorCellActions button:nth-child(2)'
      )
      if (
        !(merged instanceof HTMLTextAreaElement) ||
        !(split instanceof HTMLButtonElement) ||
        split.disabled
      ) return null
      split.click()
      return true
    })()`,
    { timeoutMs: 3_000, description: 'a custom table cell split' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const cells = [...document.querySelectorAll('.tableEditorGrid textarea')]
      const target = cells.find((cell) =>
        cell instanceof HTMLTextAreaElement &&
        cell.value === ${JSON.stringify(cellReplacement)}
      )
      return cells.length === ${expandedCellCount} &&
        target instanceof HTMLTextAreaElement &&
        target.dataset.merged === undefined
        ? true
        : null
    })()`,
    { timeoutMs: 3_000, description: 'the split custom table cells' }
  )

  await waitForCdpValue(
    client,
    `(() => {
      const tabs = document.querySelectorAll(
        '.tableEditorTool .editorToolResultTabs [role="tab"]'
      )
      if (!(tabs[1] instanceof HTMLButtonElement)) return false
      tabs[1].click()
      return true
    })()`,
    { timeoutMs: 3_000, description: 'the custom table source preview tab' }
  )
  const expectedDraft = await waitForCdpValue(
    client,
    `(() => {
      const sourcePreview = document.querySelector('.tableEditorSource')
      const commit = document.querySelector('.tableEditorFooter .isPrimary')
      const source = sourcePreview?.textContent
      return typeof source === 'string' &&
        source.includes(${JSON.stringify(cellReplacement)}) &&
        source.includes(${JSON.stringify(expandedColumnsMarker)}) &&
        !source.includes(${JSON.stringify(cellMarker)}) &&
        commit instanceof HTMLButtonElement && !commit.disabled
        ? source
        : null
    })()`,
    {
      timeoutMs: 20_000,
      description: 'a compiled source-preserving custom table draft'
    }
  )
  for (const marker of preservedMarkers) {
    if (!expectedDraft.includes(marker)) {
      throw new Error(`Custom table structural edit rewrote source option: ${marker}`)
    }
  }
  const expectedSource =
    source.slice(0, replacementStart) + expectedDraft + source.slice(replacementEnd)

  await evaluateCdp(client, `(() => {
    const commit = document.querySelector('.tableEditorFooter .isPrimary')
    if (!(commit instanceof HTMLButtonElement) || commit.disabled) {
      throw new Error('Custom table draft has no enabled commit action')
    }
    commit.click()
    return true
  })()`)
  await waitForSuccessfulRevision(client, baseRevision + 1, 'custom table commit')
  await waitForPersistedSource(
    readPersistedSource,
    expectedSource,
    'custom table source-preserving commit'
  )

  await evaluateCdp(client, `(() => {
    const surface = document.querySelector('[data-testid="document-preview"]')
    if (!(surface instanceof HTMLElement)) return false
    surface.focus({ preventScroll: true })
    return document.activeElement === surface
  })()`)
  await dispatchKey(client, UNDO_KEY)
  await waitForSuccessfulRevision(client, baseRevision + 2, 'custom table undo')
  await waitForPersistedSource(
    readPersistedSource,
    source,
    'custom table undo restoration'
  )

  return {
    sourceRevisionDelta: 1,
    undoRevisionDelta: 1,
    sourcePreserved: true,
    rowColumnControlsEnabled: modalState.rowColumnControlsEnabled,
    structuralEditsVerified: [
      'insert-row',
      'insert-column',
      'merge',
      'split'
    ],
    standardPresetConversionAvailable:
      modalState.standardPresetConversionAvailable
  }
}

async function verifyPresetConversionInSourceContext(client) {
  await evaluateCdp(client, `(() => {
    const preset = document.querySelector('[data-table-preset="threeLine"]')
    if (!(preset instanceof HTMLButtonElement) || preset.disabled) {
      throw new Error('Three-line preset is not available')
    }
    preset.click()
    return true
  })()`)
  await waitForCdpValue(
    client,
    `(() => {
      const preset = document.querySelector(
        '[data-table-preset="threeLine"][data-active="true"]'
      )
      const pages = document.querySelectorAll('.tableEditorPreviewPages img')
      const issue = document.querySelector('.tableEditorIssue')
      return preset instanceof HTMLButtonElement && pages.length > 0 && !issue
        ? true
        : null
    })()`,
    { timeoutMs: 20_000, description: 'a compiled three-line preset in source context' }
  )

  await dispatchKey(client, UNDO_KEY)
  await waitForCdpValue(
    client,
    `(() => {
      const preset = document.querySelector(
        '[data-table-preset="custom"][data-active="true"]'
      )
      const pages = document.querySelectorAll('.tableEditorPreviewPages img')
      return preset instanceof HTMLButtonElement && pages.length > 0
        ? true
        : null
    })()`,
    { timeoutMs: 20_000, description: 'the restored source-style table preset' }
  )
}

function assertCustomTableModalState(state, captionEditable) {
  const failed = Object.entries(state).filter(([key, value]) =>
    !['cellCount', 'columnCount', 'rowCount', 'captionEditable'].includes(key) &&
    value !== true
  )
  if (state.captionEditable !== captionEditable) {
    failed.push(['captionEditable', state.captionEditable])
  }
  if (failed.length > 0) {
    throw new Error(
      `Custom table editor exposed the wrong capabilities: ${JSON.stringify(state)}`
    )
  }
}

function uniqueSourceMarkerOffset(source, marker) {
  const offset = source.indexOf(marker)
  if (offset < 0 || source.indexOf(marker, offset + marker.length) >= 0) {
    throw new Error(`Custom table benchmark marker must be unique: ${marker}`)
  }
  return offset
}

function waitForSuccessfulRevision(client, sourceRevision, description) {
  return waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      return !document.querySelector('.tableEditorTool') &&
        detail?.sourceRevision === ${sourceRevision} &&
        detail?.previewSourceRevision ===
          detail.sourceRevision +
            (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        detail?.compileStatus === 'success'
        ? true
        : null
    })()`,
    { timeoutMs: 20_000, description }
  )
}

async function waitForPersistedSource(
  readPersistedSource,
  expectedSource,
  description
) {
  const deadline = Date.now() + 8_000
  let observed = null
  while (Date.now() < deadline) {
    observed = readPersistedSource()
    if (observed === expectedSource) return
    await delay(40)
  }
  throw new Error(
    `${description} did not reach disk: ` +
    JSON.stringify({ expectedSource, observed })
  )
}

async function dispatchClick(client, point) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

async function dispatchDrag(client, start, end) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: start.x,
    y: start.y,
    buttons: 0
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: start.x,
    y: start.y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  for (let step = 1; step <= 4; step += 1) {
    const progress = step / 4
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: start.x + (end.x - start.x) * progress,
      y: start.y + (end.y - start.y) * progress,
      button: 'left',
      buttons: 1
    })
  }
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: end.x,
    y: end.y,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}
