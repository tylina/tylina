import { writeFile } from 'node:fs/promises'

import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'

export async function reviewWorkspaceAgentPicker({
  client,
  screenshotPath
}) {
  await evaluateCdp(
    client,
    `document.querySelector(
      '.workspaceAgentDockActions button[aria-label="New conversation"], ' +
      '.workspaceAgentDockActions button[aria-label="新建会话"]'
    )?.click()`
  )
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.workspaceAgentPicker'))`,
    { timeoutMs: 3_000, description: 'the new-conversation Agent picker' }
  )
  const layout = await evaluateCdp(client, `(() => {
    const dock = document.querySelector('.workspaceAgentDock')
    const picker = document.querySelector('.workspaceAgentPicker')
    const choices = [...(
      picker?.querySelectorAll('.workspaceAgentPickerChoice') ?? []
    )]
    const manageFrame = picker?.querySelector(
      '.workspaceAgentPickerManageFrame'
    )
    const manageButton = picker?.querySelector(
      '.workspaceAgentPickerManage'
    )
    const docsLink = picker?.querySelector('.workspaceAgentPickerDocs')
    const dockRect = dock?.getBoundingClientRect()
    const pickerRect = picker?.getBoundingClientRect()
    const manageFrameRect = manageFrame?.getBoundingClientRect()
    const manageButtonRect = manageButton?.getBoundingClientRect()
    const docsLinkRect = docsLink?.getBoundingClientRect()
    return {
      dock: dockRect ? {
        left: dockRect.left,
        top: dockRect.top,
        right: dockRect.right,
        bottom: dockRect.bottom
      } : null,
      picker: pickerRect ? {
        left: pickerRect.left,
        top: pickerRect.top,
        right: pickerRect.right,
        bottom: pickerRect.bottom,
        width: pickerRect.width,
        height: pickerRect.height
      } : null,
      choiceCount: choices.length,
      choiceOverflowX: choices.map(
        (choice) => choice.scrollWidth - choice.clientWidth
      ),
      pickerOverflowX: picker
        ? picker.scrollWidth - picker.clientWidth
        : null,
      hasFooter: Boolean(picker?.querySelector(':scope > footer')),
      hasManageConnections: Boolean(picker?.querySelector(
        '.workspaceAgentPickerManage'
      )),
      manageFrame: manageFrameRect ? {
        top: manageFrameRect.top,
        right: manageFrameRect.right,
        bottom: manageFrameRect.bottom
      } : null,
      manageButton: manageButtonRect ? {
        top: manageButtonRect.top,
        right: manageButtonRect.right,
        bottom: manageButtonRect.bottom
      } : null,
      docsLink: docsLinkRect ? {
        left: docsLinkRect.left,
        top: docsLinkRect.top,
        right: docsLinkRect.right,
        bottom: docsLinkRect.bottom
      } : null,
      focusedAgentId:
        document.activeElement?.getAttribute('data-agent-id') ?? null
    }
  })()`)
  assertWorkspaceAgentPickerLayout(layout)
  const screenshot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
    fromSurface: true
  })
  await writeFile(screenshotPath, Buffer.from(screenshot.data, 'base64'))
  await evaluateCdp(
    client,
    `document.querySelector('.workspaceAgentPickerClose')?.click()`
  )
  return layout
}

function assertWorkspaceAgentPickerLayout(layout) {
  if (
    !layout.dock ||
    !layout.picker ||
    layout.picker.left < layout.dock.left - 1 ||
    layout.picker.top < layout.dock.top - 1 ||
    layout.picker.right > layout.dock.right + 1 ||
    layout.picker.bottom > layout.dock.bottom + 1 ||
    layout.picker.width > 337 ||
    layout.picker.height > 441 ||
    layout.choiceCount < 1 ||
    layout.choiceOverflowX.some((overflow) => overflow > 1) ||
    layout.pickerOverflowX > 1 ||
    layout.hasFooter ||
    !layout.hasManageConnections ||
    !layout.manageFrame ||
    !layout.manageButton ||
    !layout.docsLink ||
    layout.docsLink.left < layout.manageButton.right - 1 ||
    layout.docsLink.right > layout.manageFrame.right + 1 ||
    Math.abs(
      (layout.docsLink.top + layout.docsLink.bottom) / 2 -
      (layout.manageButton.top + layout.manageButton.bottom) / 2
    ) > 1 ||
    !layout.focusedAgentId
  ) {
    throw new Error(
      `Unexpected Agent picker layout: ${JSON.stringify(layout)}`
    )
  }
}
