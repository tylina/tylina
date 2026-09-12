import { describe, expect, test } from 'vitest'

import { resolveAppLocale, translate } from '@tylina/editor-host/locale'

describe('locale', () => {
  test('resolves explicit and system locales', () => {
    expect(resolveAppLocale('system', 'zh-CN')).toBe('zh-CN')
    expect(resolveAppLocale('system', 'en-US')).toBe('en')
    expect(resolveAppLocale('en', 'zh-CN')).toBe('en')
  })

  test('translates and interpolates shared UI copy', () => {
    expect(translate('zh-CN', 'workspace.search', { name: '文件' })).toBe('搜索文件')
    expect(translate('zh-CN', 'menu.smoothCaretAnimation')).toBe('平滑光标动画')
    expect(translate('zh-CN', 'menu.externalEditAnimation')).toBe('外部编辑动画')
    expect(translate('zh-CN', 'menu.externalEditAdaptive')).toBe('自适应打字')
    expect(translate('en', 'font.count', { count: 12 })).toBe('12 Typst font families')
  })
})
