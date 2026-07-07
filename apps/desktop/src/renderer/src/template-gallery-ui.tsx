import { useEffect, useMemo, useState } from 'react'
import type { JSX } from 'react'
import {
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
    setState(await api.setFavorite(selectedTemplate, !isSelectedFavorite))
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
          <h1>Configure new project</h1>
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
          <section className="templateGalleryCatalog" aria-label="Templates">
            <div className="templateGalleryFilters">
              <label className="templateGallerySearch">
                <IconSearch size={17} stroke={1.8} aria-hidden="true" />
                <input
                  data-template-search
                  placeholder="Search templates"
                  value={search}
                  onInput={(event) => setSearch(event.currentTarget.value)}
                />
              </label>
              <select
                aria-label="Template category"
                value={category}
                onChange={(event) => setCategory(event.currentTarget.value)}
              >
                {filterOptions.categories.map((option) => (
                  <option key={option} value={option}>
                    {formatTemplateOption(option)}
                  </option>
                ))}
              </select>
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
                <IconStar size={17} stroke={1.8} aria-hidden="true" />
              </button>
            </div>
            <div className="templateGalleryGrid" data-status={status}>
              {status === 'loading' ? <div className="templateGalleryStateText">Loading</div> : null}
              {status === 'failed' ? (
                <div className="templateGalleryStateText">{error ?? 'Failed to load templates'}</div>
              ) : null}
              {status === 'ready' && filteredCatalog.length === 0 ? (
                <div className="templateGalleryStateText">No templates</div>
              ) : null}
              {status === 'ready'
                ? filteredCatalog.map((template) => (
                    <button
                      className="templateGalleryCard"
                      data-selected={selectedTemplate?.spec === template.spec ? 'true' : 'false'}
                      key={template.spec}
                      type="button"
                      onClick={() => setSelectedSpec(template.spec)}
                    >
                      <TemplateThumbnail template={template} />
                      <span className="templateGalleryCardTitle">
                        <IconStar
                          className={
                            favoriteSpecs.has(template.spec)
                              ? 'templateGalleryCardStar isFavorite'
                              : 'templateGalleryCardStar'
                          }
                          size={16}
                          stroke={1.8}
                          aria-hidden="true"
                        />
                        {template.name}
                      </span>
                    </button>
                  ))
                : null}
            </div>
          </section>
          <aside className="templateGalleryDetail" aria-label="Template details">
            {selectedTemplate ? (
              <>
                <TemplateThumbnail template={selectedTemplate} large />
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
                    <IconStar size={19} stroke={1.8} aria-hidden="true" />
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
                    <span>{pendingAction === 'draft' ? 'Opening' : 'Open as Untitled'}</span>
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
                    <span>{pendingAction === 'folder' ? 'Creating' : 'Save to Folder'}</span>
                  </button>
                </div>
                {error ? <p className="templateGalleryError">{error}</p> : null}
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
