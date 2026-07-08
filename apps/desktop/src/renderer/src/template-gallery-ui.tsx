import { useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import {
  IconAdjustmentsHorizontal,
  IconCategory,
  IconFilePlus,
  IconFolderPlus,
  IconSearch,
  IconStar,
  IconX
} from '@tabler/icons-react'

import type {
  TemplateCatalogPackage,
  TemplateGalleryApi,
  TemplateGalleryState
} from '../../shared/template-gallery'
import type { PersistedWorkspaceOpenResult } from '../../shared/workspace-persistence'
import {
  createTemplateFilterOptions,
  filterTemplateCatalog,
  selectTemplateForGallery
} from './template-gallery-model'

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
  onOpenResult
}: {
  api: TemplateGalleryApi
  isOpen: boolean
  initialSelectedSpec: string | null
  onClose: () => void
  onOpenResult: (result: PersistedWorkspaceOpenResult) => void
}): JSX.Element | null {
  const [catalog, setCatalog] = useState<TemplateCatalogPackage[]>([])
  const [state, setState] = useState<TemplateGalleryState>(defaultTemplateGalleryState)
  const [selectedSpec, setSelectedSpec] = useState<string | null>(initialSelectedSpec)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [discipline, setDiscipline] = useState('all')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [error, setError] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<'draft' | 'folder' | null>(null)
  const filterOptions = useMemo(() => createTemplateFilterOptions(catalog), [catalog])
  const filteredCatalog = useMemo(
    () =>
      filterTemplateCatalog({
        catalog,
        state,
        search,
        category,
        discipline,
        favoritesOnly
      }),
    [catalog, state, search, category, discipline, favoritesOnly]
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
    if (!isOpen) {
      return
    }

    let cancelled = false
    setStatus('loading')
    setError(null)
    setSelectedSpec(initialSelectedSpec)

    void Promise.all([api.loadCatalog(), api.loadState()])
      .then(([nextCatalog, nextState]) => {
        if (cancelled) {
          return
        }
        setCatalog(nextCatalog)
        setState(nextState)
        setStatus('ready')
      })
      .catch((nextError) => {
        if (cancelled) {
          return
        }
        setStatus('failed')
        setError(nextError instanceof Error ? nextError.message : String(nextError))
      })

    return () => {
      cancelled = true
    }
  }, [api, initialSelectedSpec, isOpen])

  useEffect(() => {
    if (!isOpen || !selectedTemplate) {
      return
    }
    setSelectedSpec(selectedTemplate.spec)
  }, [isOpen, selectedTemplate?.spec])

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
    setState(await api.setFavorite(template, nextIsFavorite))
  }

  async function initializeSelectedTemplate(kind: 'draft' | 'folder'): Promise<void> {
    if (!selectedTemplate || pendingAction) {
      return
    }

    setPendingAction(kind)
    setError(null)
    try {
      const result =
        kind === 'draft'
          ? await api.initializeAsDraft(selectedTemplate)
          : await api.initializeInFolder(selectedTemplate)
      if (result) {
        onOpenResult(result)
        onClose()
      }
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : String(nextError))
    } finally {
      setPendingAction(null)
    }
  }

  return (
    <div className="templateGalleryOverlay" role="dialog" aria-modal="true">
      <section className="templateGalleryWindow" aria-label="Configure new project">
        <header className="templateGalleryHeader">
          <div>
            <h1>Templates</h1>
            <p>Start from a Typst Universe template</p>
          </div>
          <button
            className="templateGalleryCloseButton"
            type="button"
            aria-label="Close template gallery"
            onClick={onClose}
          >
            <IconX size={22} stroke={1.8} aria-hidden="true" />
          </button>
        </header>
        <div className="templateGalleryBody">
          <aside className="templateGalleryLibrary" aria-label="Template collections">
            <div className="templateGalleryLibraryTitle">
              <IconCategory size={17} stroke={1.9} aria-hidden="true" />
              <span>Collections</span>
            </div>
            <div className="templateGalleryCategoryList">
              {filterOptions.categories.map((option) => (
                <button
                  key={option}
                  type="button"
                  data-active={category === option ? 'true' : 'false'}
                  onClick={() => setCategory(option)}
                >
                  <span>{formatTemplateOption(option)}</span>
                  <span>{countTemplatesInCategory(catalog, option)}</span>
                </button>
              ))}
            </div>
          </aside>
          <section className="templateGalleryCatalog" aria-label="Templates">
            <div className="templateGalleryFilters" aria-label="Template filters">
              <label className="templateGallerySearch">
                <IconSearch size={17} stroke={1.8} aria-hidden="true" />
                <input
                  data-template-search
                  placeholder="Search templates"
                  value={search}
                  onInput={(event) => setSearch(event.currentTarget.value)}
                />
              </label>
              <div className="templateGalleryFilterTools">
                <IconAdjustmentsHorizontal size={17} stroke={1.8} aria-hidden="true" />
                <select
                  aria-label="Template discipline"
                  value={discipline}
                  onChange={(event) => setDiscipline(event.currentTarget.value)}
                >
                  {filterOptions.disciplines.map((option) => (
                    <option key={option} value={option}>
                      {formatTemplateOption(option)}
                    </option>
                  ))}
                </select>
                <button
                  className="templateGalleryFavoriteFilter"
                  data-active={favoritesOnly ? 'true' : 'false'}
                  type="button"
                  title="Show favorite templates"
                  aria-label="Show favorite templates"
                  onClick={() => setFavoritesOnly((isActive) => !isActive)}
                >
                  <IconStar size={16} stroke={1.9} aria-hidden="true" />
                  <span>Favorites</span>
                </button>
              </div>
            </div>
            <div className="templateGalleryResultsHeader">
              <span>{filteredCatalog.length} templates</span>
              <span>{formatTemplateOption(category)}</span>
            </div>
            <div className="templateGalleryList" data-status={status}>
              {status === 'loading' ? <div className="templateGalleryStateText">Loading</div> : null}
              {status === 'failed' ? (
                <div className="templateGalleryStateText">{error ?? 'Failed to load templates'}</div>
              ) : null}
              {status === 'ready' && filteredCatalog.length === 0 ? (
                <div className="templateGalleryStateText">No templates</div>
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
                      >
                        <button
                          className="templateGalleryCardMain"
                          type="button"
                          onClick={() => setSelectedSpec(template.spec)}
                        >
                          <TemplateThumbnail template={template} />
                          <span className="templateGalleryCardText">
                            <span className="templateGalleryCardTitle">{template.name}</span>
                            <span className="templateGalleryCardDescription">
                              {template.description || 'Typst template'}
                            </span>
                            <span className="templateGalleryCardMeta">
                              <span>v{template.version}</span>
                              <span>{template.categories[0] ?? 'template'}</span>
                            </span>
                          </span>
                        </button>
                        <button
                          className="templateGalleryCardFavoriteButton"
                          data-template-card-favorite={template.spec}
                          data-active={isFavorite ? 'true' : 'false'}
                          type="button"
                          title={isFavorite ? 'Remove favorite' : 'Add favorite'}
                          aria-label={isFavorite ? 'Remove favorite' : 'Add favorite'}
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
          <aside className="templateGalleryDetail" aria-label="Template details">
            {selectedTemplate ? (
              <>
                <div className="templateGalleryDetailPreview">
                  <TemplateThumbnail template={selectedTemplate} large />
                </div>
                <div className="templateGalleryDetailInfo">
                  <div className="templateGalleryDetailTitleRow">
                    <div>
                      <h2>{selectedTemplate.name}</h2>
                      <span>v{selectedTemplate.version}</span>
                    </div>
                    <button
                      className="templateGalleryFavoriteButton"
                      data-template-favorite
                      data-active={isSelectedFavorite ? 'true' : 'false'}
                      type="button"
                      title={isSelectedFavorite ? 'Remove favorite' : 'Add favorite'}
                      aria-label={isSelectedFavorite ? 'Remove favorite' : 'Add favorite'}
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
                      <dt>Authors</dt>
                      <dd>{selectedTemplate.authors.join(', ') || 'Unknown'}</dd>
                    </div>
                    <div>
                      <dt>License</dt>
                      <dd>{selectedTemplate.license || 'Unknown'}</dd>
                    </div>
                    <div>
                      <dt>Categories</dt>
                      <dd>{selectedTemplate.categories.join(', ') || 'None'}</dd>
                    </div>
                  </dl>
                  <div className="templateGalleryActions">
                    <button
                      data-template-action="draft"
                      type="button"
                      disabled={Boolean(pendingAction)}
                      onClick={() => {
                        void initializeSelectedTemplate('draft')
                      }}
                    >
                      <IconFilePlus size={18} stroke={1.8} aria-hidden="true" />
                      <span>{pendingAction === 'draft' ? 'Opening' : 'Open as Draft'}</span>
                    </button>
                    <button
                      data-template-action="folder"
                      type="button"
                      disabled={Boolean(pendingAction)}
                      onClick={() => {
                        void initializeSelectedTemplate('folder')
                      }}
                    >
                      <IconFolderPlus size={18} stroke={1.8} aria-hidden="true" />
                      <span>{pendingAction === 'folder' ? 'Creating' : 'Open with Folder'}</span>
                    </button>
                  </div>
                  {error ? <p className="templateGalleryError">{error}</p> : null}
                </div>
              </>
            ) : (
              <div className="templateGalleryStateText">Select a template</div>
            )}
          </aside>
        </div>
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
    <span className="templateGalleryThumbnail" data-large={large ? 'true' : 'false'}>
      {template.thumbnailUrl ? (
        <img src={template.thumbnailUrl} alt="" draggable={false} loading="lazy" />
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

function formatTemplateOption(value: string): string {
  if (value === 'all') {
    return 'All'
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
