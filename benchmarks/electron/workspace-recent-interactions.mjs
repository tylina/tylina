import {
  evaluateCdp,
  waitForCdpValue
} from './cdp-client.mjs'

export async function verifySameDirectoryRecentEntrySwitch(client) {
  const initial = await readRecentEntryState(client)
  assertRecentEntryState(initial, {
    activeKind: 'file',
    inactiveKind: 'workspace'
  })

  await clickRecentEntry(client, 'workspace')
  let folder
  try {
    folder = await waitForCdpValue(
      client,
      `(() => {
        const empty = document.querySelector('[data-testid="workspace-empty-document"]')
        const preview = document.querySelector('.typstIncrementalSvgRoot')
        const fileTreeRows = document.querySelectorAll('[data-workspace-tree-row]').length
        if (!empty || preview || fileTreeRows < 1) {
          return null
        }
        return {
          emptyPreviewKind: empty.dataset.previewKind ?? null,
          fileTreeRows
        }
      })()`,
      {
        timeoutMs: 15_000,
        description: 'the Folder recent to replace the standalone-file preview'
      }
    )
  } catch (error) {
    const snapshot = await readWorkspaceSurfaceState(client)
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; ` +
      `workspace state: ${JSON.stringify(snapshot)}`
    )
  }
  if (folder.emptyPreviewKind !== 'workspace-empty' || folder.fileTreeRows < 1) {
    throw new Error(`Folder recent did not expose its workspace: ${JSON.stringify(folder)}`)
  }

  await toggleSidebarView(client)
  const folderRecent = await waitForCdpValue(
    client,
    `(() => {
      const file = document.querySelector('.workspaceRecentButton[data-recent-kind="file"]')
      const workspace = document.querySelector(
        '.workspaceRecentButton[data-recent-kind="workspace"]'
      )
      if (!file || !workspace) return null
      return {
        file: {
          active: file.dataset.active,
          disabled: file.disabled
        },
        workspace: {
          active: workspace.dataset.active,
          disabled: workspace.disabled
        }
      }
    })()`,
    {
      timeoutMs: 15_000,
      description: 'the recent list after opening the Folder'
    }
  )
  assertRecentEntryState(folderRecent, {
    activeKind: 'workspace',
    inactiveKind: 'file'
  })

  await clickRecentEntry(client, 'file')
  const restored = await waitForCdpValue(
    client,
    `(() => {
      const root = document.querySelector('[data-testid="tylina-root"]')
      const file = document.querySelector('.workspaceRecentButton[data-recent-kind="file"]')
      const workspace = document.querySelector(
        '.workspaceRecentButton[data-recent-kind="workspace"]'
      )
      if (
        file?.dataset.active !== 'true' ||
        !file?.disabled ||
        workspace?.dataset.active !== 'false' ||
        workspace?.disabled ||
        document.querySelector('[data-testid="workspace-empty-document"]') ||
        root?.dataset.compileStatus !== 'success' ||
        !document.querySelector('.typstIncrementalSvgRoot svg')
      ) {
        return null
      }
      return {
        activeKind: 'file',
        compileStatus: root.dataset.compileStatus,
        previewKind: root.dataset.previewKind ?? null
      }
    })()`,
    {
      timeoutMs: 60_000,
      description: 'the standalone-file recent to restore its compiled preview'
    }
  )

  return {
    initial,
    folder,
    folderRecent,
    restored
  }
}

async function readRecentEntryState(client) {
  return evaluateCdp(client, `(() => Object.fromEntries(
    [...document.querySelectorAll('.workspaceRecentButton')].map((button) => [
      button.dataset.recentKind,
      {
        active: button.dataset.active,
        disabled: button.disabled,
        title: button.title
      }
    ])
  ))()`)
}

async function readWorkspaceSurfaceState(client) {
  return evaluateCdp(client, `(() => ({
    recent: Object.fromEntries(
      [...document.querySelectorAll('.workspaceRecentButton')].map((button) => [
        button.dataset.recentKind,
        {
          active: button.dataset.active,
          disabled: button.disabled,
          title: button.title
        }
      ])
    ),
    empty: Boolean(document.querySelector('[data-testid="workspace-empty-document"]')),
    preview: Boolean(document.querySelector('.typstIncrementalSvgRoot')),
    fileTreeRows: document.querySelectorAll('[data-workspace-tree-row]').length,
    bodyText: document.body?.innerText?.slice(0, 600) ?? null
  }))()`)
}

function assertRecentEntryState(state, { activeKind, inactiveKind }) {
  if (
    state?.[activeKind]?.active !== 'true' ||
    !state?.[activeKind]?.disabled ||
    state?.[inactiveKind]?.active !== 'false' ||
    state?.[inactiveKind]?.disabled
  ) {
    throw new Error(`Unexpected recent-entry state: ${JSON.stringify(state)}`)
  }
}

async function clickRecentEntry(client, kind) {
  const clicked = await evaluateCdp(
    client,
    `(() => {
      const button = document.querySelector(
        '.workspaceRecentButton[data-recent-kind="${kind}"]'
      )
      if (!button || button.disabled) return false
      button.click()
      return true
    })()`
  )
  if (!clicked) {
    throw new Error(`Could not click the ${kind} recent entry`)
  }
}

async function toggleSidebarView(client) {
  const clicked = await evaluateCdp(
    client,
    `(() => {
      const button = document.querySelector('[data-sidebar-view-toggle]')
      if (!button) return false
      button.click()
      return true
    })()`
  )
  if (!clicked) {
    throw new Error('Could not switch the workspace sidebar back to the recent list')
  }
}
