import { applyInterfaceTextScale, createInitialEditorTypographyPreferences } from './app/typography'
import {
  createInitialColorThemePreference
} from './app/preferences'
import {
  applyColorTheme,
  readSystemPrefersDark,
  resolveColorTheme
} from './app/color-theme-model'

applyColorTheme(
  resolveColorTheme(createInitialColorThemePreference(), readSystemPrefersDark())
)

applyInterfaceTextScale(createInitialEditorTypographyPreferences().uiScale)
