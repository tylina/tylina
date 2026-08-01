import { delay, evaluateCdp } from './cdp-client.mjs'

export async function verifySourceLensEdgeResize(client) {
  const steps = [
    { edge: 'east', deltaX: 24, deltaY: 0, axis: 'grow-width' },
    { edge: 'west', deltaX: 12, deltaY: 0, axis: 'shrink-width' }
  ]
  const results = []
  for (const step of steps) {
    results.push(await dragSourceLensEdge(client, step))
  }
  const vertical = await readSourceLensResizeGeometry(client, 'south')
  const topSpace = vertical.lens.top - vertical.bounds.top
  const bottomSpace = vertical.bounds.bottom - vertical.lens.bottom
  const growDistance = Math.min(
    30,
    Math.floor(Math.max(topSpace, bottomSpace) - 2)
  )
  if (growDistance < 8) {
    throw new Error('Source Lens has no visible vertical edge resize space')
  }
  const shrinkDistance = Math.max(7, Math.min(15, growDistance))
  const verticalSteps = bottomSpace >= topSpace
    ? [
        { edge: 'south', deltaX: 0, deltaY: growDistance, axis: 'grow-height' },
        { edge: 'north', deltaX: 0, deltaY: shrinkDistance, axis: 'shrink-height' }
      ]
    : [
        { edge: 'north', deltaX: 0, deltaY: -growDistance, axis: 'grow-height' },
        { edge: 'south', deltaX: 0, deltaY: -shrinkDistance, axis: 'shrink-height' }
      ]
  for (const step of verticalSteps) {
    results.push(await dragSourceLensEdge(client, step))
  }
  const state = await evaluateCdp(client, `(() => {
    const latest = window.__tylinaBenchmark.lastEvent?.detail
    const editor = document.querySelector(
      '[data-testid="source-lens-monaco-editor"]'
    )
    return {
      revision: latest?.sourceRevision ?? null,
      selectionStart: latest?.selectedSourceRange?.start.offset ?? null,
      selectionEnd: latest?.selectedSourceRange?.end.offset ?? null,
      ownedFocus: Boolean(editor?.contains(document.activeElement))
    }
  })()`)
  if (!state.ownedFocus) {
    throw new Error('Source Lens edge resize lost Monaco focus')
  }
  return {
    verifiedEdges: results.map((result) => result.edge),
    state
  }
}

async function dragSourceLensEdge(client, { edge, deltaX, deltaY, axis }) {
  const before = await readSourceLensResizeGeometry(client, edge)
  const x = before.handle.left + before.handle.width / 2
  const y = before.handle.top + before.handle.height / 2
  const hitEdge = await evaluateCdp(client, `(() => {
    const hit = document.elementFromPoint(${x}, ${y})
    return hit?.getAttribute?.('data-source-lens-resize-edge') ??
      hit?.closest?.('[data-source-lens-resize-edge]')
        ?.getAttribute('data-source-lens-resize-edge') ?? null
  })()`)
  if (hitEdge !== edge) {
    throw new Error(
      `${edge} Source Lens edge is not pointer-hit-testable: ` +
      JSON.stringify({ x, y, hitEdge, before })
    )
  }
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x,
    y
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x,
    y,
    button: 'left',
    buttons: 1,
    clickCount: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: x + deltaX,
    y: y + deltaY,
    button: 'left',
    buttons: 1
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: x + deltaX,
    y: y + deltaY,
    button: 'left',
    buttons: 0,
    clickCount: 1
  })
  await delay(25)
  const after = await readSourceLensResizeGeometry(client, edge)
  assertSourceLensResizeAxis({
    edge,
    axis,
    before: before.lens,
    after: after.lens,
    details: { before, after }
  })
  return { edge, before: before.lens, after: after.lens }
}

function readSourceLensResizeGeometry(client, edge) {
  return evaluateCdp(client, `(() => {
    const lens = document.querySelector('[data-testid="source-lens"]')
    const editor = document.querySelector(
      '[data-testid="source-lens-monaco-editor"]'
    )
    const handle = document.querySelector(
      '[data-source-lens-resize-edge=${JSON.stringify(edge)}]'
    )
    const surface = lens?.closest('.documentSurface')
    if (!(lens instanceof HTMLElement) || !(editor instanceof HTMLElement) ||
      !(handle instanceof HTMLElement) ||
      !(surface instanceof HTMLElement)) {
      throw new Error('Source Lens ${edge} resize edge is missing')
    }
    const lensRect = lens.getBoundingClientRect()
    const handleRect = handle.getBoundingClientRect()
    const surfaceRect = surface.getBoundingClientRect()
    return {
      lens: {
        left: lensRect.left,
        top: lensRect.top,
        right: lensRect.right,
        bottom: lensRect.bottom,
        width: lensRect.width,
        height: lensRect.height
      },
      handle: {
        left: handleRect.left,
        top: handleRect.top,
        width: handleRect.width,
        height: handleRect.height
      },
      bounds: {
        top: surfaceRect.top + 8,
        bottom: surfaceRect.bottom - 8
      },
      style: lens.getAttribute('style'),
      editorStyle: editor.getAttribute('style'),
      editorMaxHeight: getComputedStyle(editor).maxHeight
    }
  })()`)
}

function assertSourceLensResizeAxis({ edge, axis, before, after, details }) {
  const close = (left, right) => Math.abs(left - right) <= 1
  const changed = (left, right) => Math.abs(left - right) >= 6
  const diagnostic = JSON.stringify({ edge, axis, before, after, details })
  if (axis === 'grow-width') {
    if (!changed(after.width, before.width) || after.width <= before.width ||
      !close(after.height, before.height) || !close(after.left, before.left)) {
      throw new Error(
        `${edge} edge did not grow width independently: ${diagnostic}`
      )
    }
    return
  }
  if (axis === 'shrink-width') {
    if (!changed(after.width, before.width) || after.width >= before.width ||
      !close(after.height, before.height) || !close(after.right, before.right)) {
      throw new Error(
        `${edge} edge did not shrink width with the opposite edge fixed: ` +
        diagnostic
      )
    }
    return
  }
  if (axis === 'grow-height') {
    const oppositeFixed = edge === 'north'
      ? close(after.bottom, before.bottom)
      : close(after.top, before.top)
    if (!changed(after.height, before.height) || after.height <= before.height ||
      !close(after.width, before.width) || !oppositeFixed) {
      throw new Error(
        `${edge} edge did not grow height independently: ${diagnostic}`
      )
    }
    return
  }
  const oppositeFixed = edge === 'north'
    ? close(after.bottom, before.bottom)
    : close(after.top, before.top)
  if (!changed(after.height, before.height) || after.height >= before.height ||
    !close(after.width, before.width) || !oppositeFixed) {
    throw new Error(
      `${edge} edge did not shrink height with the opposite edge fixed: ` +
      diagnostic
    )
  }
}
