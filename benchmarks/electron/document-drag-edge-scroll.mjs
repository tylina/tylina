import { evaluateCdp, waitForCdpValue, delay } from './cdp-client.mjs'

/** Hold a real pointer at the viewport edge; never assign scrollTop or scroll the destination page. */
export async function dragScrollToPoint(client, point, direction = 'down') {
  const edge = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    const bounds = surface.getBoundingClientRect()
    return { x: bounds.left + bounds.width / 2, y: ${direction === 'up' ? 'Math.max(bounds.top, 0) + 3' : 'Math.min(bounds.bottom, innerHeight) - 3'},
      scrollTop: surface.scrollTop }
  })()`)
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: edge.x, y: edge.y,
    button: 'left', buttons: 1 })
  const target = await waitForCdpValue(client, `(() => {
    const surface = document.querySelector('.documentSurface')
    const element = surface.querySelector('.typstPage[data-page-index="${point.pageIndex}"]')
    const page = window.__tylinaBenchmark.events.at(-1)?.detail?.pageMetadata?.find(p => p.pageIndex === ${point.pageIndex})
    if (!element || !page || ${direction === 'up' ? `surface.scrollTop >= ${edge.scrollTop} - 20` : `surface.scrollTop <= ${edge.scrollTop} + 20`}) return null
    const bounds = surface.getBoundingClientRect(), rect = element.getBoundingClientRect()
    const y = rect.top + (${point.pagePoint.y} / page.pageSize.height) * rect.height
    return y > bounds.top + 70 && y < Math.min(bounds.bottom, innerHeight) - 70
      ? { x: rect.left + (${point.pagePoint.x} / page.pageSize.width) * rect.width, y } : null
  })()`, { timeoutMs: 8000, description: 'pointer-edge autoscroll exposes next-page text' })
  // Move directly onto the revealed endpoint, outside the edge-scroll zone.
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y,
    button: 'left', buttons: 1 })
}

export async function assertDragScrollStopped(client) {
  const read = () => evaluateCdp(client, `document.querySelector('.documentSurface').scrollTop`)
  await delay(80)
  const before = await read()
  await delay(200)
  if (Math.abs(await read() - before) > 1) throw new Error('Document kept scrolling after pointer release')
}
