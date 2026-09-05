import type { JSX } from 'react'

import type { AppLocale } from '@tylina/editor-host/locale'
import type { EditorState } from '../editor/state'
import {
  DOCUMENT_COPY_CHOICES,
  type DocumentCopyChoice,
  type DocumentCopySession
} from './document-copy-model'
import { DocumentSelectionPickerSurface } from './document-selection-picker-surface'

const COPY: Record<AppLocale, {
  title: string
  labels: Record<DocumentCopyChoice, string>
  actions: Record<DocumentCopyChoice, string>
}> = {
  en: {
    title: 'Copied content',
    labels: { exact: 'Exact fragment', complete: 'Complete structure' },
    actions: {
      exact: 'Copy the exact selected fragment',
      complete: 'Copy the complete Typst structure'
    }
  },
  'zh-CN': {
    title: '复制内容',
    labels: { exact: '当前片段', complete: '完整结构' },
    actions: {
      exact: '复制当前精确选中的片段',
      complete: '复制可独立粘贴的完整 Typst 结构'
    }
  }
}

export function DocumentCopyPicker({
  session,
  anchorBox,
  pageSize,
  locale,
  onSelect,
  onDismiss
}: {
  session: DocumentCopySession
  anchorBox: EditorState['selectedRenderedSelectionBoxes'][number]
  pageSize: { width: number; height: number }
  locale: AppLocale
  onSelect(choice: DocumentCopyChoice): void
  onDismiss(): void
}): JSX.Element {
  const copy = COPY[locale]
  return (
    <DocumentSelectionPickerSurface
      className="documentCopyPicker"
      testId="document-copy-picker"
      label={copy.title}
      anchorBox={anchorBox}
      pageSize={pageSize}
      onDismiss={onDismiss}
    >
      <div className="documentCopyChoices">
        {DOCUMENT_COPY_CHOICES.map((choice) => {
          const active = session.activeChoice === choice
          return (
            <button
              type="button"
              key={choice}
              className="documentCopyChoice"
              data-active={active ? 'true' : undefined}
              aria-pressed={active}
              aria-label={copy.actions[choice]}
              title={copy.actions[choice]}
              onClick={() => onSelect(choice)}
            >
              {copy.labels[choice]}
            </button>
          )
        })}
      </div>
    </DocumentSelectionPickerSurface>
  )
}
