export const CHROME_EN = {
  'chrome.controls': 'Window controls',
  'chrome.modeTitle': 'Current mode: {mode}. Click to switch.',
  'chrome.modeLabel': 'Switch editor mode. Current mode: {mode}.',
  'chrome.split': 'Split',
  'chrome.sidebar': 'Sidebar',
  'chrome.slides': 'Slides'
} as const

export const CHROME_ZH: Record<keyof typeof CHROME_EN, string> = {
  'chrome.controls': '窗口控件',
  'chrome.modeTitle': '当前模式：{mode}。点击切换。',
  'chrome.modeLabel': '切换编辑器模式。当前模式：{mode}。',
  'chrome.split': '双栏',
  'chrome.sidebar': '侧栏',
  'chrome.slides': '幻灯片'
}
