export type LocalePreference = 'system' | 'en' | 'zh-CN'
export type AppLocale = 'en' | 'zh-CN'

const en = {
  'menu.file': 'File',
  'menu.edit': 'Edit',
  'menu.undo': 'Undo',
  'menu.redo': 'Redo',
  'menu.formatDocument': 'Format Document',
  'menu.templates': 'Templates',
  'menu.tools': 'Tools',
  'menu.symbols': 'Symbol Picker…',
  'menu.fonts': 'Fonts…',
  'menu.profiling': 'Profiling…',
  'menu.statistics': 'Document Statistics…',
  'menu.export': 'Export',
  'menu.exportPdf': 'Export as PDF',
  'menu.exportTool': 'Export Tool…',
  'menu.view': 'View',
  'menu.prefixArea': 'Toggle Prefix Area',
  'menu.appearance': 'Appearance',
  'menu.language': 'Language',
  'menu.whitespace': 'Whitespace Hints',
  'menu.window': 'Window',
  'menu.system': 'System',
  'menu.light': 'Light',
  'menu.dark': 'Dark',
  'menu.english': 'English',
  'menu.chinese': '简体中文',
  'menu.off': 'Off',
  'menu.bubbleSymbols': 'Bubble: Symbols',
  'menu.bubbleColors': 'Bubble: Colors',
  'menu.openTemplates': 'Open Template Gallery...',
  'menu.noTemplates': 'No Favorite or Recent Templates',
  'workspace.workspaces': 'Workspaces',
  'workspace.files': 'Files',
  'workspace.open': 'Open workspaces',
  'workspace.close': 'Close workspaces',
  'workspace.search': 'Search {name}',
  'workspace.clearSearch': 'Clear search',
  'workspace.newDraft': 'New untitled',
  'workspace.openItem': 'Open Typst file or folder',
  'workspace.recent': 'Recent workspaces',
  'workspace.unsaved': 'Unsaved changes',
  'workspace.kindFolder': 'Folder',
  'workspace.kindFile': 'File',
  'workspace.kindDraft': 'Draft',
  'chrome.controls': 'Window controls',
  'chrome.modeTitle': 'Current mode: {mode}. Click to switch.',
  'chrome.modeLabel': 'Switch editor mode. Current mode: {mode}.',
  'tool.outline': 'Outline',
  'tool.symbols': 'Symbols',
  'tool.labels': 'Labels',
  'tool.loading': 'Loading…',
  'tool.none': 'No {name} found.',
  'tool.expand': 'Expand {name}',
  'tool.collapse': 'Collapse {name}',
  'tool.locations': '{count} locations',
  'font.title': 'Fonts',
  'font.count': '{count} Typst font families',
  'font.search': 'Search fonts',
  'font.copyName': 'Copy name',
  'font.copyStyle': 'Copy style setting',
  'font.copiedName': 'Font name copied',
  'font.copiedStyle': 'Style setting copied',
  'font.familyName': 'Typst family name',
  'font.select': 'Select a font family.',
  'font.loading': 'Loading fonts…',
  'profiling.title': 'Profiling',
  'profiling.collecting': 'Collecting a real Tinymist trace…',
  'profiling.opening': 'Opening the trace in Perfetto…',
  'profiling.runAgain': 'Run again',
  'statistics.title': 'Document Statistics',
  'statistics.collecting': 'Collecting real Tinymist document metrics…',
  'statistics.unavailable': 'Document statistics are unavailable',
  'statistics.session': 'Current session',
  'statistics.pages': 'Pages',
  'statistics.sourceLines': 'Source lines',
  'statistics.words': 'Words',
  'statistics.characters': 'Characters',
  'statistics.cjkCharacters': 'CJK characters',
  'symbol.browse': 'Browse',
  'symbol.pickerTitle': 'Symbol Picker',
  'symbol.draw': 'Draw',
  'symbol.search': 'Search',
  'symbol.all': 'All symbols',
  'symbol.unavailable': 'Symbols unavailable',
  'symbol.loading': 'Loading symbols…',
  'symbol.noMatches': 'No matching symbols.',
  'common.close': 'Close',
  'common.notReady': 'Tinymist is not ready'
} as const

export type TranslationKey = keyof typeof en

const zh: Record<TranslationKey, string> = {
  'menu.file': '文件', 'menu.edit': '编辑', 'menu.undo': '撤销', 'menu.redo': '重做',
  'menu.formatDocument': '格式化文档',
  'menu.templates': '模板', 'menu.tools': '工具', 'menu.symbols': '符号选择器…', 'menu.fonts': '字体…',
  'menu.profiling': '性能分析…', 'menu.export': '导出', 'menu.exportPdf': '导出为 PDF',
  'menu.statistics': '文档统计…',
  'menu.exportTool': '导出工具…', 'menu.view': '视图', 'menu.prefixArea': '显示/隐藏前置源码区',
  'menu.appearance': '外观',
  'menu.language': '语言', 'menu.whitespace': '空白提示', 'menu.window': '窗口',
  'menu.system': '跟随系统', 'menu.light': '浅色', 'menu.dark': '深色', 'menu.english': 'English',
  'menu.chinese': '简体中文', 'menu.off': '关闭', 'menu.bubbleSymbols': '气泡：符号',
  'menu.bubbleColors': '气泡：颜色', 'menu.openTemplates': '打开模板库…',
  'menu.noTemplates': '没有收藏或最近使用的模板', 'workspace.workspaces': '工作区',
  'workspace.files': '文件', 'workspace.open': '打开工作区侧栏', 'workspace.close': '关闭工作区侧栏',
  'workspace.search': '搜索{name}', 'workspace.clearSearch': '清除搜索',
  'workspace.newDraft': '新建未命名文档', 'workspace.openItem': '打开 Typst 文件或文件夹',
  'workspace.recent': '最近工作区', 'workspace.unsaved': '有未保存的更改',
  'workspace.kindFolder': '文件夹', 'workspace.kindFile': '文件', 'workspace.kindDraft': '草稿',
  'chrome.controls': '窗口控件', 'chrome.modeTitle': '当前模式：{mode}。点击切换。',
  'chrome.modeLabel': '切换编辑器模式。当前模式：{mode}。', 'tool.outline': '大纲',
  'tool.symbols': '符号', 'tool.labels': '标签', 'tool.loading': '正在加载…',
  'tool.none': '没有找到{name}。',
  'tool.expand': '展开{name}', 'tool.collapse': '收起{name}',
  'tool.locations': '{count} 个位置',
  'font.title': '字体',
  'font.count': '{count} 个 Typst 字体家族', 'font.search': '搜索字体',
  'font.copyName': '复制名称', 'font.copyStyle': '复制样式设置',
  'font.copiedName': '字体名称已复制', 'font.copiedStyle': '样式设置已复制',
  'font.familyName': 'Typst 字体家族名称', 'font.select': '请选择一个字体家族。',
  'font.loading': '正在加载字体…', 'profiling.title': '性能分析',
  'profiling.collecting': '正在收集真实 Tinymist trace…',
  'profiling.opening': '正在使用 Perfetto 打开 trace…',
  'profiling.runAgain': '重新运行', 'symbol.browse': '浏览', 'symbol.pickerTitle': '符号选择器', 'symbol.draw': '手写',
  'statistics.title': '文档统计', 'statistics.collecting': '正在获取真实 Tinymist 文档统计…',
  'statistics.unavailable': '文档统计暂不可用', 'statistics.session': '本次打开时长',
  'statistics.pages': '页数', 'statistics.sourceLines': '源码行数', 'statistics.words': '词数',
  'statistics.characters': '字符数', 'statistics.cjkCharacters': '中日韩字符数',
  'symbol.search': '搜索', 'symbol.all': '全部符号', 'symbol.unavailable': '符号不可用',
  'symbol.loading': '正在加载符号…', 'symbol.noMatches': '没有匹配的符号。',
  'common.close': '关闭', 'common.notReady': 'Tinymist 尚未就绪'
}

export function normalizeLocalePreference(value: unknown): LocalePreference | null {
  return value === 'system' || value === 'en' || value === 'zh-CN' ? value : null
}

export function resolveAppLocale(
  preference: LocalePreference,
  systemLocale: string
): AppLocale {
  if (preference !== 'system') return preference
  return systemLocale.toLocaleLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

export function translate(
  locale: AppLocale,
  key: TranslationKey,
  values: Record<string, string | number> = {}
): string {
  return Object.entries(values).reduce(
    (message, [name, value]) => message.replaceAll(`{${name}}`, String(value)),
    (locale === 'zh-CN' ? zh : en)[key]
  )
}
