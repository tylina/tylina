const messages = {
  openUrl: ['Open from URL…', '从链接打开…'], workspaceLinks: ['Workspace links…', '工作区链接…'],
  loading: ['Opening workspace…', '正在打开工作区…'],
  new: ['New', '新建'], open: ['Open…', '打开…'], importFolder: ['Import folder…', '导入文件夹…'],
  save: ['Save', '保存'], saveCopy: ['Save a copy…', '另存副本…'], downloadZip: ['Download ZIP', '下载 ZIP'],
  saved: ['Saved in this browser', '已保存到此浏览器'], unsaved: ['Unsaved changes', '未保存的修改'],
  find: ['Find', '查找'], split: ['Split', '双栏'], sidebar: ['Sidebar', '侧栏'], settings: ['Settings', '设置'],
  finishEditBeforeLeave: ['Finish the current edit before returning to the Tylina website.', '请先完成当前编辑，再返回 Tylina 官网。'],
  fonts: ['Fonts', '字体'], insert: ['Insert', '插入'], statistics: ['Statistics', '统计'],
  fileMenu: ['File', '文件'], toolsMenu: ['Tools', '工具'], mainMenu: ['Main menu', '主菜单'],
  templates: ['Templates', '模板'], browseTemplates: ['Browse templates…', '浏览模板…'],
  history: ['Version History', '版本历史'],
  presenter: ['Presenter mode', '演示者模式'],
  presenterPopupBlocked: ['Allow pop-up windows for Tylina, then start Presenter mode again.', '请允许 Tylina 打开弹出窗口，然后重新启动演示者模式。'],
  presenterWindowClosed: ['The audience window was closed.', '观众窗口已关闭。'],
  presenterWindowTimeout: ['The audience window could not load. Please try again.', '观众窗口未能加载，请重试。'],
  presenterFullscreen: ['Enter full screen', '进入全屏'],
  download: ['Download', '下载'],
  exportPdf: ['Export as PDF', '导出为 PDF'], exportTool: ['Export Tool…', '导出工具…'],
  helpMenu: ['Help', '帮助'], about: ['About Tylina', '关于 Tylina'], website: ['Tylina website', 'Tylina 官网'],
  helpPopupBlocked: ['Allow pop-up windows to open Help beside the embedded editor.', '请允许弹出窗口，以便在嵌入编辑器旁打开帮助。'],
  helpCopyMissing: ['This document was deleted from the local Help copy. Remove Tylina Help from Recents and open Help again to restore the original copy.',
    '本地帮助副本中的这篇文档已被删除。请从最近项目中删除“Tylina 帮助”，再重新打开帮助以恢复原始副本。'],
  recent: ['Open Recent', '最近打开'],
  copy: ['Copy', '复制'], cut: ['Cut', '剪切'], paste: ['Paste', '粘贴'],
  clipboardFailed: ['Could not copy this selection. Try the keyboard shortcut.', '无法复制当前选区，请尝试键盘快捷键。'],
  quickInsert: ['Quick Insert…', '快捷插入…'], math: ['Math…', '公式…'], table: ['Table…', '表格…'],
  mermaid: ['Diagram…', '图表…'], theorem: ['Theorem…', '定理…'], reuse: ['Reuse from document…', '复用本文内容…'],
  documentSetup: ['Document setup…', '文档设置…'], packages: ['Packages…', '包…'], slides: ['Slides', '幻灯片'],
  copyTitle: ['Save a copy', '另存副本'],
  copyDescription: ['Create a separate workspace saved in this browser. Use Download ZIP to keep a copy on your computer.',
    '在此浏览器中保存一份独立的工作区副本。使用“下载 ZIP”可以备份到电脑。'],
  cancel: ['Cancel', '取消'], close: ['Close', '关闭'], importContent: ['Import Content…', '导入内容…'],
  folder: ['Folder', '文件夹'], bytes: ['bytes', '字节'],
  storageFull: ['Browser storage is full. Download a ZIP to keep your current work, then free space and save again.',
    '浏览器存储空间已满。请先下载 ZIP 保留当前内容，再释放空间并重新保存。']
} as const

export type BrowserTranslationKey = keyof typeof messages
export function translateBrowser(key: BrowserTranslationKey): string {
  return messages[key][document.documentElement.lang.toLowerCase().startsWith('zh') ? 1 : 0]
}
