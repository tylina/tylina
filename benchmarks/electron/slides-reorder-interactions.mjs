import { delay, evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { dispatchKey } from './source-interactions.mjs'

export async function verifySlideReorderAndUndo(client) {
  const target = await readReorderTarget(client)
  const initial = await readVisibleThumbnailCenter(
    client,
    target.logicalSlideIndex,
    target.activePageIndex
  )
  await dispatchContextMenu(client, initial)
  const moveButton = await waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '.slidesSidebarContextMenu button[data-action="move-later"]'
      )
      if (!(button instanceof HTMLButtonElement) || button.disabled) return null
      const bounds = button.getBoundingClientRect()
      return {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2
      }
    })()`,
    { timeoutMs: 5_000, description: 'enabled move-later slide action' }
  )
  await dispatchPrimaryClick(client, moveButton)
  await waitForSlideOrder(client, {
    revision: target.baseRevision + 1,
    firstTitle: target.secondTitle,
    secondTitle: target.firstTitle,
    activeTitle: target.firstTitle,
    activePhysicalOrdinal: target.activePhysicalOrdinal,
    description: 'slide context-menu reorder to compile and update thumbnails'
  })
  await undoSlideEdit(client)
  await waitForSlideOrder(client, {
    revision: target.baseRevision + 2,
    firstTitle: target.firstTitle,
    secondTitle: target.secondTitle,
    description: 'slide context-menu reorder Undo to restore the original deck'
  })

  await verifyPointerDragReorderAndUndo(client, 'down')
  await verifyPointerDragReorderAndUndo(client, 'up')
}

export async function verifySlideDuplicateDeleteRoundTrip(client) {
  const target = await readReorderTarget(client)
  const initial = await readSlideActionState(client, target)
  const targetCenter = await readVisibleThumbnailCenter(
    client,
    target.logicalSlideIndex,
    target.activePageIndex
  )
  await dispatchPrimaryClick(client, targetCenter)
  await waitForCdpValue(
    client,
    `document.querySelector(
      '.slidesSidebarThumbnail[data-page-index="${target.activePageIndex}"]'
    )?.getAttribute('aria-current') === 'page'`,
    { timeoutMs: 3_000, description: 'slide selected before duplicate' }
  )

  await dispatchContextMenu(client, targetCenter)
  await dispatchPrimaryClick(
    client,
    await readContextActionPoint(client, 'duplicate', 'enabled duplicate slide action')
  )
  const duplicateLogicalSlideIndex = Number(target.logicalSlideIndex) + 1
  const duplicated = await waitForSlideActionState(client, {
    revision: target.baseRevision + 1,
    logicalSlideCount: initial.logicalSlideCount + 1,
    activeLogicalSlideIndex: duplicateLogicalSlideIndex,
    activePhysicalOrdinal: target.activePhysicalOrdinal,
    physicalPageCount: initial.physicalPageCount + initial.targetPhysicalPageCount,
    description: 'slide duplicate to focus the matching page in the copied group'
  })

  const duplicateCenter = await readVisibleThumbnailCenter(
    client,
    String(duplicateLogicalSlideIndex),
    duplicated.activePageIndex
  )
  await dispatchContextMenu(client, duplicateCenter)
  await dispatchPrimaryClick(
    client,
    await readContextActionPoint(client, 'delete', 'enabled delete slide action')
  )
  await waitForSlideActionState(client, {
    revision: target.baseRevision + 2,
    logicalSlideCount: initial.logicalSlideCount,
    activeLogicalSlideIndex: Number(target.logicalSlideIndex),
    activePhysicalOrdinal: initial.targetPhysicalPageCount - 1,
    physicalPageCount: initial.physicalPageCount,
    description: 'slide delete to focus the preceding logical slide'
  })

  return { slidesDuplicateDeleteRoundTrip: true }
}

async function verifyPointerDragReorderAndUndo(client, direction) {
  const target = await readReorderTarget(client)
  const dragTarget = await waitForCdpValue(
    client,
    `(() => {
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-movable="true"]'
      )].filter((thumbnail, index, all) =>
        all.findIndex((candidate) =>
          candidate.dataset.logicalSlideIndex === thumbnail.dataset.logicalSlideIndex
        ) === index
      )
      const sourceOwner = thumbnails[${direction === 'down' ? 0 : 1}]
      const destination = thumbnails[${direction === 'down' ? 1 : 0}]
      if (!(sourceOwner instanceof HTMLElement) || !(destination instanceof HTMLElement)) {
        return null
      }
      const sourceGroup = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-movable="true"]'
      )].filter((thumbnail) =>
        thumbnail.dataset.logicalSlideIndex === sourceOwner.dataset.logicalSlideIndex
      )
      const source = sourceGroup.at(-1)
      if (!(source instanceof HTMLButtonElement)) return null
      source.scrollIntoView({ block: 'center' })
      return {
        activePageIndex: source.dataset.pageIndex,
        activePhysicalOrdinal: sourceGroup.indexOf(source),
        activeTitle: source.querySelector(
          '.slidesSidebarThumbnailTitle'
        )?.textContent?.trim() ?? '',
        dropPosition: '${direction === 'down' ? 'after' : 'before'}'
      }
    })()`,
    { timeoutMs: 3_000, description: 'provider-owned slide page for pointer reorder' }
  )
  await evaluateCdp(client, `(() => {
    const source = document.querySelector(
      '.slidesSidebarThumbnail[data-page-index="${dragTarget.activePageIndex}"]'
    )
    if (!(source instanceof HTMLButtonElement)) {
      throw new Error('Missing pointer-reorder source thumbnail')
    }
    source.click()
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector(
      '.slidesSidebarThumbnail[data-page-index="${dragTarget.activePageIndex}"]'
    )?.getAttribute('aria-current') === 'page'`,
    { timeoutMs: 3_000, description: 'pointer-reorder source page to become active' }
  )
  const points = await waitForCdpValue(
    client,
    `(() => {
      const distinct = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-movable="true"]'
      )].filter((thumbnail, index, all) =>
        all.findIndex((candidate) =>
          candidate.dataset.logicalSlideIndex === thumbnail.dataset.logicalSlideIndex
        ) === index
      )
      const source = document.querySelector(
        '.slidesSidebarThumbnail[data-page-index="${dragTarget.activePageIndex}"]'
      )
      const destinationOwner = distinct[${direction === 'down' ? 1 : 0}]
      const destinationGroup = destinationOwner instanceof HTMLElement
        ? [...document.querySelectorAll(
            '.slidesSidebarThumbnail[data-movable="true"]'
          )].filter((thumbnail) =>
            thumbnail.dataset.logicalSlideIndex ===
              destinationOwner.dataset.logicalSlideIndex
          )
        : []
      const destination = ${direction === 'down'
        ? 'destinationGroup[0]'
        : 'destinationGroup.at(-1)'}
      const list = document.querySelector('.slidesSidebarList')
      if (
        !(source instanceof HTMLElement) || !(destination instanceof HTMLElement) ||
        !(list instanceof HTMLElement)
      ) return null
      source.scrollIntoView({ block: 'center' })
      const sourceBounds = source.getBoundingClientRect()
      const destinationBounds = destination.getBoundingClientRect()
      const listBounds = list.getBoundingClientRect()
      const sourcePoint = {
        x: sourceBounds.left + sourceBounds.width / 2,
        y: sourceBounds.top + sourceBounds.height / 2
      }
      const destinationPoint = {
        x: destinationBounds.left + destinationBounds.width / 2,
        y: ${direction === 'down'
          ? `Math.min(
              destinationBounds.bottom - Math.min(8, destinationBounds.height / 4),
              listBounds.bottom - 8
            )`
          : `Math.max(
              destinationBounds.top + Math.min(8, destinationBounds.height / 4),
              listBounds.top + 8
            )`}
      }
      const visible = [sourcePoint, destinationPoint].every(({ x, y }) =>
        x >= 0 && y >= 0 && x < innerWidth && y < innerHeight
      )
      const sourceHit = document.elementFromPoint(sourcePoint.x, sourcePoint.y)
      const destinationHit = document.elementFromPoint(
        destinationPoint.x,
        destinationPoint.y
      )
      const hittable = sourceHit instanceof Element && source.contains(sourceHit) &&
        destinationHit instanceof Element && destination.contains(destinationHit)
      return {
        sourcePoint,
        destinationPoint,
        visible,
        hittable,
        sourceHit: sourceHit instanceof Element ? sourceHit.className : null,
        destinationHit:
          destinationHit instanceof Element ? destinationHit.className : null,
        sourceBounds: {
          top: sourceBounds.top,
          bottom: sourceBounds.bottom
        },
        destinationBounds: {
          top: destinationBounds.top,
          bottom: destinationBounds.bottom
        },
        dropPosition: '${direction === 'down' ? 'after' : 'before'}'
      }
    })()`,
    { timeoutMs: 3_000, description: 'stable pointer-reorder coordinates' }
  )
  if (!points.visible || !points.hittable) {
    throw new Error(`Pointer-reorder coordinates are occluded: ${JSON.stringify(points)}`)
  }
  await dispatchNativeSlideDrag(client, points)
  await waitForSlideOrder(client, {
    revision: target.baseRevision + 1,
    firstTitle: target.secondTitle,
    secondTitle: target.firstTitle,
    activeTitle: dragTarget.activeTitle,
    activePhysicalOrdinal: dragTarget.activePhysicalOrdinal,
    description: `slide pointer ${direction} reorder to compile and update thumbnails`
  })
  await undoSlideEdit(client)
  await waitForSlideOrder(client, {
    revision: target.baseRevision + 2,
    firstTitle: target.firstTitle,
    secondTitle: target.secondTitle,
    description: `slide pointer ${direction} reorder Undo to restore the original deck`
  })
}

function readSlideActionState(client, target) {
  return waitForCdpValue(
    client,
    `(() => {
      const sidebar = document.querySelector('.slidesSidebarList')
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-logical-slide-index]'
      )]
      const logicalSlideCount = new Set(thumbnails.map((thumbnail) =>
        thumbnail.dataset.logicalSlideIndex
      )).size
      const targetPhysicalPageCount = thumbnails.filter((thumbnail) =>
        thumbnail.dataset.logicalSlideIndex === ${JSON.stringify(target.logicalSlideIndex)}
      ).length
      if (
        sidebar?.getAttribute('aria-busy') !== 'false' ||
        logicalSlideCount < 2 || targetPhysicalPageCount < 1
      ) return null
      return {
        logicalSlideCount,
        physicalPageCount: thumbnails.length,
        targetPhysicalPageCount
      }
    })()`,
    { timeoutMs: 5_000, description: 'settled slide action baseline' }
  )
}

function waitForSlideActionState(
  client,
  {
    revision,
    logicalSlideCount,
    activeLogicalSlideIndex,
    activePhysicalOrdinal,
    physicalPageCount,
    description
  }
) {
  const expression = `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const sidebar = document.querySelector('.slidesSidebarList')
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-logical-slide-index]'
      )]
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      if (!(active instanceof HTMLElement)) return null
      const activeGroup = thumbnails.filter((thumbnail) =>
        thumbnail.dataset.logicalSlideIndex === active.dataset.logicalSlideIndex
      )
      const activeOrdinal = activeGroup.indexOf(active)
      const distinctLogicalSlides = new Set(thumbnails.map((thumbnail) =>
        thumbnail.dataset.logicalSlideIndex
      )).size
      const surface = document.querySelector('.documentSurface')
      const settled = detail?.sourceRevision === ${revision} &&
        detail.compileStatus === 'success' &&
        detail.previewSourceRevision === detail.sourceRevision +
          (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        sidebar?.getAttribute('aria-busy') === 'false' &&
        thumbnails.length === ${physicalPageCount} &&
        distinctLogicalSlides === ${logicalSlideCount} &&
        Number(active.dataset.logicalSlideIndex) === ${activeLogicalSlideIndex} &&
        activeOrdinal === ${activePhysicalOrdinal} &&
        surface?.dataset.slidesPageIndex === active.dataset.pageIndex
      return settled ? {
        activePageIndex: active.dataset.pageIndex,
        activePhysicalOrdinal: activeOrdinal
      } : null
    })()`
  return waitForCdpValue(
    client,
    expression,
    { timeoutMs: 20_000, description }
  ).catch(async (error) => {
    const diagnostic = await evaluateCdp(client, `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const sidebar = document.querySelector('.slidesSidebarList')
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-logical-slide-index]'
      )]
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      const activeGroup = active instanceof HTMLElement
        ? thumbnails.filter((thumbnail) =>
            thumbnail.dataset.logicalSlideIndex === active.dataset.logicalSlideIndex
          )
        : []
      return {
        expected: {
          revision: ${revision},
          logicalSlideCount: ${logicalSlideCount},
          activeLogicalSlideIndex: ${activeLogicalSlideIndex},
          activePhysicalOrdinal: ${activePhysicalOrdinal},
          physicalPageCount: ${physicalPageCount}
        },
        actual: {
          revision: detail?.sourceRevision ?? null,
          previewRevision: detail?.previewSourceRevision ?? null,
          compileInputVariant: detail?.compileInputVariant ?? null,
          compileStatus: detail?.compileStatus ?? null,
          sidebarBusy: sidebar?.getAttribute('aria-busy') ?? null,
          logicalSlideCount: new Set(thumbnails.map((thumbnail) =>
            thumbnail.dataset.logicalSlideIndex
          )).size,
          physicalPageCount: thumbnails.length,
          activeLogicalSlideIndex: active instanceof HTMLElement
            ? Number(active.dataset.logicalSlideIndex)
            : null,
          activePhysicalOrdinal: active instanceof HTMLElement
            ? activeGroup.indexOf(active)
            : null,
          activePageIndex: active instanceof HTMLElement
            ? active.dataset.pageIndex
            : null,
          surfacePageIndex: document.querySelector('.documentSurface')
            ?.getAttribute('data-slides-page-index') ?? null
        }
      }
    })()`)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; ` +
      `slideAction=${JSON.stringify(diagnostic)}`
    )
  })
}

async function dispatchNativeSlideDrag(
  client,
  { sourcePoint, destinationPoint, dropPosition }
) {
  await client.send('Input.setInterceptDrags', { enabled: true })
  try {
    const intercepted = waitForCdpEvent(client, 'Input.dragIntercepted', 3_000)
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      ...sourcePoint,
      button: 'none',
      buttons: 0
    })
    await client.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...sourcePoint,
      button: 'left',
      buttons: 1,
      clickCount: 1
    })
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: sourcePoint.x + 8,
      y: sourcePoint.y + 8,
      button: 'left',
      buttons: 1
    })
    const { data } = await intercepted
    await waitForCdpValue(
      client,
      `document.querySelector(
        '.slidesSidebarThumbnail[data-dragging="true"]'
      ) instanceof HTMLElement`,
      { timeoutMs: 3_000, description: 'logical slide drag state' }
    )
    await client.send('Input.dispatchDragEvent', {
      type: 'dragEnter',
      ...destinationPoint,
      data
    })
    await client.send('Input.dispatchDragEvent', {
      type: 'dragOver',
      ...destinationPoint,
      data
    })
    await waitForCdpValue(
      client,
      `document.querySelector(
        '.slidesSidebarThumbnail[data-drop-position="${dropPosition}"]'
      ) instanceof HTMLElement`,
      { timeoutMs: 3_000, description: 'slide pointer drag insertion line' }
    )
    await client.send('Input.dispatchDragEvent', {
      type: 'drop',
      ...destinationPoint,
      data
    })
    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...destinationPoint,
      button: 'left',
      buttons: 0,
      clickCount: 1
    })
  } finally {
    await client.send('Input.setInterceptDrags', { enabled: false })
  }
}

async function waitForCdpEvent(client, method, timeoutMs) {
  let dispose = () => undefined
  const event = new Promise((resolve) => {
    dispose = client.on(method, resolve)
  })
  try {
    return await Promise.race([
      event,
      delay(timeoutMs).then(() => {
        throw new Error(`Timed out waiting for ${method}`)
      })
    ])
  } finally {
    dispose()
  }
}

function readReorderTarget(client) {
  return waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const sidebar = document.querySelector('.slidesSidebarList')
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-movable="true"]'
      )]
      const distinct = thumbnails.filter((thumbnail, index) =>
        thumbnails.findIndex((candidate) =>
          candidate.dataset.logicalSlideIndex === thumbnail.dataset.logicalSlideIndex
        ) === index
      )
      if (
        !detail || sidebar?.getAttribute('aria-busy') !== 'false' || distinct.length < 2
      ) return null
      distinct[0].scrollIntoView({ block: 'center' })
      const targetGroup = thumbnails.filter((thumbnail) =>
        thumbnail.dataset.logicalSlideIndex === distinct[0].dataset.logicalSlideIndex
      )
      const activeTarget = targetGroup.at(-1)
      if (!(activeTarget instanceof HTMLButtonElement)) return null
      activeTarget.scrollIntoView({ block: 'center' })
      return {
        baseRevision: detail.sourceRevision,
        logicalSlideIndex: distinct[0].dataset.logicalSlideIndex,
        activePageIndex: activeTarget.dataset.pageIndex,
        activePhysicalOrdinal: targetGroup.indexOf(activeTarget),
        firstTitle: distinct[0].querySelector(
          '.slidesSidebarThumbnailTitle'
        )?.textContent?.trim() ?? '',
        secondTitle: distinct[1].querySelector(
          '.slidesSidebarThumbnailTitle'
        )?.textContent?.trim() ?? ''
      }
    })()`,
    { timeoutMs: 5_000, description: 'two settled provider-owned slides for reorder' }
  )
}

function readVisibleThumbnailCenter(client, logicalSlideIndex, pageIndex) {
  return waitForCdpValue(
    client,
    `(() => {
      const thumbnail = document.querySelector(
        '.slidesSidebarThumbnail[data-logical-slide-index="${logicalSlideIndex}"]' +
        '[data-page-index="${pageIndex}"]'
      )
      if (!(thumbnail instanceof HTMLElement)) return null
      const bounds = thumbnail.getBoundingClientRect()
      const x = bounds.left + bounds.width / 2
      const y = bounds.top + bounds.height / 2
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null
      const hit = document.elementFromPoint(x, y)
      return hit instanceof Element && thumbnail.contains(hit) ? { x, y } : null
    })()`,
    { timeoutMs: 3_000, description: 'visible slide thumbnail for reorder' }
  )
}

async function dispatchContextMenu(client, point) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...point,
    button: 'right',
    buttons: 2,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    ...point,
    button: 'right',
    buttons: 0,
    clickCount: 1
  })
  await waitForCdpValue(
    client,
    `document.querySelector('.slidesSidebarContextMenu') instanceof HTMLElement`,
    { timeoutMs: 3_000, description: 'slide context menu for reorder' }
  )
}

function readContextActionPoint(client, action, description) {
  return waitForCdpValue(
    client,
    `(() => {
      const button = document.querySelector(
        '.slidesSidebarContextMenu button[data-action="${action}"]'
      )
      if (!(button instanceof HTMLButtonElement) || button.disabled) return null
      const bounds = button.getBoundingClientRect()
      return {
        x: bounds.left + bounds.width / 2,
        y: bounds.top + bounds.height / 2
      }
    })()`,
    { timeoutMs: 5_000, description }
  )
}

async function dispatchPrimaryClick(client, point) {
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...point,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    ...point,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
}

async function undoSlideEdit(client) {
  await focusDocumentHistoryOwner(client)
  await dispatchKey(client, {
    key: 'z',
    code: 'KeyZ',
    windowsVirtualKeyCode: 90,
    modifiers: process.platform === 'darwin' ? 4 : 2
  })
}

export async function focusDocumentHistoryOwner(client) {
  await evaluateCdp(client, `(() => {
    const owner = document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    ) ?? document.querySelector('[data-testid="document-preview"]')
    if (!(owner instanceof HTMLElement)) {
      throw new Error('Missing Document history owner')
    }
    owner.focus({ preventScroll: true })
  })()`)
  await waitForCdpValue(
    client,
    `document.activeElement === document.querySelector(
      'textarea[data-testid="document-input-bridge"]'
    ) || document.activeElement === document.querySelector(
      '[data-testid="document-preview"]'
    )`,
    { timeoutMs: 3_000, description: 'Document history owner focus' }
  )
}

async function waitForSlideOrder(
  client,
  {
    revision,
    firstTitle,
    secondTitle,
    activeTitle,
    activePhysicalOrdinal,
    description
  }
) {
  try {
    return await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const sidebar = document.querySelector('.slidesSidebarList')
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-movable="true"]'
      )]
      const distinct = thumbnails.filter((thumbnail, index) =>
        thumbnails.findIndex((candidate) =>
          candidate.dataset.logicalSlideIndex === thumbnail.dataset.logicalSlideIndex
        ) === index
      )
      const titles = distinct.map((thumbnail) =>
        thumbnail.querySelector('.slidesSidebarThumbnailTitle')
          ?.textContent?.trim() ?? ''
      )
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      const activeGroup = active instanceof HTMLElement
        ? thumbnails.filter((thumbnail) =>
            thumbnail.dataset.logicalSlideIndex === active.dataset.logicalSlideIndex
          )
        : []
      const currentIdentityMatches = ${JSON.stringify(activeTitle ?? null)} === null || (
        active instanceof HTMLElement &&
        active.querySelector('.slidesSidebarThumbnailTitle')
          ?.textContent?.trim() === ${JSON.stringify(activeTitle ?? null)} &&
        activeGroup.indexOf(active) === ${activePhysicalOrdinal ?? -1}
      )
      return detail?.sourceRevision === ${revision} &&
        detail.compileStatus === 'success' &&
        detail.previewSourceRevision === detail.sourceRevision +
          (detail.compileInputVariant === 'canonical' ? 0 : 1) &&
        sidebar?.getAttribute('aria-busy') === 'false' &&
        titles[0] === ${JSON.stringify(firstTitle)} &&
        titles[1] === ${JSON.stringify(secondTitle)} &&
        currentIdentityMatches
    })()`,
      { timeoutMs: 20_000, description }
    )
  } catch (error) {
    const diagnostic = await evaluateCdp(client, `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-logical-slide-index]'
      )]
      const distinct = thumbnails.filter((thumbnail, index) =>
        thumbnails.findIndex((candidate) =>
          candidate.dataset.logicalSlideIndex === thumbnail.dataset.logicalSlideIndex
        ) === index
      )
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      const activeGroup = active instanceof HTMLElement
        ? thumbnails.filter((thumbnail) =>
            thumbnail.dataset.logicalSlideIndex === active.dataset.logicalSlideIndex
          )
        : []
      return {
        revision: detail?.sourceRevision ?? null,
        compileStatus: detail?.compileStatus ?? null,
        titles: distinct.slice(0, 5).map((thumbnail) => ({
          title: thumbnail.querySelector('.slidesSidebarThumbnailTitle')
            ?.textContent?.trim() ?? '',
          logicalSlideIndex: thumbnail.dataset.logicalSlideIndex,
          movable: thumbnail.dataset.movable
        })),
        activeTitle: active?.querySelector('.slidesSidebarThumbnailTitle')
          ?.textContent?.trim() ?? null,
        activeLogicalSlideIndex: active instanceof HTMLElement
          ? active.dataset.logicalSlideIndex
          : null,
        activePhysicalOrdinal: active instanceof HTMLElement
          ? activeGroup.indexOf(active)
          : null,
        selectedRange: detail?.selectedSourceRange
          ? [
              detail.selectedSourceRange.start.offset,
              detail.selectedSourceRange.end.offset
            ]
          : null,
        recentSelections: window.__tylinaBenchmark.events.slice(-8).map(({ detail }) => ({
          revision: detail.sourceRevision,
          previewRevision: detail.previewSourceRevision,
          range: detail.selectedSourceRange
            ? [
                detail.selectedSourceRange.start.offset,
                detail.selectedSourceRange.end.offset
              ]
            : null
        }))
      }
    })()`)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; ` +
      `filmstrip=${JSON.stringify(diagnostic)}`
    )
  }
}
