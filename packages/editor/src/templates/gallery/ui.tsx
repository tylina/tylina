import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import IconAdjustmentsHorizontal from '@tabler/icons-react/dist/esm/icons/IconAdjustmentsHorizontal.mjs'
import IconCategory from '@tabler/icons-react/dist/esm/icons/IconCategory.mjs'
import IconFilePlus from '@tabler/icons-react/dist/esm/icons/IconFilePlus.mjs'
import IconFolderPlus from '@tabler/icons-react/dist/esm/icons/IconFolderPlus.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconStar from '@tabler/icons-react/dist/esm/icons/IconStar.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import IconDownload from '@tabler/icons-react/dist/esm/icons/IconDownload.mjs'

import {
  TEMPLATE_CATALOG_SOURCES,
  type TemplateCatalogPackage,
  type TemplateGalleryApi,
  type TemplateGalleryState
} from '@tylina/editor-host/template-gallery'
import type { PersistedWorkspaceOpenResult } from '@tylina/editor-host/workspace-persistence'
import {
  createTemplateFilterOptions,
  filterTemplateCatalog,
  selectTemplateForGallery,
  type TemplateCatalogSourceFilter
} from './model'
import { useI18n } from '../../app/locale'
import { useDialogFocus } from '../../app/use-dialog-focus'

const defaultTemplateGalleryState: TemplateGalleryState = {
  version: 1,
  updatedAt: 0,
  favoriteTemplateSpecs: [],
  favoriteTemplates: [],
  recentTemplates: []
}

export function TemplateGalleryModal({
  api,
  isOpen,
  initialSelectedSpec,
  onClose,
  onOpenResult,
  onInsert
}: {
  api: TemplateGalleryApi
  isOpen: boolean
  initialSelectedSpec: string | null
  onClose: () => void
  onOpenResult: (result: PersistedWorkspaceOpenResult) => void
  onInsert?: ((template: TemplateCatalogPackage, signal: AbortSignal) => Promise<void>) | null
}): JSX.Element | null {
  const { t } = useI18n()
  const dialog = useRef<HTMLDivElement>(null)
  const selectedCard = useRef<HTMLDivElement>(null)
  const operation = useRef<AbortController | null>(null)
  const close = () => { operation.current?.abort(); onClose() }
  useDialogFocus(isOpen, dialog, close)
  useEffect(() => () => { operation.current?.abort() }, [isOpen])
  const [catalog, setCatalog] = useState<TemplateCatalogPackage[]>([])
  const [state, setState] = useState<TemplateGalleryState>(defaultTemplateGalleryState)
  const [selectedSpec, setSelectedSpec] = useState<string | null>(initialSelectedSpec)
  const [search, setSearch] = useState('')
  const [source, setSource] = useState<TemplateCatalogSourceFilter>('all')
  const [category, setCategory] = useState('all')
  const [discipline, setDiscipline] = useState('all')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<'draft' | 'folder' | 'insert' | null>(null)
  const sourceCatalog = useMemo(
    () => source === 'all'
      ? catalog
      : catalog.filter((template) => template.source === source),
    [catalog, source]
  )
  const filterOptions = useMemo(
    () => createTemplateFilterOptions(sourceCatalog),
    [sourceCatalog]
  )
  const filteredCatalog = useMemo(
    () =>
      filterTemplateCatalog({
        catalog,
        state,
        search,
        source,
        category,
        discipline,
        favoritesOnly
      }),
    [catalog, state, search, source, category, discipline, favoritesOnly]
  )
  const selectedTemplate = useMemo(
    () =>
      selectTemplateForGallery({
        catalog,
        filteredCatalog,
        requestedSpec: null,
        currentSpec: selectedSpec
      }),
    [catalog, filteredCatalog, selectedSpec]
  )
  const favoriteSpecs = useMemo(() => new Set(state.favoriteTemplateSpecs), [state])
  useEffect(() => {
    if (isOpen && status === 'ready') selectedCard.current?.scrollIntoView({ block: 'nearest' })
  }, [isOpen, status, selectedTemplate?.spec])

  useEffect(() => {
    if (!isOpen) {
      return
    }

    let cancelled = false
    let completeCatalogReady = false
    let bundledCatalogReady = false
    setCatalog([])
    setStatus('loading')
    setError(null)
    setSelectedSpec(initialSelectedSpec)
    if (initialSelectedSpec) {
      setSearch('')
      setSource('all')
      setCategory('all')
      setDiscipline('all')
      setFavoritesOnly(false)
    }

    void api.loadState().then((nextState) => {
      if (!cancelled) setState(nextState)
    }).catch((nextError) => {
      if (!cancelled) {
        setError(nextError instanceof Error ? nextError.message : String(nextError))
      }
    })

    void api.loadBundledCatalog()
      .then((bundledCatalog) => {
        if (cancelled || completeCatalogReady || bundledCatalog.length === 0) return
        bundledCatalogReady = true
        setCatalog(bundledCatalog)
        setStatus('ready')
      })
      .catch(() => undefined)

    void api.loadCatalog()
      .then((nextCatalog) => {
        if (cancelled) return
        completeCatalogReady = true
        setCatalog(nextCatalog)
        setStatus('ready')
      })
      .catch((nextError) => {
        if (cancelled) return
        if (bundledCatalogReady) return
        setStatus('failed')
        setError(nextError instanceof Error ? nextError.message : String(nextError))
      })

    return () => {
      cancelled = true
    }
  }, [api, initialSelectedSpec, isOpen])

  if (!isOpen) {
    return null
  }

  const isSelectedFavorite = selectedTemplate
    ? favoriteSpecs.has(selectedTemplate.spec)
    : false

  async function toggleFavorite(): Promise<void> {
    if (!selectedTemplate) {
      return
    }
    await toggleTemplateFavorite(selectedTemplate, !isSelectedFavorite)
  }

  async function toggleTemplateFavorite(
    template: TemplateCatalogPackage,
    nextIsFavorite: boolean
  ): Promise<void> {
    try { setState(await api.setFavorite(template, nextIsFavorite)) }
    catch (error) { setError(error instanceof Error ? error.message : String(error)) }
  }

  async function initializeSelectedTemplate(kind: 'draft' | 'folder' | 'insert'): Promise<void> {
    if (!selectedTemplate || pendingAction) {
      return
    }

    setPendingAction(kind)
    setError(null)
    const controller = new AbortController()
    operation.current = controller
    try {
      if (kind === 'insert') {
        if (!onInsert) return
        await onInsert(selectedTemplate, controller.signal)
        controller.signal.throwIfAborted()
        void api.markUsed?.(selectedTemplate).catch(() => undefined)
        onClose()
        return
      }
      const result =
        kind === 'draft'
          ? await api.initializeAsDraft(selectedTemplate, controller.signal)
          : await api.initializeInFolder(selectedTemplate, controller.signal)
      controller.signal.throwIfAborted()
      if (result) {
        onOpenResult(result)
        onClose()
      }
    } catch (nextError) {
      if (!controller.signal.aborted) setError(nextError instanceof Error ? nextError.message : String(nextError))
    } finally {
      if (operation.current === controller) { operation.current = null; setPendingAction(null) }
    }
  }

  return (
    <div className="templateGalleryOverlay" role="dialog" aria-modal="true" aria-label={t('template.title')} ref={dialog}>
      <section className="templateGalleryWindow" aria-label={t('template.configure')}>
        <header className="templateGalleryHeader">
          <div>
            <h1>{t('template.title')}</h1>
            <p>{t('template.subtitle')}</p>
          </div>
          <button
            className="templateGalleryCloseButton"
            type="button"
            aria-label={t('template.close')}
            onClick={close}
          >
            <IconX size={22} stroke={1.8} aria-hidden="true" />
          </button>
        </header>
        <div className="templateGalleryBody">
          <aside className="templateGalleryLibrary" aria-label={t('template.collections')}>
            <div className="templateGalleryLibraryTitle">
              <IconCategory size={17} stroke={1.9} aria-hidden="true" />
              <span>{t('template.collections')}</span>
            </div>
            <div className="templateGalleryCategoryList">
              {(['all', ...TEMPLATE_CATALOG_SOURCES] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  data-template-source={option}
                  data-active={source === option ? 'true' : 'false'}
                  onClick={() => {
                    setSource(option)
                    setCategory('all')
                  }}
                >
                  <span>{formatTemplateSource(option, t)}</span>
                  <span>{countTemplatesInSource(catalog, option)}</span>
                </button>
              ))}
              <div className="templateGalleryLibrarySectionLabel">
                {t('template.categories')}
              </div>
              {filterOptions.categories.map((option) => (
                <button
                  key={option}
                  type="button"
                  data-active={category === option ? 'true' : 'false'}
                  onClick={() => setCategory(option)}
                >
                  <span>{formatTemplateOption(option, t('template.all'))}</span>
                  <span>{countTemplatesInCategory(sourceCatalog, option)}</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="templateGalleryCatalog" aria-label={t('template.title')}>
            <div className="templateGalleryFilters" aria-label={t('template.filters')}>
              <label className="templateGallerySearch">
                <IconSearch size={17} stroke={1.8} aria-hidden="true" />
                <input
                  data-template-search
                  placeholder={t('template.search')}
                  value={search}
                  onInput={(event) => setSearch(event.currentTarget.value)}
                />
              </label>
              <div className="templateGalleryFilterTools">
                <IconAdjustmentsHorizontal size={17} stroke={1.8} aria-hidden="true" />
                <select
                  aria-label={t('template.discipline')}
                  value={discipline}
                  onChange={(event) => setDiscipline(event.currentTarget.value)}
                >
                  {filterOptions.disciplines.map((option) => (
                    <option key={option} value={option}>
                      {formatTemplateOption(option, t('template.all'))}
                    </option>
                  ))}
                </select>
                <button
                  className="templateGalleryFavoriteFilter"
                  data-active={favoritesOnly ? 'true' : 'false'}
                  type="button"
                  title={t('template.showFavorites')}
                  aria-label={t('template.showFavorites')}
                  onClick={() => setFavoritesOnly((isActive) => !isActive)}
                >
                  <IconStar size={16} stroke={1.9} aria-hidden="true" />
                  <span>{t('template.favorites')}</span>
                </button>
              </div>
            </div>
            <div className="templateGalleryResultsHeader">
              <span>{t('template.count', { count: filteredCatalog.length })}</span>
              <span>
                {source === 'all'
                  ? formatTemplateOption(category, t('template.all'))
                  : formatTemplateSource(source, t)}
              </span>
            </div>
            <div className="templateGalleryList" data-status={status}>
              {status === 'loading' ? <div className="templateGalleryStateText">{t('template.loading')}</div> : null}
              {status === 'failed' ? (
                <div className="templateGalleryStateText">{error ?? t('template.failed')}</div>
              ) : null}
              {status === 'ready' && filteredCatalog.length === 0 ? (
                <div className="templateGalleryStateText">{t('template.empty')}</div>
              ) : null}
              {status === 'ready'
                ? filteredCatalog.map((template) => {
                    const isFavorite = favoriteSpecs.has(template.spec)

                    return (
                      <div
                        className="templateGalleryCard"
                        data-selected={
                          selectedTemplate?.spec === template.spec ? 'true' : 'false'
                        }
                        key={template.spec}
                        ref={selectedTemplate?.spec === template.spec ? selectedCard : null}
                      >
                        <button
                          className="templateGalleryCardMain"
                          data-source={template.source}
                          aria-pressed={selectedTemplate?.spec === template.spec}
                          type="button"
                          onClick={() => setSelectedSpec(template.spec)}
                        >
                          <TemplateThumbnail template={template} />
                          <span className="templateGalleryCardText">
                            <span className="templateGalleryCardTitle">{template.name}</span>
                            <span className="templateGalleryCardDescription">
                              {template.description || t('template.descriptionFallback')}
                            </span>
                            <span className="templateGalleryCardMeta">
                              <span>{formatTemplateSource(template.source, t)}</span>
                              <span>{template.categories[0] ?? 'template'}</span>
                            </span>
                          </span>
                        </button>
                        <button
                          className="templateGalleryCardFavoriteButton"
                          data-template-card-favorite={template.spec}
                          data-active={isFavorite ? 'true' : 'false'}
                          aria-pressed={isFavorite}
                          type="button"
                          title={isFavorite ? t('template.removeFavorite') : t('template.addFavorite')}
                          aria-label={isFavorite ? t('template.removeFavorite') : t('template.addFavorite')}
                          onClick={() => {
                            void toggleTemplateFavorite(template, !isFavorite)
                          }}
                        >
                          <IconStar
                            className={
                              isFavorite
                                ? 'templateGalleryCardStar isFavorite'
                                : 'templateGalleryCardStar'
                            }
                            fill={isFavorite ? 'currentColor' : 'none'}
                            size={17}
                            stroke={1.8}
                            aria-hidden="true"
                          />
                        </button>
                      </div>
                    )
                  })
                : null}
            </div>
          </section>
          <aside className="templateGalleryDetail" aria-label={t('template.details')}>
            {selectedTemplate ? (
              <>
                <div className="templateGalleryDetailPreview">
                  <TemplateThumbnail template={selectedTemplate} large />
                </div>
                <div className="templateGalleryDetailInfo">
                  <div className="templateGalleryDetailTitleRow">
                    <div>
                      <h2>{selectedTemplate.name}</h2>
                      <span>{formatTemplateSource(selectedTemplate.source, t)}</span>
                    </div>
                    <button
                      className="templateGalleryFavoriteButton"
                      data-template-favorite
                      data-active={isSelectedFavorite ? 'true' : 'false'}
                      aria-pressed={isSelectedFavorite}
                      type="button"
                      title={isSelectedFavorite ? t('template.removeFavorite') : t('template.addFavorite')}
                      aria-label={isSelectedFavorite ? t('template.removeFavorite') : t('template.addFavorite')}
                      onClick={() => {
                        void toggleFavorite()
                      }}
                    >
                      <IconStar
                        fill={isSelectedFavorite ? 'currentColor' : 'none'}
                        size={19}
                        stroke={1.8}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                  <p className="templateGalleryDescription">{selectedTemplate.description}</p>
                  <dl className="templateGalleryMeta">
                    <div>
                      <dt>{t('template.source')}</dt>
                      <dd>{formatTemplateSource(selectedTemplate.source, t)}</dd>
                    </div>
                    <div>
                      <dt>{t('template.authors')}</dt>
                      <dd>{selectedTemplate.authors.join(', ') || t('template.unknown')}</dd>
                    </div>
                    <div>
                      <dt>{t('template.license')}</dt>
                      <dd>{selectedTemplate.license || t('template.unknown')}</dd>
                    </div>
                    <div>
                      <dt>{t('template.categories')}</dt>
                      <dd>{selectedTemplate.categories.join(', ') || t('template.none')}</dd>
                    </div>
                  </dl>
                </div>
              </>
            ) : (
              <div className="templateGalleryStateText">{t('template.select')}</div>
            )}
          </aside>
        </div>
        <footer className="templateGalleryFooter">
          <div className="templateGallerySelection">
            <span>{selectedTemplate?.name ?? t('template.select')}</span>
            {error ? <p className="templateGalleryError" role="alert">{error}</p> : null}
          </div>
          <div className="templateGalleryActions">
            {api.prepareForInsertion && <button data-template-action="insert" type="button"
              disabled={!selectedTemplate || Boolean(pendingAction) || !onInsert}
              title={!onInsert ? t('template.finishEditing') : t('template.insertDescription')}
              aria-busy={pendingAction === 'insert'} onClick={() => void initializeSelectedTemplate('insert')}>
              <IconFilePlus size={18} stroke={1.8} aria-hidden="true" /><span>{t('template.insert')}</span>
            </button>}
            {api.draftsAvailable !== false && <button data-template-action="draft" type="button"
              disabled={!selectedTemplate || Boolean(pendingAction)} aria-busy={pendingAction === 'draft'}
              onClick={() => void initializeSelectedTemplate('draft')}>
              <IconFilePlus size={18} stroke={1.8} aria-hidden="true" /><span>{t('template.openDraft')}</span>
            </button>}
            <button data-template-action="folder" type="button" disabled={!selectedTemplate || Boolean(pendingAction)}
              aria-busy={pendingAction === 'folder'} onClick={() => void initializeSelectedTemplate('folder')}>
              {api.folderAction === 'download' ? <IconDownload size={18} stroke={1.8} aria-hidden="true" />
                : <IconFolderPlus size={18} stroke={1.8} aria-hidden="true" />}
              <span>{t(api.folderAction === 'download' ? 'template.download' : 'template.openFolder')}</span>
            </button>
          </div>
        </footer>
      </section>
    </div>
  )
}

function TemplateThumbnail({
  template,
  large = false
}: {
  template: TemplateCatalogPackage
  large?: boolean
}): JSX.Element {
  return (
    <span
      className="templateGalleryThumbnail"
      data-large={large ? 'true' : 'false'}
      data-source={template.source}
    >
      {template.thumbnailUrl ? (
        <img
          src={template.thumbnailUrl}
          alt=""
          decoding="async"
          draggable={false}
          loading="lazy"
        />
      ) : (
        <span className="templateGalleryThumbnailFallback" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </span>
      )}
    </span>
  )
}

function formatTemplateSource(
  source: TemplateCatalogSourceFilter,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (source === 'tylina-slides') return t('template.sourceTylinaSlides')
  if (source === 'tylina-scenarios') return t('template.sourceTylinaScenarios')
  if (source === 'typst-universe') return t('template.sourceUniverse')
  return t('template.all')
}

function formatTemplateOption(value: string, allLabel: string): string {
  if (value === 'all') {
    return allLabel
  }
  return value
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function countTemplatesInCategory(catalog: TemplateCatalogPackage[], category: string): number {
  if (category === 'all') {
    return catalog.length
  }
  return catalog.filter((template) => template.categories.includes(category)).length
}

function countTemplatesInSource(
  catalog: TemplateCatalogPackage[],
  source: TemplateCatalogSourceFilter
): number {
  if (source === 'all') return catalog.length
  return catalog.filter((template) => template.source === source).length
}
