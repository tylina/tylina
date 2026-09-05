import { useEffect, useRef, type JSX, type KeyboardEvent } from 'react'
import IconLetterCase from '@tabler/icons-react/dist/esm/icons/IconLetterCase.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconChevronUp from '@tabler/icons-react/dist/esm/icons/IconChevronUp.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../../app/locale'
import type { DocumentFindController } from './use-document-find'

export function DocumentFindPanel({
  controller
}: {
  controller: DocumentFindController
}): JSX.Element | null {
  const { t } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (controller.isOpen) inputRef.current?.focus({ preventScroll: true })
  }, [controller.focusRequestId, controller.isOpen])
  if (!controller.isOpen) return null

  const resultLabel = controller.pending
    ? '…'
    : controller.query
    ? controller.resultCount > 0
      ? t('find.resultCount', {
          current: controller.activeIndex + 1,
          total: controller.resultCount
        })
      : t('find.noResults')
      : ''
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      controller.close()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (event.shiftKey) controller.previous()
      else controller.next()
    }
  }

  return (
    <div className="documentFindLayer">
      <div className="documentFindPanel" role="search">
        <input
          ref={inputRef}
          value={controller.query}
          aria-label={t('find.placeholder')}
          placeholder={t('find.placeholder')}
          spellCheck={false}
          onChange={(event) => controller.setQuery(event.currentTarget.value)}
          onKeyDown={handleKeyDown}
        />
        <span className="documentFindCount" data-pending={controller.pending || undefined}>
          {resultLabel}
        </span>
        <button
          type="button"
          data-active={controller.matchCase || undefined}
          aria-label={t('find.caseSensitive')}
          title={t('find.caseSensitive')}
          onClick={controller.toggleMatchCase}
        >
          <IconLetterCase size={17} stroke={1.8} />
        </button>
        <button
          type="button"
          disabled={controller.resultCount === 0}
          aria-label={t('find.previous')}
          title={t('find.previous')}
          onClick={controller.previous}
        >
          <IconChevronUp size={16} stroke={1.8} />
        </button>
        <button
          type="button"
          disabled={controller.resultCount === 0}
          aria-label={t('find.next')}
          title={t('find.next')}
          onClick={controller.next}
        >
          <IconChevronDown size={16} stroke={1.8} />
        </button>
        <button
          type="button"
          aria-label={t('find.close')}
          title={t('find.close')}
          onClick={controller.close}
        >
          <IconX size={16} stroke={1.8} />
        </button>
      </div>
    </div>
  )
}
