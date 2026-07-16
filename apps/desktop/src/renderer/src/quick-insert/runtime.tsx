import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type RefObject
} from 'react'
import {
  IconChecklist,
  IconCode,
  IconLink,
  IconList,
  IconMath,
  IconSearch,
  IconSettings,
  IconSitemap,
  IconTable,
  IconTypography,
  IconX,
  type Icon
} from '@tabler/icons-react'

import type { InsertMarkupCommand } from '../../../shared/editor-commands'
import type { EditorToolsApi } from '../../../shared/editor-tools'
import { useI18n } from '../app/locale'
import type { useVisualSourceTools } from '../editor-tools/visual-source-tools'
import type { useSymbolPaletteController } from '../symbols/use-symbol-palette-controller'
import { markSourceLensOwnedPointerInteraction } from '../source-lens/owned-focus'
import {
  createQuickInsertItems,
  filterQuickInsertItems,
  type QuickInsertAction,
  type QuickInsertCategory,
  type QuickInsertIcon,
  type QuickInsertItem
} from './model'

type VisualTools = Pick<
  ReturnType<typeof useVisualSourceTools>,
  'math' | 'table' | 'checklist' | 'mermaid' | 'quiver' | 'documentSetup'
>

const CATEGORY_ORDER: readonly QuickInsertCategory[] = ['text', 'structure', 'visual']

const ICONS: Record<QuickInsertIcon, Icon> = {
  text: IconTypography,
  list: IconList,
  math: IconMath,
  table: IconTable,
  checklist: IconChecklist,
  diagram: IconSitemap,
  code: IconCode,
  link: IconLink,
  settings: IconSettings
}

export function QuickInsertRuntime({
  api,
  visualTools,
  symbolPalette,
  sourceLensOwned,
  onInsertMarkup
}: {
  api: Pick<EditorToolsApi, 'onShowQuickInsert'> | undefined
  visualTools: VisualTools
  symbolPalette: Pick<ReturnType<typeof useSymbolPaletteController>, 'open'>
  sourceLensOwned: boolean
  onInsertMarkup(command: InsertMarkupCommand): void
}): JSX.Element | null {
  const { locale, t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const itemRefs = useRef(new Map<string, HTMLButtonElement>())
  const items = useMemo(() => createQuickInsertItems(locale), [locale])
  const filteredItems = useMemo(() => filterQuickInsertItems(items, query), [items, query])
  const groups = useMemo(
    () => CATEGORY_ORDER.map((category) => ({
      category,
      items: filteredItems.filter((item) => item.category === category)
    })).filter((group) => group.items.length > 0),
    [filteredItems]
  )

  useEffect(() => api?.onShowQuickInsert(() => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    setQuery('')
    setActiveIndex(0)
    setIsOpen(true)
  }), [api])

  useEffect(() => {
    if (!isOpen) return
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [isOpen])

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(0, filteredItems.length - 1)))
  }, [filteredItems.length])

  useEffect(() => {
    const item = filteredItems[activeIndex]
    if (isOpen && item) itemRefs.current.get(item.id)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, filteredItems, isOpen])

  if (!isOpen) return null

  const close = (restoreFocus = true): void => {
    setIsOpen(false)
    setQuery('')
    if (restoreFocus) previousFocusRef.current?.focus({ preventScroll: true })
  }
  const run = (item: QuickInsertItem): void => {
    close()
    executeQuickInsertAction(item.action, { visualTools, symbolPalette, onInsertMarkup })
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) => wrapIndex(current + delta, filteredItems.length))
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActiveIndex(event.key === 'Home' ? 0 : Math.max(0, filteredItems.length - 1))
      return
    }
    if (event.key === 'Enter' && filteredItems[activeIndex]) {
      event.preventDefault()
      run(filteredItems[activeIndex])
    }
  }

  return (
    <div
      className="quickInsertOverlay"
      role="presentation"
      data-source-lens-owned={sourceLensOwned ? 'true' : undefined}
      onPointerDownCapture={() => {
        if (sourceLensOwned) markSourceLensOwnedPointerInteraction()
      }}
      onPointerDown={() => close()}
    >
      <section
        className="quickInsertPalette"
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-insert-title"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <header className="quickInsertHeader">
          <div>
            <h2 id="quick-insert-title">{t('quickInsert.title')}</h2>
            <p>{t('quickInsert.description')}</p>
          </div>
          <button type="button" aria-label={t('common.close')} onClick={() => close()}>
            <IconX size={16} stroke={1.8} />
          </button>
        </header>
        <label className="quickInsertSearch">
          <IconSearch size={16} stroke={1.8} aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            placeholder={t('quickInsert.search')}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="true"
            aria-controls="quick-insert-results"
            aria-activedescendant={filteredItems[activeIndex]
              ? `quick-insert-${filteredItems[activeIndex].id}`
              : undefined}
            onChange={(event) => {
              setQuery(event.currentTarget.value)
              setActiveIndex(0)
            }}
            onKeyDown={handleKeyDown}
          />
          <kbd>Esc</kbd>
        </label>
        <div id="quick-insert-results" className="quickInsertResults" role="listbox">
          {groups.map((group) => (
            <div className="quickInsertGroup" key={group.category} role="group" aria-label={group.items[0].categoryLabel}>
              <h3>{group.items[0].categoryLabel}</h3>
              {group.items.map((item) => {
                const index = filteredItems.indexOf(item)
                const ItemIcon = ICONS[item.icon]
                return (
                  <button
                    ref={(node) => {
                      if (node) itemRefs.current.set(item.id, node)
                      else itemRefs.current.delete(item.id)
                    }}
                    id={`quick-insert-${item.id}`}
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    data-active={index === activeIndex}
                    onPointerMove={() => setActiveIndex(index)}
                    onClick={() => run(item)}
                  >
                    <span><ItemIcon size={17} stroke={1.7} aria-hidden="true" /></span>
                    <strong>{item.label}</strong>
                    <small>{item.categoryLabel}</small>
                  </button>
                )
              })}
            </div>
          ))}
          {filteredItems.length === 0 ? (
            <p className="quickInsertEmpty">{t('quickInsert.noMatches')}</p>
          ) : null}
        </div>
        <footer className="quickInsertFooter">
          <span><kbd>↑</kbd><kbd>↓</kbd>{t('quickInsert.navigate')}</span>
          <span><kbd>↵</kbd>{t('quickInsert.choose')}</span>
        </footer>
      </section>
    </div>
  )
}

function executeQuickInsertAction(
  action: QuickInsertAction,
  {
    visualTools,
    symbolPalette,
    onInsertMarkup
  }: {
    visualTools: VisualTools
    symbolPalette: Pick<ReturnType<typeof useSymbolPaletteController>, 'open'>
    onInsertMarkup(command: InsertMarkupCommand): void
  }
): void {
  if (action.kind === 'markup') {
    onInsertMarkup(action.command)
    return
  }
  if (action.kind === 'symbols') {
    symbolPalette.open()
    return
  }
  const tools = {
    math: visualTools.math,
    table: visualTools.table,
    checklist: visualTools.checklist,
    mermaid: visualTools.mermaid,
    quiver: visualTools.quiver,
    'document-setup': visualTools.documentSetup
  }
  tools[action.tool].open()
}

function wrapIndex(index: number, length: number): number {
  if (length === 0) return 0
  return (index + length) % length
}
