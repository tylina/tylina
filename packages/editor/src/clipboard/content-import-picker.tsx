import type { JSX } from 'react'

import type { AppLocale } from '@tylina/editor-host/locale'
import type { EditorState } from '../editor/state'
import { ContentFormatIcon } from './content-format-icon'
import { DocumentSelectionPickerSurface } from './document-selection-picker-surface'
import {
  CONTENT_INPUT_FORMATS,
  type ContentInputFormat,
  type ContentPasteSession
} from './content-import-model'

const FORMAT_LABELS: Record<AppLocale, Record<ContentInputFormat, string>> = {
  en: {
    plain: 'Plain text',
    markdown: 'Markdown',
    typst: 'Typst',
    html: 'HTML',
    tex: 'TeX'
  },
  'zh-CN': {
    plain: '纯文本',
    markdown: 'Markdown',
    typst: 'Typst',
    html: 'HTML',
    tex: 'TeX'
  }
}

const COPY: Record<AppLocale, {
  title: string
  unavailable: string
  switchTo: (format: string) => string
}> = {
  en: {
    title: 'Clipboard contents',
    unavailable: 'Conversion unavailable',
    switchTo: (format) => `Use ${format}`
  },
  'zh-CN': {
    title: '剪贴板内容',
    unavailable: '暂不支持转换',
    switchTo: (format) => `使用${format}`
  }
}

export function ContentImportPicker({
  session,
  anchorBox,
  pageSize,
  locale,
  onSelect,
  onDismiss
}: {
  session: ContentPasteSession
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  locale: AppLocale
  onSelect(format: ContentInputFormat): void
  onDismiss(): void
}): JSX.Element {
  const copy = COPY[locale]
  const labels = FORMAT_LABELS[locale]
  return (
    <DocumentSelectionPickerSurface
      className="contentImportPicker"
      testId="content-import-picker"
      label={copy.title}
      anchorBox={anchorBox}
      pageSize={pageSize}
      onDismiss={onDismiss}
    >
      <div className="contentImportFormatTabs">
        {CONTENT_INPUT_FORMATS.map((format) => {
          const available = session.candidates[format] !== null
          const active = session.activeFormat === format
          const description = available ? copy.switchTo(labels[format]) : copy.unavailable
          return (
            <button
              type="button"
              key={format}
              className="contentImportFormatButton"
              data-active={active ? 'true' : undefined}
              disabled={!available}
              aria-pressed={active}
              aria-label={description}
              title={description}
              onClick={() => onSelect(format)}
            >
              <ContentFormatIcon format={format} size={14} stroke={1.65} />
            </button>
          )
        })}
      </div>
    </DocumentSelectionPickerSurface>
  )
}
