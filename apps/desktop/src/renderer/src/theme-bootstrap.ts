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
