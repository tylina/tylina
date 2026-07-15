import type { JSX } from 'react'
import { IconClipboardText, IconCode } from '@tabler/icons-react'

import type { AppLocale } from '../../../shared/locale'
import { createSourceLensOverlayAnchor, type EditorState } from '../editor/state'
import { ContentFormatIcon } from './content-format-icon'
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
  convertedSource: string
  converted: string
  unavailable: string
  switchTo: (format: string) => string
}> = {
  en: {
    title: 'Clipboard contents',
    convertedSource: 'Converted Typst source',
    converted: 'Converted',
    unavailable: 'Conversion unavailable',
    switchTo: (format) => `Use ${format}`
  },
  'zh-CN': {
    title: '剪贴板内容',
    convertedSource: '转换后的 Typst 源码',
    converted: '转换结果',
    unavailable: '暂不支持转换',
    switchTo: (format) => `使用${format}`
  }
}

export function ContentImportPicker({
  session,
  anchorBox,
  pageSize,
  locale,
  onSelect
}: {
  session: ContentPasteSession
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  locale: AppLocale
  onSelect(format: ContentInputFormat): void
}): JSX.Element {
  const anchor = createSourceLensOverlayAnchor({ box: anchorBox, pageSize })
  const copy = COPY[locale]
  const labels = FORMAT_LABELS[locale]
  const activeSource = session.candidates[session.activeFormat] ?? ''
  const sourcePreview = activeSource.length > 4_000
    ? `${activeSource.slice(0, 4_000)}\n…`
    : activeSource
  return (
    <div
      className="contentImportPicker"
      data-content-import-horizontal={anchor.horizontalPlacement}
      data-content-import-vertical={anchor.verticalPlacement}
      data-testid="content-import-picker"
      role="dialog"
      aria-label={copy.title}
      style={{
        left: `${anchor.leftPercent}%`,
        top: `${anchor.topPercent}%`
      }}
      onPointerDown={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onClick={(event) => event.stopPropagation()}
    >
      <header className="contentImportPickerHeader">
        <IconClipboardText size={15} stroke={1.7} />
        <span>{copy.title}</span>
      </header>
      <div className="contentImportFormatTabs" role="toolbar" aria-label={copy.title}>
        {CONTENT_INPUT_FORMATS.map((format) => {
          const available = session.candidates[format] !== null
          const active = session.activeFormat === format
          const origin = session.origins?.[format] ?? copy.converted
          return (
            <button
              type="button"
              key={format}
              className="contentImportFormatButton"
              data-active={active ? 'true' : undefined}
              data-detected={session.detectedFormat === format ? 'true' : undefined}
              disabled={!available}
              aria-pressed={active}
              title={available ? copy.switchTo(labels[format]) : copy.unavailable}
              onClick={() => onSelect(format)}
            >
              <ContentFormatIcon format={format} size={15} stroke={1.65} />
              <span>
                <strong>{labels[format]}</strong>
                <small>{origin}</small>
              </span>
            </button>
          )
        })}
      </div>
      <section className="contentImportSourcePreview" aria-label={copy.convertedSource}>
        <div>
          <IconCode size={14} stroke={1.7} />
          <span>{copy.convertedSource}</span>
        </div>
        <pre>{sourcePreview}</pre>
      </section>
    </div>
  )
}
