import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'

const EDGE_PADDING = 8
const GEOMETRY_TOLERANCE = 1

export async function verifyDocumentChromeLayout(client) {
  await waitForCdpValue(
    client,
    `Boolean(
      document.querySelector('.workspaceSidebar') &&
      document.querySelector('.documentChromeSurface') &&
      document.querySelector('.appTitlebarControls')
    )`,
    {
      timeoutMs: 3_000,
      description: 'Document chrome and workspace sidebar'
    }
  )

  const sidebarWasCollapsed = await evaluateCdp(
    client,
    `document.querySelector('.app')?.dataset.workspaceSidebarCollapsed === 'true'`
  )
  if (sidebarWasCollapsed) {
    await toggleWorkspaceSidebar(client)
    await waitForCdpValue(
      client,
      `document.querySelector('.app')?.dataset.workspaceSidebarCollapsed === 'false' &&
        document.querySelector('.workspaceSidebar')?.getBoundingClientRect().width > 0`,
      { timeoutMs: 3_000, description: 'expanded workspace sidebar' }
    )
  }
  await verifySingleFileFilesProjection(client)

  await dockDocumentChrome(client, 'left')
  const documentGeometry = await readDocumentChromeGeometry(client)
  assertDocumentChromeGeometry({
    ...documentGeometry,
    dock: 'left',
    requireSidebarAvoidance: true,
    requireSplitAvoidance: false
  })

  await clickModeButton(client)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.splitSurface .sourcePaneShell'))`,
    { timeoutMs: 3_000, description: 'Split source pane' }
  )
  await dockDocumentChrome(client, 'left')
  const splitLeftGeometry = await readDocumentChromeGeometry(client)
  assertDocumentChromeGeometry({
    ...splitLeftGeometry,
    dock: 'left',
    requireSidebarAvoidance: true,
    requireSplitAvoidance: true
  })

  await dockDocumentChrome(client, 'right')
  const splitRightGeometry = await readDocumentChromeGeometry(client)
  assertDocumentChromeGeometry({
    ...splitRightGeometry,
    dock: 'right',
    requireSidebarAvoidance: true,
    requireSplitAvoidance: true
  })

  await clickModeButton(client)
  await waitForCdpValue(
    client,
    `!document.querySelector('.splitSurface') &&
      Boolean(document.querySelector('.documentChromeSurface')) &&
      Boolean(document.querySelector('.typst-page'))`,
    {
      timeoutMs: 3_000,
      description: 'Document-only preview after chrome layout check'
    }
  )
  if (sidebarWasCollapsed) {
    await toggleWorkspaceSidebar(client)
    await waitForCdpValue(
      client,
      `document.querySelector('.app')?.dataset.workspaceSidebarCollapsed === 'true'`,
      { timeoutMs: 3_000, description: 'restored collapsed workspace sidebar' }
    )
  }

  return {
    documentLeft: documentGeometry.document.left,
    sidebarRight: documentGeometry.sidebar.right,
    splitDocumentLeft: splitLeftGeometry.document.left,
    splitSourceRight: splitLeftGeometry.source.right,
    splitHandleRight: splitLeftGeometry.handle.right
  }
}

async function verifySingleFileFilesProjection(client) {
  const hasFileTree = await evaluateCdp(
    client,
    `Boolean(document.querySelector('.workspaceFileTree'))`
  )
  if (hasFileTree) return

  await evaluateCdp(client, `(() => {
    const button = document.querySelector('[data-sidebar-view-toggle]')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Workspaces/Files view toggle')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `Boolean(document.querySelector('.workspaceFileTree'))`,
    { timeoutMs: 3_000, description: 'the single-file Files projection' }
  )
  const projection = await evaluateCdp(client, `(() => ({
    mode: document.querySelector('[data-testid="tylina-root"]')?.className ?? '',
    fileCount: document.querySelectorAll('.workspaceFileButton').length,
    mainCount: document.querySelectorAll(
      '.workspaceFileButton[data-main="true"]'
    ).length,
    createActionCount: document.querySelectorAll(
      '.workspaceFileTreeCreateButton'
    ).length,
    sourceVisible: Boolean(document.querySelector('.sourcePaneShell'))
  }))()`)
  if (
    !projection.mode.includes('mode-document') ||
    projection.fileCount !== 1 ||
    projection.mainCount !== 1 ||
    projection.createActionCount !== 0 ||
    projection.sourceVisible
  ) {
    throw new Error(
      `Unexpected single-file Files projection: ${JSON.stringify(projection)}`
    )
  }

  await evaluateCdp(
    client,
    `document.querySelector('[data-sidebar-view-toggle]')?.click()`
  )
  await waitForCdpValue(
    client,
    `!document.querySelector('.workspaceFileTree')`,
    { timeoutMs: 3_000, description: 'the restored single-file Workspaces view' }
  )
}

export function assertDocumentChromeGeometry({
  dock,
  document,
  controls,
  sidebar,
  source,
  handle,
  requireSidebarAvoidance,
  requireSplitAvoidance
}) {
  if (requireSidebarAvoidance) {
    assertAtLeast(
      document.left,
      sidebar.right - GEOMETRY_TOLERANCE,
      'Document chrome must not overlap the workspace sidebar'
    )
  }
  if (requireSplitAvoidance) {
    assertAtLeast(
      document.left,
      source.right - GEOMETRY_TOLERANCE,
      'Document chrome must not overlap the Split source pane'
    )
    assertAtLeast(
      document.left,
      handle.right - GEOMETRY_TOLERANCE,
      'Document chrome must start after the Split resize handle'
    )
  }
  if (dock === 'left') {
    assertNear(
      controls.left,
      document.left + EDGE_PADDING,
      'Left-docked controls must follow the Document left edge'
    )
  } else {
    assertNear(
      controls.right,
      document.right - EDGE_PADDING,
      'Right-docked controls must follow the Document right edge'
    )
  }
}

async function dockDocumentChrome(client, dock) {
  await evaluateCdp(client, `(() => {
    const surface = document.querySelector('.documentChromeSurface')
    if (!surface) throw new Error('Missing Document chrome surface')
    const rect = surface.getBoundingClientRect()
    surface.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      clientX: ${dock === 'left' ? 'rect.left + 20' : 'rect.right - 20'},
      clientY: rect.top + 20
    }))
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('.appTitlebar')?.dataset.dock === ${JSON.stringify(dock)}`,
    { timeoutMs: 3_000, description: `${dock}-docked Document chrome` }
  )
}

async function clickModeButton(client) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.modeButton')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing Document/Split mode button')
    }
    button.click()
  })()`)
}

async function toggleWorkspaceSidebar(client) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelector('.workspaceSidebarTopToggle')
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing workspace sidebar toggle')
    }
    button.click()
  })()`)
}

function readDocumentChromeGeometry(client) {
  return evaluateCdp(client, `(() => {
    const readRect = (selector) => {
      const element = document.querySelector(selector)
      if (!element) throw new Error(\`Missing chrome layout element: \${selector}\`)
      const rect = element.getBoundingClientRect()
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height
      }
    }
    return {
      document: readRect('.documentChromeSurface'),
      controls: readRect('.appTitlebarControls'),
      sidebar: readRect('.workspaceSidebar'),
      source: document.querySelector('.sourcePaneShell')
        ? readRect('.sourcePaneShell')
        : { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 },
      handle: document.querySelector('.splitResizeHandle')
        ? readRect('.splitResizeHandle')
        : { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 }
    }
  })()`)
}

function assertNear(actual, expected, message) {
  if (Math.abs(actual - expected) > GEOMETRY_TOLERANCE) {
    throw new Error(`${message}: expected ${expected}, received ${actual}`)
  }
}

function assertAtLeast(actual, minimum, message) {
  if (actual < minimum) {
    throw new Error(`${message}: expected at least ${minimum}, received ${actual}`)
  }
}
