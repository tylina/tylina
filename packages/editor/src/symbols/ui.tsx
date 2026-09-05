import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from 'react'
import type { CSSProperties, JSX } from 'react'
import IconPencil from '@tabler/icons-react/dist/esm/icons/IconPencil.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { SymbolDrawingCanvas } from './drawing-canvas'
import { recognizeSymbolStrokes, type SymbolStroke } from './handwriting'
import {
  categoryLabel,
  filterSymbols,
  stripSymbolPrefix,
  symbolDisplayValue,
  type TypstSymbol
} from './model'
import {
  createSymbolPalettePlacement,
  type SymbolPaletteAnchorRect,
  type SymbolPalettePlacement
} from './placement'
import { useI18n } from '../app/locale'
import { markSourceLensOwnedPointerInteraction } from '../source-lens/owned-focus'

type SymbolPaletteTab = 'browse' | 'draw'

export function SymbolPalettePopover({
  isOpen,
  anchorRect,
  sourceLensOwned = false,
  loadSymbols,
  onClose,
  onInsert
}: {
  isOpen: boolean
  anchorRect?: SymbolPaletteAnchorRect | null
  sourceLensOwned?: boolean
  loadSymbols: () => Promise<TypstSymbol[]>
  onClose: () => void
  onInsert: (symbol: TypstSymbol) => Promise<void>
}): JSX.Element | null {
  const { t } = useI18n()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const paletteRef = useRef<HTMLElement>(null)
  const symbolLoadRequestRef = useRef<Promise<TypstSymbol[]> | null>(null)
  const insertionPendingRef = useRef(false)
  const [symbols, setSymbols] = useState<TypstSymbol[]>([])
  const [tab, setTab] = useState<SymbolPaletteTab>('browse')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [strokes, setStrokes] = useState<SymbolStroke[]>([])
  const [candidateNames, setCandidateNames] = useState<string[] | null>(null)
  const [status, setStatus] = useState<'idle' | 'loading' | 'recognizing'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [placement, setPlacement] = useState<SymbolPalettePlacement | null>(null)

  useEffect(() => {
    if (!isOpen || symbols.length > 0 || symbolLoadRequestRef.current) {
      return
    }
    setStatus('loading')
    setError(null)
    const request = loadSymbols()
    symbolLoadRequestRef.current = request
    void request
      .then((loadedSymbols) => {
        setSymbols(loadedSymbols)
        setStatus('idle')
      })
      .catch((loadError: unknown) => {
        symbolLoadRequestRef.current = null
        setError(formatSymbolPaletteError(loadError))
        setStatus('idle')
      })
  }, [isOpen, loadSymbols, symbols.length])

  useEffect(() => {
    if (!isOpen) {
      return
    }
    const timeout = window.setTimeout(() => searchInputRef.current?.focus(), 0)
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    const handlePointerDown = (event: PointerEvent): void => {
      const target = event.target
      if (target instanceof Node && !paletteRef.current?.contains(target)) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('pointerdown', handlePointerDown)
    return () => {
      window.clearTimeout(timeout)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [isOpen, onClose])

  useLayoutEffect(() => {
    const palette = paletteRef.current
    if (!isOpen || !palette) {
      return
    }

    const measure = (): void => {
      const rect = palette.getBoundingClientRect()
      const fallbackAnchor = {
        left: Math.max(12, window.innerWidth - Math.max(rect.width, 420) - 12),
        right: Math.max(12, window.innerWidth - 12),
        top: 44,
        bottom: 44
      }
      setPlacement(createSymbolPalettePlacement({
        anchorRect: anchorRect ?? fallbackAnchor,
        paletteSize: {
          width: Math.max(1, rect.width || 420),
          height: Math.max(1, rect.height || 360)
        },
        viewportSize: { width: window.innerWidth, height: window.innerHeight }
      }))
    }

    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [anchorRect?.bottom, anchorRect?.left, anchorRect?.right, anchorRect?.top, isOpen, tab])

  useEffect(() => {
    if (!isOpen || tab !== 'draw' || strokes.length === 0) {
      setCandidateNames(null)
      return
    }

    let cancelled = false
    const timeout = window.setTimeout(() => {
      setStatus('recognizing')
      setError(null)
      void recognizeSymbolStrokes(strokes)
        .then((names) => {
          if (!cancelled) {
            setCandidateNames(names)
            setStatus('idle')
          }
        })
        .catch((recognitionError: unknown) => {
          if (!cancelled) {
            setCandidateNames([])
            setError(formatSymbolPaletteError(recognitionError))
            setStatus('idle')
          }
        })
    }, 180)
    return () => {
      cancelled = true
      window.clearTimeout(timeout)
    }
  }, [isOpen, strokes, tab])

  const categories = useMemo(() => createSymbolCategories(symbols), [symbols])
  const filteredSymbols = useMemo(
    () => filterSymbols({
      symbols,
      category: tab === 'browse' ? category : null,
      query,
      candidateNames: tab === 'draw' ? candidateNames : null
    }),
    [candidateNames, category, query, symbols, tab]
  )

  const insertSymbol = useCallback(async (symbol: TypstSymbol): Promise<void> => {
    if (insertionPendingRef.current) {
      return
    }
    insertionPendingRef.current = true
    setError(null)
    try {
      await onInsert(symbol)
    } catch (insertError: unknown) {
      setError(formatSymbolPaletteError(insertError))
    } finally {
      insertionPendingRef.current = false
    }
  }, [onInsert])

  if (!isOpen) {
    return null
  }

  const paletteStyle: CSSProperties = {
    left: placement?.left ?? 12,
    top: placement?.top ?? 12,
    opacity: placement ? undefined : 0,
    pointerEvents: placement ? undefined : 'none'
  }

  return (
    <section
      ref={paletteRef}
      className="symbolPalette"
      data-testid="symbol-palette"
      data-source-lens-owned={sourceLensOwned ? 'true' : undefined}
      data-placement={placement?.placement ?? 'below'}
      role="dialog"
      aria-label={t('symbol.pickerTitle')}
      style={paletteStyle}
      onPointerDownCapture={() => {
        if (sourceLensOwned) {
          markSourceLensOwnedPointerInteraction()
        }
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') {
          event.preventDefault()
          onClose()
        }
      }}
    >
      <div className="symbolPaletteToolbar">
        <div className="symbolPaletteTabs" aria-label={t('symbol.pickerTitle')}>
          <button
            type="button"
            data-active={tab === 'browse'}
            onClick={() => setTab('browse')}
          >
            <IconSearch size={15} stroke={1.7} />
            {t('symbol.browse')}
          </button>
          <button
            type="button"
            data-active={tab === 'draw'}
            onClick={() => setTab('draw')}
          >
            <IconPencil size={15} stroke={1.7} />
            {t('symbol.draw')}
          </button>
        </div>
        <label className="symbolSearchField">
          <IconSearch size={16} stroke={1.7} aria-hidden="true" />
          <input
            ref={searchInputRef}
            value={query}
            type="search"
            placeholder={t('symbol.search')}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
        </label>
        <button
          type="button"
          className="symbolIconButton"
          title={t('common.close')}
          aria-label={`${t('common.close')} ${t('symbol.pickerTitle')}`}
          onClick={onClose}
        >
          <IconX size={17} stroke={1.7} />
        </button>
      </div>

      <div className="symbolPaletteBody" data-tab={tab}>
          {tab === 'browse' ? (
            <nav
              className="symbolCategoryList"
              aria-label={t('symbol.categories')}
              data-orientation="vertical"
            >
              <button
                type="button"
                data-active={category === null}
                onClick={() => setCategory(null)}
              >
                <span>{t('symbol.all')}</span>
                <small>{symbols.length}</small>
              </button>
              {categories.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  data-symbol-category={item.id}
                  data-active={category === item.id}
                  onClick={() => setCategory(item.id)}
                >
                  <span>{item.label}</span>
                  <small>{item.count}</small>
                </button>
              ))}
            </nav>
          ) : (
            <SymbolDrawingCanvas strokes={strokes} onChange={setStrokes} />
          )}

          <div className="symbolResults">
            <div className="symbolResultsHeader">
              <span>
                {tab === 'draw'
                  ? createDrawingStatus(status, strokes, candidateNames, t)
                  : `${filteredSymbols.length} symbols`}
              </span>
              {tab === 'browse' && category ? <strong>{categoryLabel(category)}</strong> : null}
            </div>
            {error ? (
              <div className="symbolPaletteMessage" role="status">
                <strong>{t('symbol.unavailable')}</strong>
                <span>{error}</span>
              </div>
            ) : status === 'loading' ? (
              <div className="symbolPaletteMessage" role="status">{t('symbol.loading')}</div>
            ) : filteredSymbols.length > 0 ? (
              <SymbolGrid symbols={filteredSymbols} onSelect={insertSymbol} />
            ) : (
              <div className="symbolPaletteMessage" role="status">
                {tab === 'draw' && strokes.length === 0
                  ? 'Draw a symbol to see matches.'
                  : t('symbol.noMatches')}
              </div>
            )}
          </div>
      </div>
    </section>
  )
}

const SymbolGrid = memo(function SymbolGrid({
  symbols,
  onSelect
}: {
  symbols: TypstSymbol[]
  onSelect: (symbol: TypstSymbol) => void
}): JSX.Element {
  return (
    <div className="symbolGrid" role="list">
      {symbols.map((symbol) => (
        <button
          type="button"
          role="listitem"
          className="symbolCell"
          key={symbol.id}
          title={`Insert ${symbol.id}`}
          onClick={() => onSelect(symbol)}
        >
          <SymbolGlyph symbol={symbol} />
          <span className="symbolCellName">{stripSymbolPrefix(symbol.id)}</span>
        </button>
      ))}
    </div>
  )
})

function SymbolGlyph({ symbol }: { symbol: TypstSymbol }): JSX.Element {
  if (symbol.glyph && symbol.value.trim()) {
    return (
      <span
        className="symbolCellGlyph symbolCellGlyphSvg"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: symbol.glyph }}
      />
    )
  }
  return (
    <span className="symbolCellGlyph" aria-hidden="true">
      {symbolDisplayValue(symbol)}
    </span>
  )
}

function createSymbolCategories(symbols: TypstSymbol[]): Array<{
  id: string
  label: string
  count: number
}> {
  const counts = new Map<string, number>()
  for (const symbol of symbols) {
    counts.set(symbol.category, (counts.get(symbol.category) ?? 0) + 1)
  }
  return Array.from(counts, ([id, count]) => ({ id, label: categoryLabel(id), count }))
    .sort((left, right) => left.label.localeCompare(right.label))
}

function createDrawingStatus(
  status: string,
  strokes: SymbolStroke[],
  candidateNames: string[] | null,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (status === 'recognizing') {
    return 'Recognizing…'
  }
  if (strokes.length === 0) {
    return 'Handwriting recognition'
  }
  return `${candidateNames?.length ?? 0} candidates`
}

function formatSymbolPaletteError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
