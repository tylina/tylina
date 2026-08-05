import { waitForCdpValue } from './cdp-client.mjs'

const PRIMARY_MODIFIER = {
  control: 2,
  meta: 4
}
export const AGENT_LINKED_SOURCE_WAIT_MS = {
  anchor: 10_000,
  mode: 15_000,
  surface: 30_000
}

export async function openAgentWorkspaceLinkInSource(
  client,
  { platform = process.platform } = {}
) {
  const point = await waitForCdpValue(client, `(() => {
    const link = document.querySelector(
      '.workspaceAgentMessage[data-role="agent"] a[href="main.typ"]'
    )
    if (!link) return null
    link.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' })
    const rect = link.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    const hit = document.elementFromPoint(x, y)
    return hit && (hit === link || link.contains(hit)) ? { x, y } : null
  })()`, {
    timeoutMs: AGENT_LINKED_SOURCE_WAIT_MS.anchor,
    description: 'the linked workspace anchor before modifier-click'
  })
  const modifiers = platform === 'darwin'
    ? PRIMARY_MODIFIER.meta
    : PRIMARY_MODIFIER.control
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: point.x,
    y: point.y,
    modifiers
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 1,
    clickCount: 1,
    modifiers
  })
  await client.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: point.x,
    y: point.y,
    button: 'left',
    buttons: 0,
    clickCount: 1,
    modifiers
  })
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('[data-testid="tylina-root"].mode-split'))`,
    {
      timeoutMs: AGENT_LINKED_SOURCE_WAIT_MS.mode,
      description: 'linked Source mode after modifier-click'
    }
  )
  await waitForCdpValue(
    client,
    `Boolean(
      document.querySelector('.sourcePaneShell') &&
      !document.querySelector('.workspaceAgentLinkPopover')
    )`,
    {
      timeoutMs: AGENT_LINKED_SOURCE_WAIT_MS.surface,
      description: 'the linked Source surface after mode transition'
    }
  )
}
