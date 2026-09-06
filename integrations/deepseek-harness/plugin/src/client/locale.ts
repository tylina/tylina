export const en = { open: 'Open Tylina', close: 'Hide editor', title: 'Tylina', drafts: 'Browser drafts',
  session: 'Harness session', directory: 'Project subdirectory (optional)', choose: 'Choose a document project',
  hint: 'Edit files in this conversation’s working directory, or choose a project within it.',
  submit: 'Open project', change: 'Change project', chat: 'Focus this conversation', retry: 'Reconnect Agent tools',
  loading: 'Opening project…', noSession: 'Create or select a Harness session to open its document project.',
  create: 'New Harness session', cancel: 'Cancel', saveFailed: 'Resolve the document’s save issue before continuing.',
  dismiss: 'Dismiss message', resize: 'Resize document panel', popout: 'Open in separate window', dock: 'Return to sidebar',
  blocked: 'Allow pop-up windows for this site, then try again.',
  disconnected: 'The original Harness tab is no longer connected. Keep editing here or reopen Harness.' }
export const zh: typeof en = { open: '打开 Tylina', close: '隐藏编辑器', title: 'Tylina', drafts: '浏览器草稿',
  session: 'Harness 会话', directory: '项目子目录（可选）', choose: '选择文档项目',
  hint: '编辑此会话工作目录中的文件，也可以选择其中的文档项目子目录。',
  submit: '打开项目', change: '切换项目', chat: '聚焦此会话', retry: '重新连接 Agent 工具', loading: '正在打开项目…',
  noSession: '先创建或选择一个 Harness 会话，再打开其文档项目。', create: '新建 Harness 会话', cancel: '取消',
  saveFailed: '请先处理文档的保存问题，再继续操作。', dismiss: '关闭提示', resize: '调整文档侧栏宽度',
  popout: '在独立窗口打开', dock: '返回侧边栏', blocked: '请允许此站点打开弹出窗口，然后重试。',
  disconnected: '原来的 Harness 标签页已断开。可以在此继续编辑，或重新打开 Harness。' }
export type Translate = (key: keyof typeof en) => string
declare module '@deepseek-ai/dsh-client-ui-slots' { interface LocaleNamespaceMap { tylina: keyof typeof en } }
