import { useI18n } from '../app/locale'
const en = {
  title: 'Git', initialize: 'Initialize Git', initializeHint: 'Record named commits for this workspace. Your files stay in this browser.',
  staged: 'Staged changes', unstaged: 'Changes', stage: 'Stage', unstage: 'Unstage', stageAll: 'Stage all changes', unstageAll: 'Unstage all changes',
  added: 'Added', modified: 'Modified', deleted: 'Deleted', clean: 'No changes', message: 'Commit message', commit: 'Commit staged changes',
  commitHint: 'Commits stay local until you push.', local: 'Local repository', pending: 'Local commits', push: 'Push',
  pushing: 'Pushing commits…', refresh: 'Refresh changes', loading: 'Reading changes…', close: 'Close', cancel: 'Cancel',
  author: 'Commit author', name: 'Name', email: 'Email', editAuthor: 'Edit commit author',
  connect: 'Connect GitHub', disconnect: 'Disconnect GitHub', token: 'Personal access token',
  tokenHint: 'Stored for this browser session. Choose this repository and grant Contents read and write access.',
  createToken: 'Create a token on GitHub', connecting: 'Connecting…', account: 'GitHub account',
  compare: 'Compare changes', before: 'Before', after: 'After', binary: 'Binary file', absent: 'Absent',
  stagedVersion: 'HEAD → staged', workingVersion: 'Staged → working copy', same: 'Only the file mode or byte encoding changed.',
  large: 'This file is too large for an inline comparison.', selected: 'selected changes',
  disconnected: 'Connect your account to push. You can edit and commit without signing in.'
}
const zh: typeof en = {
  title: 'Git', initialize: '启用 Git', initializeHint: '为当前工作区记录有名称的提交。文件继续保存在此浏览器中。',
  staged: '已暂存的改动', unstaged: '未暂存的改动', stage: '暂存', unstage: '取消暂存', stageAll: '暂存全部改动', unstageAll: '取消全部暂存',
  added: '新增', modified: '修改', deleted: '删除', clean: '没有改动', message: '提交说明', commit: '提交已暂存的改动',
  commitHint: '提交先保存在本地，推送后才会同步到远端。', local: '本地仓库', pending: '未推送的提交', push: '推送',
  pushing: '正在推送提交…', refresh: '刷新改动', loading: '正在读取改动…', close: '关闭', cancel: '取消',
  author: '提交作者', name: '姓名', email: '邮箱', editAuthor: '编辑提交作者',
  connect: '连接 GitHub', disconnect: '断开 GitHub', token: '个人访问令牌',
  tokenHint: '令牌仅保存在当前浏览器会话中。请选择此仓库，并授予 Contents 读写权限。',
  createToken: '在 GitHub 创建令牌', connecting: '正在连接…', account: 'GitHub 账户',
  compare: '比较改动', before: '之前', after: '之后', binary: '二进制文件', absent: '不存在',
  stagedVersion: 'HEAD → 暂存版本', workingVersion: '暂存版本 → 当前工作区', same: '仅文件模式或字节编码发生变化。',
  large: '此文件过大，无法在此直接比较。', selected: '选中的改动',
  disconnected: '连接账户后可推送。编辑和本地提交无需登录。'
}
export function useGitLocale() { return useI18n().locale === 'zh-CN' ? zh : en }
