import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconCopyPlus from '@tabler/icons-react/dist/esm/icons/IconCopyPlus.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import {
  useEffect,
  useMemo,
  useState,
  type JSX,
  type KeyboardEvent,
  type RefObject
} from 'react'
import type { DocumentReuseItem } from '@tylina/document-intelligence'

import { useI18n } from '../app/locale'
import {
  createDocumentReuseFamilies,
  searchDocumentReuseItems
} from './document-reuse-model'
import type {
  DocumentReuseIssue,
  DocumentReuseState
} from './use-document-reuse-controller'

export function DocumentReuseBrowser({
  state,
  inputRef,
  onClose,
  onInsert
}: {
  state: DocumentReuseState
  inputRef: RefObject<HTMLInputElement | null>
  onClose(): void
  onInsert(itemId: string): void
}): JSX.Element {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [selectedCallee, setSelectedCallee] = useState<string | null>(null)
  const [activeItemId, setActiveItemId] = useState<string | null>(null)
  const families = useMemo(
    () => createDocumentReuseFamilies(state.items),
    [state.items]
  )
  const selectedFamily = families.find(
    (family) => family.callee === selectedCallee
  ) ?? families[0] ?? null
  const searchResults = useMemo(
    () => searchDocumentReuseItems(families, query),
    [families, query]
  )
  const searching = query.trim().length > 0
  const visibleItems = searching
    ? searchResults
    : selectedFamily?.items ?? []

  useEffect(() => {
    if (!selectedFamily) {
      setSelectedCallee(null)
      return
    }
    if (selectedCallee !== selectedFamily.callee) {
      setSelectedCallee(selectedFamily.callee)
    }
  }, [selectedCallee, selectedFamily])

  useEffect(() => {
    if (visibleItems.some((item) => item.id === activeItemId)) return
    setActiveItemId(visibleItems[0]?.id ?? null)
  }, [activeItemId, visibleItems])

  useEffect(() => {
    if (!activeItemId) return
    document.getElementById(`document-reuse-example-${activeItemId}`)
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [activeItemId])

  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const currentIndex = visibleItems.findIndex((item) => item.id === activeItemId)
      const delta = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = wrapIndex(
        (currentIndex < 0 ? 0 : currentIndex) + delta,
        visibleItems.length
      )
      setActiveItemId(visibleItems[nextIndex]?.id ?? null)
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      const index = event.key === 'Home' ? 0 : visibleItems.length - 1
      setActiveItemId(visibleItems[index]?.id ?? null)
      return
    }
    if (event.key === 'Enter' && activeItemId) {
      event.preventDefault()
      onInsert(activeItemId)
    }
  }

  return (
    <>
      <header className="documentReuseHeader">
        <span className="documentReuseHeaderIcon" aria-hidden="true">
          <IconCopy size={18} stroke={1.65} />
        </span>
        <span>
          <h2 id="quick-insert-title">{t('quickInsert.reuseTitle')}</h2>
          <p>{t('quickInsert.reuseSubtitle')}</p>
        </span>
        <button
          type="button"
          className="documentReuseClose"
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <IconX size={18} stroke={1.7} aria-hidden="true" />
        </button>
      </header>
      <label className="documentReuseSearch">
        <IconSearch size={17} stroke={1.75} aria-hidden="true" />
        <input
          ref={inputRef}
          value={query}
          placeholder={t('quickInsert.searchReuse')}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="document-reuse-examples"
          aria-activedescendant={activeItemId
            ? `document-reuse-example-${activeItemId}`
            : undefined}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleSearchKeyDown}
        />
        <kbd>Esc</kbd>
      </label>
      <DocumentReuseBody
        state={state}
        families={families}
        selectedCallee={selectedFamily?.callee ?? null}
        searching={searching}
        visibleItems={visibleItems}
        activeItemId={activeItemId}
        onSelectFamily={(callee) => {
          setSelectedCallee(callee)
          setActiveItemId(
            families.find((family) => family.callee === callee)?.items[0]?.id ?? null
          )
        }}
        onSelectItem={setActiveItemId}
        onInsert={onInsert}
      />
    </>
  )
}

function DocumentReuseBody({
  state,
  families,
  selectedCallee,
  searching,
  visibleItems,
  activeItemId,
  onSelectFamily,
  onSelectItem,
  onInsert
}: {
  state: DocumentReuseState
  families: ReturnType<typeof createDocumentReuseFamilies>
  selectedCallee: string | null
  searching: boolean
  visibleItems: readonly DocumentReuseItem[]
  activeItemId: string | null
  onSelectFamily(callee: string): void
  onSelectItem(itemId: string): void
  onInsert(itemId: string): void
}): JSX.Element {
  const { t } = useI18n()
  if (state.stage === 'loading') {
    return (
      <div className="documentReuseMessage" role="status">
        <IconLoader2 className="documentReuseSpinner" size={20} aria-hidden="true" />
        <strong>{t('quickInsert.reuseLoading')}</strong>
        <span>{t('quickInsert.reuseLoadingHint')}</span>
      </div>
    )
  }
  if (state.stage === 'error') {
    return (
      <div className="documentReuseMessage" role="status">
        <IconCopy size={22} stroke={1.5} aria-hidden="true" />
        <strong>{reuseIssueMessage(state.issue, t)}</strong>
        <span>{t('quickInsert.reuseTryAgain')}</span>
      </div>
    )
  }
  if (families.length === 0) {
    return (
      <div className="documentReuseMessage">
        <IconCopy size={22} stroke={1.5} aria-hidden="true" />
        <strong>{t('quickInsert.reuseNone')}</strong>
        <span>{t('quickInsert.reuseNoneHint')}</span>
      </div>
    )
  }
  if (searching) {
    return (
      <section className="documentReuseSearchResults">
        <div className="documentReuseSectionHeading">
          <strong>{t('quickInsert.reuseSearchResults')}</strong>
          <span>{t('quickInsert.reuseResultCount', { count: visibleItems.length })}</span>
        </div>
        {visibleItems.length > 0 ? (
          <DocumentReuseExamples
            items={visibleItems}
            activeItemId={activeItemId}
            insertingItemId={state.activeItemId}
            showFamily
            onSelect={onSelectItem}
            onInsert={onInsert}
          />
        ) : (
          <p className="documentReuseNoMatches">{t('quickInsert.noMatches')}</p>
        )}
      </section>
    )
  }

  const selectedFamily = families.find((family) => family.callee === selectedCallee)
    ?? families[0]
  return (
    <div className="documentReuseBrowser">
      <nav className="documentReuseFamilies" aria-label={t('quickInsert.reuseFamilies')}>
        <div className="documentReuseSectionHeading">
          <strong>{t('quickInsert.reuseFamilies')}</strong>
          <span>{families.length}</span>
        </div>
        <div className="documentReuseFamilyList">
          {families.map((family) => (
            <button
              type="button"
              key={family.callee}
              data-active={family.callee === selectedFamily.callee}
              aria-current={family.callee === selectedFamily.callee ? 'true' : undefined}
              onClick={() => onSelectFamily(family.callee)}
              onFocus={() => onSelectFamily(family.callee)}
            >
              <span className="documentReuseFamilyGlyph" aria-hidden="true">ƒ</span>
              <span className="documentReuseFamilyName">{family.callee}</span>
              <span className="documentReuseFamilyCount">{family.exampleCount}</span>
            </button>
          ))}
        </div>
      </nav>
      <section className="documentReuseExamplesPane">
        <div className="documentReuseExamplesHeader">
          <span>
            <span className="documentReuseFamilyGlyph" aria-hidden="true">ƒ</span>
            <strong>{selectedFamily.callee}</strong>
          </span>
          <p>
            {t('quickInsert.reuseExampleCount', {
              count: selectedFamily.exampleCount
            })}
            {selectedFamily.occurrenceCount > selectedFamily.exampleCount
              ? ` · ${t('quickInsert.reuseOccurrenceCount', {
                  count: selectedFamily.occurrenceCount
                })}`
              : null}
          </p>
        </div>
        <DocumentReuseExamples
          items={visibleItems}
          activeItemId={activeItemId}
          insertingItemId={state.activeItemId}
          onSelect={onSelectItem}
          onInsert={onInsert}
        />
      </section>
    </div>
  )
}

function DocumentReuseExamples({
  items,
  activeItemId,
  insertingItemId,
  showFamily = false,
  onSelect,
  onInsert
}: {
  items: readonly DocumentReuseItem[]
  activeItemId: string | null
  insertingItemId: string | null
  showFamily?: boolean
  onSelect(itemId: string): void
  onInsert(itemId: string): void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <div id="document-reuse-examples" className="documentReuseExamples" role="listbox">
      {items.map((item) => {
        const active = item.id === activeItemId
        const inserting = item.id === insertingItemId
        return (
          <button
            type="button"
            role="option"
            id={`document-reuse-example-${item.id}`}
            key={item.id}
            aria-selected={active}
            data-active={active}
            disabled={insertingItemId !== null}
            onPointerMove={() => {
              if (!active) onSelect(item.id)
            }}
            onFocus={() => onSelect(item.id)}
            onClick={() => onInsert(item.id)}
          >
            <span className="documentReuseExampleMain">
              {showFamily ? (
                <span className="documentReuseExampleFamily">
                  <span aria-hidden="true">ƒ</span>
                  {item.callee}
                </span>
              ) : null}
              <span className="documentReuseExampleSummary">{item.summary}</span>
              <span className="documentReuseExampleMeta">
                <span>{t('quickInsert.reuseLine', {
                  line: item.range.start.line + 1
                })}</span>
                {item.occurrenceCount > 1 ? (
                  <span>{t('quickInsert.reuseRepeated', {
                    count: item.occurrenceCount
                  })}</span>
                ) : null}
              </span>
            </span>
            {inserting ? (
              <span className="documentReuseExampleAction">
                <IconLoader2 className="documentReuseSpinner" size={15} aria-hidden="true" />
                {t('quickInsert.reuseInserting')}
              </span>
            ) : (
              <span className="documentReuseExampleAction">
                <IconCopyPlus size={15} stroke={1.65} aria-hidden="true" />
                {t('quickInsert.reuseInsert')}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

function reuseIssueMessage(
  issue: DocumentReuseIssue | null,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (issue === 'no-target') return t('quickInsert.reuseNoTarget')
  if (issue === 'provider-unavailable') return t('quickInsert.reuseUnavailable')
  if (issue === 'stale') return t('quickInsert.reuseStale')
  return t('quickInsert.reuseFailed')
}

function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0
  return (index + length) % length
}
