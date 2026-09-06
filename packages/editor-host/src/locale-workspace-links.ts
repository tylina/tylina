export const WORKSPACE_LINKS_EN = {
  'links.open': 'Open from URL…', 'links.share': 'Workspace links…',
  'links.openTitle': 'Open a workspace', 'links.shareTitle': 'Workspace links',
  'links.description': 'Open a public repository, a remote file, or a Tylina workspace link.',
  'links.platform': 'Platform', 'links.fromLink': 'From a link', 'links.site': 'GitLab site',
  'links.repository': 'Repository path or URL', 'links.options': 'Branch and main file',
  'links.url': 'Repository or workspace URL', 'links.ref': 'Branch, tag or commit (optional)',
  'links.main': 'Main file (optional)', 'links.mainHint': 'Relative to the repository root, for example examples/simple.typ. You can also select it after opening.',
  'links.submit': 'Open workspace', 'links.cancel': 'Cancel', 'links.opening': 'Opening workspace…',
  'links.progress': 'Downloading files: {completed} / {total}', 'links.copy': 'Copy link',
  'links.local': 'Continue editing in this browser', 'links.localHint': 'This address opens your local working copy. It only works in this browser on this device.',
  'links.remote': 'Share the remote revision', 'links.remoteHint': 'Anyone with access to the repository can open this commit. Your unpublished local changes are not included.',
  'links.cancelled': 'The current document stayed open. Resolve any save issue, then try again.'
} as const

export const WORKSPACE_LINKS_ZH = {
  'links.open': '从链接打开…', 'links.share': '工作区链接…',
  'links.openTitle': '打开工作区', 'links.shareTitle': '工作区链接',
  'links.description': '打开公开仓库、远程文件或 Tylina 工作区链接。',
  'links.platform': '平台', 'links.fromLink': '使用链接', 'links.site': 'GitLab 站点',
  'links.repository': '仓库路径或链接', 'links.options': '分支与主文件',
  'links.url': '仓库或工作区链接', 'links.ref': '分支、标签或提交（可选）',
  'links.main': '主文件（可选）', 'links.mainHint': '相对于仓库根目录，例如 examples/simple.typ。也可以打开后再选择。',
  'links.submit': '打开工作区', 'links.cancel': '取消', 'links.opening': '正在打开工作区…',
  'links.progress': '正在下载文件：{completed} / {total}', 'links.copy': '复制链接',
  'links.local': '在此浏览器中继续编辑', 'links.localHint': '此地址打开本地工作副本，只适用于这台设备的当前浏览器。',
  'links.remote': '分享远程版本', 'links.remoteHint': '能够访问仓库的人都可以打开这个提交。尚未发布的本地修改不会包含在链接里。',
  'links.cancelled': '当前文档保持打开。请处理保存问题后重试。'
} satisfies Record<keyof typeof WORKSPACE_LINKS_EN, string>
