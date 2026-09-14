import { useOwnedViewState } from '../document-tools/use-view-control'
import IconGitBranch from '@tabler/icons-react/dist/esm/icons/IconGitBranch.mjs'
import { useEditorHost } from '../app/editor-host'
import { GitPanel } from '../git/panel'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import IconBooks from '@tabler/icons-react/dist/esm/icons/IconBooks.mjs'
import IconLibraryPlus from '@tabler/icons-react/dist/esm/icons/IconLibraryPlus.mjs'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconFunction from '@tabler/icons-react/dist/esm/icons/IconFunction.mjs'
import IconHierarchy3 from '@tabler/icons-react/dist/esm/icons/IconHierarchy3.mjs'
import IconListTree from '@tabler/icons-react/dist/esm/icons/IconListTree.mjs'
import IconMapPin from '@tabler/icons-react/dist/esm/icons/IconMapPin.mjs'
import IconPresentation from '@tabler/icons-react/dist/esm/icons/IconPresentation.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconQuote from '@tabler/icons-react/dist/esm/icons/IconQuote.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconTag from '@tabler/icons-react/dist/esm/icons/IconTag.mjs'
import IconTags from '@tabler/icons-react/dist/esm/icons/IconTags.mjs'
import IconVariable from '@tabler/icons-react/dist/esm/icons/IconVariable.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type {
  BibliographyEntry,
  DocumentNode,
  SourceRange,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import type { BibliographyInsertionState } from '../bibliography/use-controller'
import { filterBibliographyEntries } from '../bibliography/model'
import { CitationManager } from '../bibliography/manager'
import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument, SourceEditorSelection } from '../source-editor/model'
import { useI18n } from '../app/locale'
import {
  lspPositionToSourceOffset,
  groupSidebarLabels,
  mergeSidebarSourceItems,
  normalizeDocumentLabels,
  normalizeDocumentOutline,
  normalizeWorkspaceLabelLocations,
  type SidebarSourceItem
} from './sidebar-tools-model'
import { DocumentNodesTree } from './document-nodes'
import type { DocumentNodeArgumentEditing } from './document-node-argument-control'
import { SlidesSidebar, type SlidesSidebarModel } from '../document/slides-sidebar'
import type {
  DocumentNodeDuplicateRequest,
  DocumentNodeInsertRequest,
  DocumentNodeLensOutcome,
  DocumentNodeLensRequest,
  DocumentNodeMoveOutcome,
  DocumentNodeMoveRequest
} from './use-document-nodes-controller'
import type { DocumentNodeHierarchyRequest } from './use-document-node-hierarchy-controller'
import { useReferenceSidebarView } from './reference-view-preference'
import type { OutlineSidebarView } from './outline-view-preference'

type SidebarTool = 'outline' | 'bibliography' | 'nodes' | 'git'

export interface WorkspaceSidebarTooling {
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  bibliographyApi: Pick<TylinaApi['documentIntelligence'], 'bibliographyEntries'> | undefined
  citationIntelligence?: Pick<TylinaApi['documentIntelligence'],
    'bibliographyEntries' | 'inspectBibliographyFile' | 'validateWorkspace'>
  citationFileOwner?: CanonicalFileOwner
  documentNodesApi: Pick<TylinaApi['documentIntelligence'], 'documentNodes'> | undefined
  bibliographyInsertionState: BibliographyInsertionState
  prepareGitMutation?(rootPath: string): Promise<boolean>
  selectedDocumentSourceRange: SourceRange | null
  documentNodeArgumentEditing?: DocumentNodeArgumentEditing
  onNavigate: (
    filePath: string,
    selection: SourceEditorSelection,
    options?: {
      preserveExactSelection?: boolean
      preserveDocumentPageCount?: boolean
      focusDocument?: boolean
    }
  ) => void
  onSelectDocumentNode?: (node: DocumentNode) => void
  onInsertCitation: (entry: BibliographyEntry) => Promise<void>
  onCopy: (text: string) => void
  onPreviewDocumentNode: (range: SourceRange | null) => void
  onMoveDocumentNode: (
    request: DocumentNodeMoveRequest
  ) => Promise<DocumentNodeMoveOutcome>
  onChangeDocumentNodeHierarchy: (
    request: DocumentNodeHierarchyRequest
  ) => Promise<DocumentNodeMoveOutcome>
  onDuplicateDocumentNodeBelow: (
    request: DocumentNodeDuplicateRequest
  ) => Promise<DocumentNodeMoveOutcome>
  onPreviewDocumentNodeMove: (request: DocumentNodeMoveRequest) => Promise<void>
  onCancelDocumentNodeMovePreview: () => void
  onInsertDocumentNodeBelow: (
    request: DocumentNodeInsertRequest
  ) => Promise<DocumentNodeMoveOutcome>
  onOpenDocumentNodeLens: (
    request: DocumentNodeLensRequest
  ) => Promise<DocumentNodeLensOutcome>
}

export function WorkspaceSidebarTools({
  tooling,
  workspaceRootPath = tooling.workspace.rootPath,
  nodesOpenRequestId = 0,
  gitOpenRequestId = 0,
  slides,
  outlineView,
  onOutlineViewChange
}: {
  tooling: WorkspaceSidebarTooling
  workspaceRootPath?: string
  nodesOpenRequestId?: number
  gitOpenRequestId?: number
  slides?: SlidesSidebarModel
  outlineView?: OutlineSidebarView
  onOutlineViewChange?: (view: OutlineSidebarView) => void
}): JSX.Element {
  const { t } = useI18n()
  const editorHost = useEditorHost()
  const git = editorHost?.workspaceGit
  const gitReturnFocus = useRef<HTMLElement | null>(null)
  const gitPanelRef = useRef<HTMLElement>(null)
  const [gitHeaderActions, setGitHeaderActions] = useState<HTMLDivElement | null>(null)
  const slidesEnabled = slides?.navigation.enabled === true
  const slidesAvailable = Boolean(slides)
  const resolvedOutlineView = outlineView ??
    (slidesEnabled ? 'thumbnails' : 'outline')
  const [activeTool, setActiveTool] = useState<SidebarTool | null>(
    slidesEnabled ? 'outline' : null
  )
  const references = useReferenceSidebarView()
  const activeView = activeTool === 'bibliography' ? references.view : activeTool
  const activeToolRef = useRef(activeTool)
  activeToolRef.current = activeTool
  const slidesEnabledRef = useRef(slidesEnabled)
  const toolBeforeSlidesRef = useRef<SidebarTool | null>(null)
  const [items, setItems] = useState<SidebarSourceItem[]>([])
  const [documentNodes, setDocumentNodes] = useState<DocumentNode[]>([])
  const [documentNodesSourceRevision, setDocumentNodesSourceRevision] = useState<number | null>(null)
  const [bibliographyEntries, setBibliographyEntries] = useState<BibliographyEntry[]>([])
  const [bibliographyQuery, setBibliographyQuery] = useState('')
  const [citationManagerReturnFocus, setCitationManagerReturnFocus] =
    useState<HTMLElement | null>(null)
  const [copyNotice, setCopyNotice] = useState('')
  const copyNoticeTimerRef = useRef<number | null>(null)
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set())
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    if (gitOpenRequestId > 0) {
      gitReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      setActiveTool('git')
    }
  }, [gitOpenRequestId])
  useEffect(() => {
    if (activeTool === 'git') gitPanelRef.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
  }, [activeTool])
  const toggleTool = (tool: SidebarTool | null) => {
    if (tool === 'git' && activeTool !== 'git') gitReturnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (activeTool === 'git' && tool === null && gitReturnFocus.current?.isConnected) gitReturnFocus.current.focus({ preventScroll: true })
    setActiveTool(tool)
  }

  useOwnedViewState('sidebarTool', activeTool === 'outline' ? resolvedOutlineView : activeView ?? 'none', (value) => {
    if (value === 'git' && !git) throw new Error('Git is unavailable in this host')
    if (value === 'thumbnails' && (!slidesAvailable || !onOutlineViewChange)) throw new Error('Slide thumbnails are unavailable')
    if (value === 'outline' || value === 'thumbnails') {
      onOutlineViewChange?.(value)
      toggleTool('outline')
    } else if (value === 'bibliography' || value === 'labels') {
      references.setView(value)
      toggleTool('bibliography')
    } else toggleTool(value === 'none' ? null : value)
  })

  useEffect(() => {
    if (nodesOpenRequestId > 0) setActiveTool('nodes')
  }, [nodesOpenRequestId])

  useEffect(() => {
    const wasEnabled = slidesEnabledRef.current
    slidesEnabledRef.current = slidesEnabled
    if (slidesEnabled && !wasEnabled) {
      toolBeforeSlidesRef.current = activeToolRef.current
      setActiveTool('outline')
      return
    }
    if (!slidesEnabled && wasEnabled) {
      setActiveTool(toolBeforeSlidesRef.current)
      toolBeforeSlidesRef.current = null
    }
  }, [slidesEnabled])

  useEffect(() => {
    if (activeView === 'git') { setStatus('idle'); return }
    if (!activeView) {
      setItems([])
      setBibliographyEntries([])
      setDocumentNodes([])
      setDocumentNodesSourceRevision(null)
      setStatus('idle')
      return
    }
    if (activeView === 'outline' && resolvedOutlineView === 'thumbnails' && slidesAvailable) {
      setItems([])
      setBibliographyEntries([])
      setDocumentNodes([])
      setDocumentNodesSourceRevision(null)
      setStatus('ready')
      setError('')
      return
    }
    let cancelled = false
    setStatus('loading')
    setError('')
    if (activeView === 'bibliography') {
      setItems([])
      setDocumentNodes([])
      setDocumentNodesSourceRevision(null)
      if (!tooling.bibliographyApi) {
        setStatus('failed')
        setError(t('common.notReady'))
        return
      }
      void tooling.bibliographyApi.bibliographyEntries({
        workspace: tooling.workspace
      }).then((entries) => {
        if (cancelled) return
        setBibliographyEntries(entries)
        setStatus('ready')
      }).catch((loadError: unknown) => {
        if (cancelled) return
        setError(loadError instanceof Error ? loadError.message : t('bib.unavailable'))
        setStatus('failed')
      })
      return () => {
        cancelled = true
      }
    }
    if (activeView === 'nodes') {
      setItems([])
      setBibliographyEntries([])
      if (!tooling.documentNodesApi) {
        setStatus('failed')
        setError(t('common.notReady'))
        return
      }
      void tooling.documentNodesApi.documentNodes({
        workspace: tooling.workspace,
        filePath: tooling.document.filePath
      }).then((nodes) => {
        if (cancelled) return
        setDocumentNodes(nodes)
        setDocumentNodesSourceRevision(tooling.workspace.sourceRevision)
        setStatus('ready')
      }).catch((loadError: unknown) => {
        if (cancelled) return
        setError(loadError instanceof Error ? loadError.message : t('nodes.unavailable'))
        setStatus('failed')
      })
      return () => {
        cancelled = true
      }
    }
    setDocumentNodes([])
    setDocumentNodesSourceRevision(null)
    setBibliographyEntries([])
    if (!tooling.session) {
      setStatus('failed')
      setError(t('common.notReady'))
      return
    }
    const request = activeView === 'outline'
      ? tooling.session.requestSyncedDocumentSymbols({
          workspace: tooling.workspace,
          document: tooling.document
        }).then((result) => normalizeDocumentOutline(result, tooling.document.filePath))
      : Promise.all([
          tooling.session.requestSyncedDocumentSymbols({
            workspace: tooling.workspace,
            document: tooling.document
          }),
          tooling.session.executeSyncedCommand({
            workspace: tooling.workspace,
            document: tooling.document,
            command: 'tinymist.getWorkspaceLabels',
            args: []
          })
        ]).then(([documentResult, workspaceResult]) => groupSidebarLabels(
          mergeSidebarSourceItems(
            normalizeDocumentLabels(documentResult, tooling.document.filePath),
            normalizeWorkspaceLabelLocations(workspaceResult, tooling.workspace)
          )
        ))
    void request.then((nextItems) => {
      if (cancelled) return
      setItems(nextItems)
      setExpandedItems(
        activeView === 'outline'
          ? new Set(collectExpandableItemIds(nextItems))
          : new Set()
      )
      setStatus('ready')
    }).catch((loadError: unknown) => {
      if (cancelled) return
      setError(loadError instanceof Error ? loadError.message : 'Tinymist data is unavailable')
      setStatus('failed')
    })
    return () => {
      cancelled = true
    }
  }, [
    activeView,
    tooling.session,
    tooling.workspace.rootPath,
    tooling.workspace.sourceRevision,
    tooling.document.uri,
    tooling.bibliographyApi,
    tooling.documentNodesApi,
    resolvedOutlineView,
    slidesAvailable,
    t
  ])

  useEffect(() => {
    if (activeTool !== 'nodes') tooling.onPreviewDocumentNode(null)
    return () => tooling.onPreviewDocumentNode(null)
  }, [activeTool, tooling.onPreviewDocumentNode])

  useEffect(() => () => {
    if (copyNoticeTimerRef.current !== null) window.clearTimeout(copyNoticeTimerRef.current)
  }, [])

  const filteredBibliographyEntries = useMemo(
    () => filterBibliographyEntries(bibliographyEntries, bibliographyQuery),
    [bibliographyEntries, bibliographyQuery]
  )
  const showingSlideThumbnails = activeTool === 'outline' &&
    resolvedOutlineView === 'thumbnails' && Boolean(slides)

  const copyBibliographyKey = (key: string): void => {
    tooling.onCopy(key)
    if (copyNoticeTimerRef.current !== null) window.clearTimeout(copyNoticeTimerRef.current)
    setCopyNotice(key)
    copyNoticeTimerRef.current = window.setTimeout(() => {
      copyNoticeTimerRef.current = null
      setCopyNotice('')
    }, 1800)
  }

  return (
    <div className="workspaceSidebarTools" data-active={activeTool ? 'true' : 'false'}>
      {activeTool ? (
        <section
          className="workspaceSidebarToolPanel"
          ref={gitPanelRef}
          aria-label={showingSlideThumbnails ? t('slides.outline') : toolTitle(activeView!, t)}
        >
          <header>
            <span>{showingSlideThumbnails ? t('slides.outline') : toolTitle(activeView!, t)}</span>
            <div className="workspaceSidebarToolHeaderActions">
              {activeTool === 'git' ? <div className="workspaceSidebarToolHeaderActions" ref={setGitHeaderActions} /> : null}
              {activeTool === 'bibliography' ? <button type="button" className="workspaceSidebarViewSwitch"
                aria-label={t('citation.manager')} title={t('citation.manager')}
                onClick={(event) => setCitationManagerReturnFocus(event.currentTarget)}>
                <IconLibraryPlus size={14} stroke={1.9} />
              </button> : null}
              {activeTool === 'bibliography' ? <button type="button" className="workspaceSidebarViewSwitch"
                aria-label={t(references.view === 'labels' ? 'tool.bibliography' : 'tool.labels')}
                title={t(references.view === 'labels' ? 'tool.bibliography' : 'tool.labels')}
                onClick={() => references.setView(references.view === 'labels' ? 'bibliography' : 'labels')}>
                {references.view === 'labels' ? <IconBooks size={14} stroke={1.9} /> : <IconTags size={14} stroke={1.9} />}
              </button> : null}
              {activeTool === 'outline' && slides && onOutlineViewChange ? (
                <button className="workspaceSidebarViewSwitch"
                  aria-label={resolvedOutlineView === 'thumbnails'
                    ? t('slides.showDocumentOutline')
                    : t('slides.showThumbnails')}
                  data-action="toggle-outline-view"
                  data-outline-view={resolvedOutlineView}
                  onClick={() => onOutlineViewChange(
                    resolvedOutlineView === 'thumbnails' ? 'outline' : 'thumbnails'
                  )}
                  title={resolvedOutlineView === 'thumbnails'
                    ? t('slides.showDocumentOutline')
                    : t('slides.showThumbnails')}
                  type="button"
                >
                  {resolvedOutlineView === 'thumbnails'
                    ? <IconHierarchy3 size={14} stroke={1.9} />
                    : <IconPresentation size={14} stroke={1.9} />}
                </button>
              ) : null}
              <button
                aria-label={`${t('common.close')} ${toolTitle(activeView!, t)}`}
                onClick={() => toggleTool(null)}
                type="button"
              >
                <IconX size={14} stroke={1.9} />
              </button>
            </div>
          </header>
          <div
            className="workspaceSidebarToolContent"
            data-tool={activeTool}
            data-reference-view={activeTool === 'bibliography' ? references.view : undefined}
            data-outline-view={activeTool === 'outline' ? resolvedOutlineView : undefined}
            data-slides-mode={showingSlideThumbnails ? 'true' : 'false'}
          >
            {activeTool === 'git' && git ? <GitPanel key={workspaceRootPath} api={git} rootPath={workspaceRootPath}
              workspace={tooling.workspace} documentIntelligence={editorHost?.documentIntelligence}
              selectedSourceRange={tooling.selectedDocumentSourceRange}
              prepareMutation={tooling.prepareGitMutation ?? (async () => false)} headerActions={gitHeaderActions} /> : null}
            {showingSlideThumbnails && slides ? (
              <SlidesSidebar
                model={slides}
                onNavigateToSource={(range) => tooling.onNavigate(
                  range.filePath,
                  { start: range.start.offset, end: range.end.offset },
                  {
                    preserveExactSelection: true,
                    preserveDocumentPageCount: true,
                    focusDocument: false
                  }
                )}
              />
            ) : null}
            {!showingSlideThumbnails && status === 'loading' ? <p className="workspaceSidebarToolState">{t('tool.loading')}</p> : null}
            {!showingSlideThumbnails && status === 'failed' ? <p className="workspaceSidebarToolState isError">{error}</p> : null}
            {activeView === 'bibliography' && status === 'ready' ? (
              <>
                <label className="workspaceSidebarBibliographySearch">
                  <IconSearch size={13} stroke={1.8} aria-hidden="true" />
                  <input
                    value={bibliographyQuery}
                    placeholder={t('bib.search')}
                    onChange={(event) => setBibliographyQuery(event.currentTarget.value)}
                  />
                </label>
                {filteredBibliographyEntries.length === 0 ? (
                  <p className="workspaceSidebarToolState">{t('bib.none')}</p>
                ) : (
                  <BibliographyList
                    entries={filteredBibliographyEntries}
                    insertionState={tooling.bibliographyInsertionState}
                    copyNotice={copyNotice}
                    onInsert={tooling.onInsertCitation}
                    onCopy={copyBibliographyKey}
                  />
                )}
              </>
            ) : null}
            {activeTool === 'nodes' && status === 'ready' && documentNodes.length === 0 ? (
              <p className="workspaceSidebarToolState">{t('nodes.none')}</p>
            ) : null}
            {activeTool === 'nodes' && status === 'ready' &&
            documentNodesSourceRevision !== null && documentNodes.length > 0 ? (
              <DocumentNodesTree
                nodes={documentNodes}
                filePath={tooling.document.filePath}
                source={tooling.workspace.files[tooling.document.filePath]?.contents ?? ''}
                sourceRevision={documentNodesSourceRevision}
                selectedSourceRange={
                  documentNodesSourceRevision === tooling.workspace.sourceRevision
                    ? tooling.selectedDocumentSourceRange
                    : null
                }
                onNavigate={(node) => {
                  tooling.onSelectDocumentNode?.(node)
                  tooling.onNavigate(node.range.filePath, {
                    start: node.range.start.offset,
                    end: node.range.end.offset
                  }, { preserveExactSelection: true })
                }}
                onPreview={tooling.onPreviewDocumentNode}
                onCopy={tooling.onCopy}
                onOpenInLens={tooling.onOpenDocumentNodeLens}
                onPreviewMove={tooling.onPreviewDocumentNodeMove}
                onCancelMovePreview={tooling.onCancelDocumentNodeMovePreview}
                onMove={tooling.onMoveDocumentNode}
                onChangeHierarchy={tooling.onChangeDocumentNodeHierarchy}
                onDuplicateBelow={tooling.onDuplicateDocumentNodeBelow}
                onInsertBelow={tooling.onInsertDocumentNodeBelow}
                argumentEditing={tooling.documentNodeArgumentEditing}
              />
            ) : null}
            {!showingSlideThumbnails && activeTool !== 'git' && activeView !== 'bibliography' && activeTool !== 'nodes' &&
            status === 'ready' && items.length === 0 ? (
              <p className="workspaceSidebarToolState">{t('tool.none', { name: toolTitle(activeView!, t) })}</p>
            ) : null}
            {!showingSlideThumbnails && activeTool !== 'git' && activeView !== 'bibliography' && activeTool !== 'nodes' ? (
              <div className="workspaceSidebarToolList" role="tree">
                <SidebarToolTree
                  items={items}
                  depth={0}
                  expandedItems={expandedItems}
                  onToggle={(itemId) => setExpandedItems((current) => toggleSetItem(current, itemId))}
                  onNavigate={(item) => navigateToItem(tooling, item)}
                />
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
      <footer className="workspaceSidebarToolDock">
        <ToolButton tool="outline" activeTool={activeTool} icon={IconHierarchy3} onToggle={toggleTool} />
        <ToolButton tool="bibliography" activeTool={activeTool} icon={IconBooks} onToggle={toggleTool} />
        <ToolButton tool="nodes" activeTool={activeTool} icon={IconListTree} onToggle={toggleTool} />
        {git ? <ToolButton tool="git" activeTool={activeTool} icon={IconGitBranch} onToggle={toggleTool} /> : null}
      </footer>
      {citationManagerReturnFocus ? <CitationManager
        metadataApi={editorHost?.citationMetadata}
        intelligence={tooling.citationIntelligence}
        owner={tooling.citationFileOwner}
        workspace={tooling.workspace}
        compiledEntries={bibliographyEntries}
        returnFocus={citationManagerReturnFocus}
        onInsert={tooling.onInsertCitation}
        onNavigate={(filePath, start, end) => tooling.onNavigate(
          filePath,
          { start, end },
          { preserveExactSelection: true }
        )}
        onCopy={tooling.onCopy}
        onClose={() => setCitationManagerReturnFocus(null)}
      /> : null}
    </div>
  )
}

function BibliographyList({
  entries,
  insertionState,
  copyNotice,
  onInsert,
  onCopy
}: {
  entries: BibliographyEntry[]
  insertionState: BibliographyInsertionState
  copyNotice: string
  onInsert: (entry: BibliographyEntry) => Promise<void>
  onCopy: (key: string) => void
}): JSX.Element {
  const { t } = useI18n()
  const isBusy = insertionState.stage === 'planning' || insertionState.stage === 'inserting'
  return (
    <div className="workspaceSidebarBibliographyList">
      {insertionState.stage === 'error' ? (
        <p className="workspaceSidebarBibliographyNotice isError">
          {bibliographyInsertionIssueLabel(insertionState.issue, t)}
        </p>
      ) : insertionState.stage === 'success' ? (
        <p className="workspaceSidebarBibliographyNotice" role="status">
          {t('bib.inserted', { key: insertionState.key })}
        </p>
      ) : isBusy ? (
        <p className="workspaceSidebarBibliographyNotice">{t('bib.preparing')}</p>
      ) : copyNotice ? (
        <p className="workspaceSidebarBibliographyNotice" role="status">
          {t('bib.copied')}
        </p>
      ) : null}
      {entries.map((entry) => (
        <div className="workspaceSidebarBibliographyRow" key={entry.key}>
          <button
            className="workspaceSidebarBibliographyEntry"
            type="button"
            title={t('bib.insertTitle', { key: entry.key })}
            disabled={isBusy}
            onClick={() => void onInsert(entry)}
          >
            <IconQuote size={13} stroke={1.8} aria-hidden="true" />
            <span>
              <strong>{entry.title || entry.key}</strong>
              <small>{entry.key}</small>
            </span>
          </button>
          <button
            className="workspaceSidebarBibliographyAction"
            type="button"
            title={copyNotice === entry.key ? t('bib.copied') : t('bib.copyKey')}
            aria-label={copyNotice === entry.key ? t('bib.copied') : t('bib.copyKey')}
            onClick={() => onCopy(entry.key)}
          >
            <IconCopy size={13} stroke={1.8} />
          </button>
        </div>
      ))}
    </div>
  )
}

function bibliographyInsertionIssueLabel(
  issue: Extract<BibliographyInsertionState, { stage: 'error' }>['issue'],
  t: ReturnType<typeof useI18n>['t']
): string {
  if (issue.code === 'not-ready') return t('common.notReady')
  if (issue.code === 'finish-lens') return t('bib.finishLens')
  if (issue.code === 'no-target') return t('bib.noTarget')
  if (issue.code === 'stale') return t('bib.stale')
  return issue.detail || t('bib.unavailable')
}

function ToolButton({ tool, activeTool, icon: ToolIcon, onToggle }: {
  tool: SidebarTool
  activeTool: SidebarTool | null
  icon: typeof IconHierarchy3
  onToggle: (tool: SidebarTool | null) => void
}): JSX.Element {
  const { t } = useI18n()
  const title = toolTitle(tool, t)
  return (
    <button
      type="button"
      data-sidebar-tool={tool}
      data-active={activeTool === tool ? 'true' : 'false'}
      title={title}
      aria-label={title}
      onClick={() => onToggle(activeTool === tool ? null : tool)}
    >
      <ToolIcon size={15} stroke={1.7} />
      <span>{title}</span>
    </button>
  )
}

function SidebarToolTree({
  items,
  depth,
  expandedItems,
  onToggle,
  onNavigate
}: {
  items: SidebarSourceItem[]
  depth: number
  expandedItems: Set<string>
  onToggle: (itemId: string) => void
  onNavigate: (item: SidebarSourceItem) => void
}): JSX.Element {
  const { t } = useI18n()
  return (
    <>
      {items.map((item) => {
        const hasChildren = item.children.length > 0
        const isExpanded = hasChildren && expandedItems.has(item.id)
        const ItemIcon = item.kind === 'function'
          ? IconFunction
          : item.kind === 'variable'
            ? IconVariable
            : item.kind === 'location'
              ? IconMapPin
              : IconTag
        return (
          <div key={item.id} role="treeitem" aria-expanded={hasChildren ? isExpanded : undefined}>
            <div className="workspaceSidebarToolRow" style={{ paddingLeft: `${6 + depth * 14}px` }}>
              {hasChildren ? (
                <button
                  className="workspaceSidebarToolDisclosure"
                  type="button"
                  aria-label={t(
                    isExpanded ? 'tool.collapse' : 'tool.expand',
                    { name: item.name }
                  )}
                  onClick={() => onToggle(item.id)}
                >
                  {isExpanded
                    ? <IconChevronDown size={13} stroke={1.8} />
                    : <IconChevronRight size={13} stroke={1.8} />}
                </button>
              ) : <span className="workspaceSidebarToolDisclosureSpacer" />}
              <button
                className="workspaceSidebarToolItem"
                data-kind={item.kind}
                type="button"
                title={item.detail || item.name}
                onClick={() => hasChildren && item.kind === 'label-group'
                  ? onToggle(item.id)
                  : onNavigate(item)}
              >
                {item.kind === 'heading' ? null : <ItemIcon size={13} stroke={1.8} />}
                <span>{item.name}</span>
                {item.detail ? (
                  <small>
                    {item.kind === 'label-group'
                      ? t('tool.locations', { count: item.detail })
                      : item.detail}
                  </small>
                ) : null}
              </button>
            </div>
            {isExpanded ? (
              <div role="group">
                <SidebarToolTree
                  items={item.children}
                  depth={depth + 1}
                  expandedItems={expandedItems}
                  onToggle={onToggle}
                  onNavigate={onNavigate}
                />
              </div>
            ) : null}
          </div>
        )
      })}
    </>
  )
}

function collectExpandableItemIds(items: SidebarSourceItem[]): string[] {
  return items.flatMap((item) => item.children.length > 0
    ? [item.id, ...collectExpandableItemIds(item.children)]
    : [])
}

function toggleSetItem(current: Set<string>, item: string): Set<string> {
  const next = new Set(current)
  if (next.has(item)) next.delete(item)
  else next.add(item)
  return next
}

function navigateToItem(tooling: WorkspaceSidebarTooling, item: SidebarSourceItem): void {
  const source = tooling.workspace.files[item.filePath]?.contents
  if (source === undefined) return
  tooling.onNavigate(item.filePath, {
    start: lspPositionToSourceOffset(source, item.range.start),
    end: lspPositionToSourceOffset(source, item.range.end)
  })
}

function toolTitle(
  tool: SidebarTool | 'labels',
  t: ReturnType<typeof useI18n>['t']
): string {
  if (tool === 'git') return 'Git'
  return t(
    tool === 'outline'
      ? 'tool.outline'
      : tool === 'labels'
        ? 'tool.labels'
        : tool === 'bibliography'
          ? 'tool.bibliography'
          : 'tool.nodes'
  )
}
