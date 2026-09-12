import { useI18n } from '../app/locale'
const en = {
  emptyTitle: 'No Git commits yet',
  emptyDescription: 'Stage changes and create your first commit in the Git panel. Automatic edit history is kept separately.',
  openGit: 'Open Git panel', noMatches: 'No loaded commits match this search.', clearSearch: 'Clear search',
  loadingHistory: 'Loading commits…', emptyList: 'Your commits will appear here.'
}
const zh: typeof en = {
  emptyTitle: '还没有 Git 提交',
  emptyDescription: '在 Git 面板中暂存改动并创建首个提交。自动保存的编辑历史单独保留。',
  openGit: '打开 Git 面板', noMatches: '已加载的提交中没有匹配结果。', clearSearch: '清空搜索',
  loadingHistory: '正在读取提交…', emptyList: '提交后会显示在这里。'
}
export function useGitHistoryLocale() { return useI18n().locale === 'zh-CN' ? zh : en }
