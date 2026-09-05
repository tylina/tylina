import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent
} from 'react'
import IconArrowsExchange2 from '@tabler/icons-react/dist/esm/icons/IconArrowsExchange2.mjs'
import IconAt from '@tabler/icons-react/dist/esm/icons/IconAt.mjs'
import IconBold from '@tabler/icons-react/dist/esm/icons/IconBold.mjs'
import IconBook2 from '@tabler/icons-react/dist/esm/icons/IconBook2.mjs'
import IconChevronLeft from '@tabler/icons-react/dist/esm/icons/IconChevronLeft.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconFileSettings from '@tabler/icons-react/dist/esm/icons/IconFileSettings.mjs'
import IconHierarchy2 from '@tabler/icons-react/dist/esm/icons/IconHierarchy2.mjs'
import IconItalic from '@tabler/icons-react/dist/esm/icons/IconItalic.mjs'
import IconLink from '@tabler/icons-react/dist/esm/icons/IconLink.mjs'
import IconList from '@tabler/icons-react/dist/esm/icons/IconList.mjs'
import IconOmega from '@tabler/icons-react/dist/esm/icons/IconOmega.mjs'
import IconPackage from '@tabler/icons-react/dist/esm/icons/IconPackage.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import IconSquareRoot2 from '@tabler/icons-react/dist/esm/icons/IconSquareRoot2.mjs'
import IconTable from '@tabler/icons-react/dist/esm/icons/IconTable.mjs'
import IconTag from '@tabler/icons-react/dist/esm/icons/IconTag.mjs'
import IconTypography from '@tabler/icons-react/dist/esm/icons/IconTypography.mjs'
import type { Icon } from '@tabler/icons-react'

import type { InsertMarkupCommand } from '@tylina/editor-host/editor-commands'
import type { EditorToolsApi } from '@tylina/editor-host/editor-tools'
import { useI18n } from '../app/locale'
import type { useVisualSourceTools } from '../editor-tools/visual-source-tools'
import type { useSymbolPaletteController } from '../symbols/use-symbol-palette-controller'
import { markSourceLensOwnedPointerInteraction } from '../source-lens/owned-focus'
import { queryDocumentScrollTargetRects } from '../document/scroll'
import { readActiveMonacoCaretViewportRect } from '../source-editor/monaco/active-editor-command'
import { DocumentReuseBrowser } from './document-reuse-browser'
import {
  WorkspaceAgentSkillIcon
} from '../workspace-agent/skill-catalog'
import {
  createQuickInsertGroups,
  createQuickInsertItems,
  type QuickInsertAction,
  type QuickInsertIcon,
  type QuickInsertInvocation,
  type QuickInsertItem
} from './model'
import type { useDocumentReuseController } from './use-document-reuse-controller'
import {
  createQuickInsertAnchorRect,
  createQuickInsertPlacement,
  type QuickInsertAnchorRect,
  type QuickInsertPlacement
} from './placement'

type VisualTools = Pick<
  ReturnType<typeof useVisualSourceTools>,
  | 'math'
  | 'table'
  | 'mermaid'
  | 'quiver'
  | 'fontPreamble'
  | 'documentSetup'
  | 'packagePrefix'
  | 'theorem'
>
type QuickInsertActiveSurface = 'document' | 'source' | 'preamble'

const ICONS: Record<QuickInsertIcon, Icon> = {
  text: IconTypography,
  bold: IconBold,
  italic: IconItalic,
  list: IconList,
  formula: IconSquareRoot2,
  table: IconTable,
  theorem: IconBook2,
  mermaid: IconHierarchy2,
  quiver: IconArrowsExchange2,
  code: IconCode,
  link: IconLink,
  label: IconTag,
  reference: IconAt,
  font: IconTypography,
  package: IconPackage,
  'document-settings': IconFileSettings,
  symbols: IconOmega,
  reuse: IconCopy,
  agent: IconSparkles
}

export interface QuickInsertRuntimeProps {
  api: Pick<
    EditorToolsApi,
    'onShowQuickInsert' | 'onShowDocumentReuse'
  > | undefined
  openRequestId?: number
  openRequestInvocation?: QuickInsertInvocation
  defaultInvocation?: QuickInsertInvocation
  visualTools: VisualTools
  symbolPalette: Pick<ReturnType<typeof useSymbolPaletteController>, 'open'>
  documentReuse: Pick<
    ReturnType<typeof useDocumentReuseController>,
    'state' | 'open' | 'cancel' | 'insert'
  >
  sourceLensOwned: boolean
  activeSurface?: QuickInsertActiveSurface
  onInsertMarkup(command: InsertMarkupCommand): void
  onOpenAgent?(
    skillId: Extract<
      QuickInsertAction,
      { kind: 'agent-skill' }
    >['skillId'] | null
  ): boolean
}

export function QuickInsertRuntime({
  api,
  openRequestId = 0,
  openRequestInvocation = 'general',
  defaultInvocation = 'general',
  visualTools,
  symbolPalette,
  documentReuse,
  sourceLensOwned,
  activeSurface = 'document',
  onInsertMarkup,
  onOpenAgent
}: QuickInsertRuntimeProps): JSX.Element | null {
  const { locale, t } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [invocation, setInvocation] = useState<QuickInsertInvocation>(defaultInvocation)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [anchorRect, setAnchorRect] = useState<QuickInsertAnchorRect | null>(null)
  const [placement, setPlacement] = useState<QuickInsertPlacement | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const paletteRef = useRef<HTMLElement>(null)
  const naturalSizeRef = useRef<{ width: number; height: number } | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)
  const handledOpenRequestIdRef = useRef(openRequestId)
  const itemRefs = useRef(new Map<string, HTMLButtonElement>())
  const {
    state: reuseState,
    open: openDocumentReuse,
    cancel: cancelDocumentReuse,
    insert: insertDocumentReuse
  } = documentReuse
  const staticItems = useMemo(
    () => createQuickInsertItems(locale, {
      includeAgentSkills: Boolean(onOpenAgent)
    }),
    [locale, onOpenAgent]
  )
  const groups = useMemo(
    () => createQuickInsertGroups({ items: staticItems, query, invocation }),
    [invocation, query, staticItems]
  )
  const presentedItems = useMemo(
    () => groups.flatMap((group) => group.items),
    [groups]
  )

  const openPalette = useCallback((nextInvocation = defaultInvocation): void => {
    previousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null
    setInvocation(nextInvocation)
    setQuery('')
    setActiveIndex(0)
    setAnchorRect(resolveQuickInsertAnchorRect({ activeSurface, sourceLensOwned }))
    naturalSizeRef.current = null
    setPlacement(null)
    if (nextInvocation === 'reuse') openDocumentReuse()
    setIsOpen(true)
  }, [activeSurface, defaultInvocation, openDocumentReuse, sourceLensOwned])
  const close = useCallback((restoreFocus = true): void => {
    setIsOpen(false)
    setQuery('')
    cancelDocumentReuse()
    if (restoreFocus) previousFocusRef.current?.focus({ preventScroll: true })
  }, [cancelDocumentReuse])

  useEffect(() => {
    const stopQuickInsert = api?.onShowQuickInsert(
      () => openPalette(defaultInvocation)
    )
    const stopDocumentReuse = api?.onShowDocumentReuse(
      () => openPalette('reuse')
    )
    return () => {
      stopQuickInsert?.()
      stopDocumentReuse?.()
    }
  }, [api, defaultInvocation, openPalette])

  useEffect(() => {
    if (handledOpenRequestIdRef.current === openRequestId) return
    handledOpenRequestIdRef.current = openRequestId
    openPalette(openRequestInvocation)
  }, [openPalette, openRequestId, openRequestInvocation])

  useEffect(() => {
    if (!isOpen) return
    window.requestAnimationFrame(() => inputRef.current?.focus())
  }, [isOpen])

  useEffect(() => {
    setActiveIndex((current) => Math.min(current, Math.max(0, presentedItems.length - 1)))
  }, [presentedItems.length])

  useEffect(() => {
    const item = presentedItems[activeIndex]
    if (isOpen && item) itemRefs.current.get(item.id)?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, isOpen, presentedItems])

  useEffect(() => {
    if (!isOpen) return
    const handleOutsidePointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && paletteRef.current?.contains(event.target)) return
      close(false)
    }
    window.addEventListener('pointerdown', handleOutsidePointerDown, true)
    return () => window.removeEventListener('pointerdown', handleOutsidePointerDown, true)
  }, [close, isOpen])

  useLayoutEffect(() => {
    const palette = paletteRef.current
    if (!isOpen || !palette) return
    const rect = palette.getBoundingClientRect()
    const naturalSize = {
      width: Math.max(1, Math.ceil(rect.width || 204)),
      height: Math.max(1, Math.ceil(rect.height || palette.scrollHeight || 320))
    }
    naturalSizeRef.current = naturalSize
    const placeFromNaturalSize = (): void => {
      const measuredAnchor = anchorRect ?? fallbackQuickInsertAnchorRect()
      const next = createQuickInsertPlacement({
        anchorRect: measuredAnchor,
        popoverSize: naturalSizeRef.current ?? naturalSize,
        viewportSize: {
          width: Math.max(1, window.innerWidth),
          height: Math.max(1, window.innerHeight)
        }
      })
      setPlacement((current) => isSamePlacement(current, next) ? current : next)
    }
    placeFromNaturalSize()
    window.addEventListener('resize', placeFromNaturalSize)
    return () => {
      window.removeEventListener('resize', placeFromNaturalSize)
    }
  }, [anchorRect, invocation, isOpen, locale])

  if (!isOpen) return null

  const run = (item: QuickInsertItem): void => {
    if (item.action.kind === 'open-agent-menu') {
      setInvocation('agent')
      setQuery('')
      setActiveIndex(0)
      return
    }
    if (item.action.kind === 'open-reuse') {
      setInvocation('reuse')
      setQuery('')
      setActiveIndex(0)
      naturalSizeRef.current = null
      setPlacement(null)
      openDocumentReuse()
      return
    }
    if (
      item.action.kind === 'agent-prompt' ||
      item.action.kind === 'agent-skill'
    ) {
      const skillId = item.action.kind === 'agent-skill'
        ? item.action.skillId
        : null
      if (onOpenAgent?.(skillId)) close(false)
      return
    }
    close()
    executeQuickInsertAction(item.action, { visualTools, symbolPalette, onInsertMarkup })
  }
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      if (invocation === 'agent') {
        setInvocation('blank-line')
        setQuery('')
        setActiveIndex(0)
        return
      }
      close()
      return
    }
    if (event.key === 'ArrowLeft' && invocation === 'agent' && !query) {
      event.preventDefault()
      setInvocation('blank-line')
      setActiveIndex(0)
      return
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((current) => wrapIndex(current + delta, presentedItems.length))
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setActiveIndex(event.key === 'Home' ? 0 : Math.max(0, presentedItems.length - 1))
      return
    }
    if (event.key === 'Enter' && presentedItems[activeIndex]) {
      event.preventDefault()
      run(presentedItems[activeIndex])
    }
  }
  const paletteStyle: CSSProperties = placement
    ? {
        left: `${placement.left}px`,
        top: `${placement.top}px`,
        width: `${placement.width}px`,
        height: `${placement.height}px`
      }
    : {
        left: '12px',
        top: '12px',
        width: invocation === 'reuse'
          ? 'min(680px, calc(100vw - 24px))'
          : 'max-content',
        height: invocation === 'reuse'
          ? 'min(460px, calc(100vh - 24px))'
          : 'auto',
        maxHeight: 'none',
        visibility: 'hidden'
      }

  return (
    <div
      className="quickInsertOverlay"
      role="presentation"
      data-source-lens-owned={sourceLensOwned ? 'true' : undefined}
      onPointerDownCapture={() => {
        if (sourceLensOwned) markSourceLensOwnedPointerInteraction()
      }}
    >
      <section
        ref={paletteRef}
        className="quickInsertPalette"
        data-placement={placement?.placement}
        data-invocation={invocation}
        data-reuse-stage={reuseState.stage}
        role="dialog"
        aria-modal="false"
        aria-labelledby="quick-insert-title"
        style={paletteStyle}
      >
        {invocation === 'reuse' ? (
          <DocumentReuseBrowser
            state={reuseState}
            inputRef={inputRef}
            onClose={() => close()}
            onInsert={(itemId) => {
              void insertDocumentReuse(itemId).then((inserted) => {
                if (inserted) close()
              })
            }}
          />
        ) : (
          <>
            <h2 id="quick-insert-title" className="quickInsertVisuallyHidden">
              {invocation === 'blank-line'
                ? t('documentContext.insert')
                : invocation === 'agent'
                  ? t('quickInsert.agentMenu')
                : t('quickInsert.title')}
            </h2>
            <div className="quickInsertSearch">
              {invocation === 'agent' ? (
                <button
                  type="button"
                  className="quickInsertBack"
                  aria-label={t('common.back')}
                  title={t('common.back')}
                  onClick={() => {
                    setInvocation('blank-line')
                    setQuery('')
                    setActiveIndex(0)
                  }}
                >
                  <IconChevronLeft size={16} stroke={1.8} aria-hidden="true" />
                </button>
              ) : (
                <IconSearch size={16} stroke={1.8} aria-hidden="true" />
              )}
              <input
                ref={inputRef}
                value={query}
                placeholder={invocation === 'blank-line'
                  ? t('quickInsert.searchBlankLine')
                  : invocation === 'agent'
                    ? t('quickInsert.agentSearch')
                  : t('quickInsert.search')}
                aria-label={invocation === 'agent'
                  ? t('quickInsert.agentSearch')
                  : invocation === 'blank-line'
                    ? t('quickInsert.searchBlankLine')
                    : t('quickInsert.search')}
                role="combobox"
                aria-autocomplete="list"
                aria-expanded="true"
                aria-controls="quick-insert-results"
                aria-activedescendant={presentedItems[activeIndex]
                  ? `quick-insert-${presentedItems[activeIndex].id}`
                  : undefined}
                onChange={(event) => {
                  setQuery(event.currentTarget.value)
                  setActiveIndex(0)
                }}
                onKeyDown={handleKeyDown}
              />
              <kbd>Esc</kbd>
            </div>
            <div id="quick-insert-results" className="quickInsertResults" role="listbox">
          {groups.map((group) => (
            <div
              className="quickInsertGroup"
              data-category={group.category}
              key={group.category}
              role="group"
              aria-label={group.label}
            >
              <h3>{group.label}</h3>
              <div className="quickInsertItems">
                {group.items.map((item) => {
                  const index = presentedItems.indexOf(item)
                  const ItemIcon = ICONS[item.icon]
                  const glyph = structureGlyph(item.id)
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
                      aria-label={item.label}
                      data-tooltip={group.category === 'structure' ? item.label : undefined}
                      title={group.category === 'structure' ? undefined : item.label}
                      aria-selected={index === activeIndex}
                      data-active={index === activeIndex}
                      data-directory={
                        item.action.kind === 'open-agent-menu'
                          ? 'true'
                          : undefined
                      }
                      data-agent-skill-id={
                        item.action.kind === 'agent-skill'
                          ? item.action.skillId
                          : undefined
                      }
                      onPointerMove={() => setActiveIndex(index)}
                      onClick={() => run(item)}
                    >
                      <span className="quickInsertItemIcon">
                        {item.skillIcon
                          ? (
                              <WorkspaceAgentSkillIcon
                                name={item.skillIcon}
                                size={18}
                              />
                            )
                          : glyph ?? (
                              <ItemIcon
                                size={18}
                                stroke={1.65}
                                aria-hidden="true"
                              />
                            )}
                      </span>
                      {item.description && invocation === 'agent' ? (
                        <span className="quickInsertItemText">
                          <strong>{item.label}</strong>
                          <small>{item.description}</small>
                        </span>
                      ) : <strong>{item.label}</strong>}
                      {item.action.kind === 'open-agent-menu' ? (
                        <IconChevronRight
                          className="quickInsertItemAccessory"
                          size={14}
                          stroke={1.8}
                          aria-hidden="true"
                        />
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          {presentedItems.length === 0 ? (
            <p className="quickInsertEmpty">{t('quickInsert.noMatches')}</p>
          ) : null}
            </div>
          </>
        )}
      </section>
    </div>
  )
}

function structureGlyph(id: string): string | null {
  if (id.startsWith('heading-')) return `H${id.slice('heading-'.length)}`
  if (id === 'bullet-list') return '•'
  if (id === 'numbered-list') return '1.'
  if (id === 'term-list') return '/'
  if (id === 'quote') return '❝'
  if (id === 'footnote') return '¹'
  if (id === 'paragraph-break') return '¶'
  if (id === 'line-break') return '↵'
  if (id === 'page-break') return '↧'
  if (id === 'inline-math') return '∑'
  if (id === 'block-math') return '∫'
  return null
}

function resolveQuickInsertAnchorRect({
  activeSurface,
  sourceLensOwned
}: {
  activeSurface: QuickInsertActiveSurface
  sourceLensOwned: boolean
}): QuickInsertAnchorRect | null {
  const monacoCaret = readActiveMonacoCaretViewportRect()
  if (
    monacoCaret &&
    (sourceLensOwned || monacoCaret.surface === 'lens' || monacoCaret.surface === 'preamble' ||
      activeSurface === 'source')
  ) return monacoCaret

  if (activeSurface === 'document') {
    const documentSurface = document.querySelector<HTMLElement>('.documentSurface')
    if (documentSurface) {
      const documentAnchor = createQuickInsertAnchorRect(
        queryDocumentScrollTargetRects(documentSurface)
      )
      if (documentAnchor) return documentAnchor
    }
  }
  return monacoCaret ?? elementAnchorRect(document.activeElement)
}

function elementAnchorRect(element: Element | null): QuickInsertAnchorRect | null {
  if (!(element instanceof HTMLElement)) return null
  if (element === document.body || element === document.documentElement) return null
  const rect = element.getBoundingClientRect()
  if (rect.width >= window.innerWidth && rect.height >= window.innerHeight) return null
  return rect.width > 0 || rect.height > 0 ? rect : null
}

function fallbackQuickInsertAnchorRect(): QuickInsertAnchorRect {
  const left = Math.max(12, Math.min(window.innerWidth - 12, window.innerWidth / 2))
  const top = Math.max(46, Math.min(window.innerHeight - 46, window.innerHeight / 2))
  return { left, right: left + 2, top, bottom: top + 18 }
}

function isSamePlacement(
  current: QuickInsertPlacement | null,
  next: QuickInsertPlacement
): boolean {
  return Boolean(
    current &&
    current.left === next.left &&
    current.top === next.top &&
    current.width === next.width &&
    current.height === next.height &&
    current.placement === next.placement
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
  if (
    action.kind === 'open-reuse' ||
    action.kind === 'open-agent-menu' ||
    action.kind === 'agent-prompt' ||
    action.kind === 'agent-skill'
  ) return
  const tools = {
    math: visualTools.math,
    table: visualTools.table,
    mermaid: visualTools.mermaid,
    quiver: visualTools.quiver,
    'font-browser': { open: visualTools.fontPreamble.openBrowser },
    'document-setup': visualTools.documentSetup,
    'package-prefix': visualTools.packagePrefix,
    theorem: visualTools.theorem
  }
  tools[action.tool].open()
}

function wrapIndex(index: number, length: number): number {
  if (length === 0) return 0
  return (index + length) % length
}
