import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { JSX, ReactNode } from 'react'

import type { EditorSettingsApi } from '@tylina/editor-host/editor-settings'
import {
  resolveAppLocale,
  translate,
  type AppLocale,
  type LocalePreference,
  type TranslationKey
} from '@tylina/editor-host/locale'
import {
  createInitialLocalePreference,
  persistLocalePreference
} from './preferences'
import { useEditorHost } from './editor-host'

interface LocaleContextValue {
  locale: AppLocale
  preference: LocalePreference
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
}

const LocaleContext = createContext<LocaleContextValue>({
  locale: 'en',
  preference: 'system',
  t: (key, values) => translate('en', key, values)
})

export function useAppLocale(editorSettings?: EditorSettingsApi): {
  preference: LocalePreference
  locale: AppLocale
} {
  const [preference, setPreference] = useState(createInitialLocalePreference)
  const [systemLocale, setSystemLocale] = useState(() => navigator.language)
  const locale = resolveAppLocale(preference, systemLocale)

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  useEffect(() => {
    const handleLanguageChange = (): void => setSystemLocale(navigator.language)
    window.addEventListener('languagechange', handleLanguageChange)
    return () => window.removeEventListener('languagechange', handleLanguageChange)
  }, [])

  useEffect(() => {
    if (!editorSettings) return
    void editorSettings
      .updateLocale(preference)
      .catch((error) => console.error('Locale setting sync failed', error))
  }, [editorSettings, preference])

  useEffect(() => {
    if (!editorSettings) return
    return editorSettings.onLocaleChange((nextLocale) => {
      setPreference(nextLocale)
      persistLocalePreference(nextLocale)
    })
  }, [editorSettings])

  return { preference, locale }
}

export function LocaleProvider({
  children
}: {
  children: ReactNode
}): JSX.Element {
  const { preference, locale } = useAppLocale(useEditorHost()?.editorSettings)
  const value = useMemo<LocaleContextValue>(() => ({
    locale,
    preference,
    t: (key, values) => translate(locale, key, values)
  }), [locale, preference])
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
}

export function useI18n(): LocaleContextValue {
  return useContext(LocaleContext)
}
