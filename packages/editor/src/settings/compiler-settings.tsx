import { useState } from 'react'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import type { ExperimentalCompilerFeature } from '@tylina/document-intelligence'
import { useI18n } from '../app/locale'
import { useCompilerFeatures, updateCompilerFeatures } from '../app/compiler-features'

export function CompilerFeatureSetting({ feature }: { feature: ExperimentalCompilerFeature }) {
  const { t } = useI18n()
  const features = useCompilerFeatures()
  const [error, setError] = useState<string | null>(null)
  const label = t(feature === 'html' ? 'settings.compilerHtml' : 'settings.compilerAccessibility')
  const description = t(feature === 'html' ? 'settings.compilerHtmlDescription' : 'settings.compilerAccessibilityDescription')
  const checked = features.includes(feature)
  return <article className="appSettingsItem" data-settings-item={`compiler-${feature}`}>
    <span className="appSettingsItemIcon" aria-hidden="true"><IconCode size={17} stroke={1.65} /></span>
    <span className="appSettingsItemText">
      <strong>{label}</strong><small>{description}</small>
      {error && <small role="alert">{error}</small>}
    </span>
    <span className="appSettingsItemControl"><button type="button" role="switch" className="appSettingsSwitch"
      aria-label={label} aria-checked={checked} onClick={() => {
        try {
          updateCompilerFeatures(checked ? features.filter(value => value !== feature) : [...features, feature])
          setError(null)
        } catch (error) {
          setError(t('settings.updateFailed', { message: error instanceof Error ? error.message : String(error) }))
        }
      }}><span /></button></span>
  </article>
}
