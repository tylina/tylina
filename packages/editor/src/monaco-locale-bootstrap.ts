/// <reference path="./monaco-nls.d.ts" />

import { resolveAppLocale } from '@tylina/editor-host/locale'

import { createInitialLocalePreference } from './app/preferences'

export async function prepareMonacoLocale(): Promise<void> {
  const locale = resolveAppLocale(createInitialLocalePreference(), navigator.language)
  if (locale === 'zh-CN') {
    // Monaco resolves built-in action labels at module evaluation time.
    await import('monaco-editor/esm/nls.messages.zh-cn.js')
  }
}
