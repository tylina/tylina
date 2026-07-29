import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'

export async function verifyDocumentCursorSemantics(client) {
  await waitForCdpValue(
    client,
    `Boolean(
      document.querySelector('.documentSurface[data-preview-kind="typst"]') &&
      document.querySelector('.typstPage')
    )`,
    { timeoutMs: 3_000, description: 'editable Document cursor surface' }
  )
  const cursors = await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentSurface[data-preview-kind="typst"]')
    const page = document.querySelector('.typstPage')
    if (!(surface instanceof HTMLElement) || !(page instanceof HTMLElement)) {
      throw new Error('Missing editable Document cursor target')
    }
    return {
      surface: getComputedStyle(surface).cursor,
      page: getComputedStyle(page).cursor
    }
  })()`)
  if (cursors.surface !== 'text' || cursors.page !== 'text') {
    throw new Error(
      `Document must expose an editing cursor; received ${JSON.stringify(cursors)}`
    )
  }
  return cursors
}
