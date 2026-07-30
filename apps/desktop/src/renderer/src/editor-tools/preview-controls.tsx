import type { JSX, ReactNode } from 'react'
import type { MathConversionMode } from '@tylina/document-intelligence'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconEye from '@tabler/icons-react/dist/esm/icons/IconEye.mjs'

import { useI18n } from '../app/locale'

export type EditorToolResultView = 'preview' | 'source'

export function EditorToolResultTabs({
  value,
  actions,
  onChange
}: {
  value: EditorToolResultView
  actions?: ReactNode
  onChange(value: EditorToolResultView): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div className="editorToolResultTabs">
      <div role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={value === 'preview'}
          data-active={value === 'preview' ? 'true' : undefined}
          onClick={() => onChange('preview')}
        >
          <IconEye size={14} stroke={1.7} />
          {t('editorTool.preview')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={value === 'source'}
          data-active={value === 'source' ? 'true' : undefined}
          onClick={() => onChange('source')}
        >
          <IconCode size={14} stroke={1.7} />
          {t('editorTool.source')}
        </button>
      </div>
      {actions ? <div className="editorToolResultActions">{actions}</div> : null}
    </div>
  )
}

export function BlankDocumentOption({
  checked,
  onChange
}: {
  checked: boolean
  onChange(checked: boolean): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <label className="editorToolBlankDocumentOption">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span>{t('editorTool.blankDocument')}</span>
    </label>
  )
}

export function FormulaConversionSelect({
  value,
  onChange
}: {
  value: MathConversionMode
  onChange(value: MathConversionMode): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <label className="editorToolFormulaConversion">
      <select
        aria-label={t('menu.mathConversion')}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value as MathConversionMode)}
      >
        <option value="native-typst">Tylax</option>
        <option value="mitex">MiTeX</option>
      </select>
    </label>
  )
}
