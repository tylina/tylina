import { dialog, type BrowserWindow, type IpcMain } from 'electron'
import { EXTERNAL_AGENT_CONNECTION_CHANNEL } from '@tylina/editor-host/external-agent-connection'
import { createExternalAgentConnections } from './external-connection'

export function registerExternalAgentConnectionIpc({ ipcMain, getWindow, ...dependencies }: {
  ipcMain: Pick<IpcMain, 'handle'>
  getWindow(): BrowserWindow | null
} & Pick<Parameters<typeof createExternalAgentConnections>[0], 'draftsDirPath' | 'rendererControl' | 'launch' | 'revoke'>) {
  const managers = new Map<number, ReturnType<typeof createManager>>()
  function createManager(window: BrowserWindow) {
    let chinese = false
    const connections = createExternalAgentConnections({ ...dependencies,
      async choose(request, connected) {
        chinese = request.locale === 'zh-CN'
        const result = await dialog.showMessageBox(window, {
          type: 'info', title: chinese ? '连接外部 Agent' : 'Connect external Agent',
          message: chinese ? '让外部 Agent 与你共同编辑' : 'Edit together with an external Agent',
          detail: (chinese
            ? '配置仅授权当前工作区。Agent 可读取选区、编辑、编译与导出；修改可以撤销。关闭应用或撤销连接后失效。配置包含访问凭据，请保留在本机。'
            : 'This configuration grants access to this workspace: selection, editing, compilation and export. Edits support Undo. Access ends when you revoke it or close Tylina. Keep the configuration private on this computer.')
            + `\n\n${request.workspaceRootPath}`,
          buttons: chinese
            ? [connected ? '导出新配置…' : '导出 MCP 配置…', ...(connected ? ['撤销连接'] : []), '取消']
            : [connected ? 'Export new configuration…' : 'Export MCP configuration…', ...(connected ? ['Revoke connection'] : []), 'Cancel'],
          defaultId: 0, cancelId: connected ? 2 : 1, noLink: true
        })
        return result.response === 0 ? 'export' : connected && result.response === 1 ? 'revoke' : 'cancel'
      },
      async destination() {
        const result = await dialog.showSaveDialog(window, {
          title: chinese ? '保存新的 MCP 配置文件' : 'Save a new MCP configuration file',
          defaultPath: 'tylina.mcp.json', filters: [{ name: 'MCP configuration', extensions: ['json'] }]
        })
        return result.canceled ? null : result.filePath ?? null
      }
    })
    return { connections, isChinese: () => chinese }
  }
  ipcMain.handle(EXTERNAL_AGENT_CONNECTION_CHANNEL, async (event, request) => {
    const owner = getWindow()
    if (!owner || owner.isDestroyed() || owner.webContents !== event.sender ||
      event.senderFrame !== event.sender.mainFrame) throw new Error('Editor window is unavailable')
    if (!managers.has(owner.id)) {
      const manager = createManager(owner)
      managers.set(owner.id, manager)
      owner.once('closed', () => {
        manager.connections.dispose()
        managers.delete(owner.id)
      })
    }
    const { connections, isChinese } = managers.get(owner.id)!
    try { await connections.manage(request) }
    catch (error) {
      if (owner.isDestroyed()) return
      const chinese = isChinese()
      await dialog.showMessageBox(owner, { type: 'error',
        message: chinese ? '无法导出连接配置' : 'Could not export connection configuration',
        detail: error instanceof Error && 'code' in error && error.code === 'EEXIST'
          ? (chinese ? '请选择一个新的文件名。现有文件不会被覆盖。' : 'Choose a new filename. Existing files are preserved.')
          : (chinese ? '请确认工作区仍然打开且目标目录可写，然后重试。' : 'Check that the workspace is still open and the destination is writable, then try again.') })
    }
  })
}
