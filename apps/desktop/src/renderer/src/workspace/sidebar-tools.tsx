import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import {
  IconBraces,
  IconChevronDown,
  IconChevronRight,
  IconFunction,
  IconHierarchy3,
  IconMapPin,
  IconTag,
  IconTags,
  IconVariable,
  IconX
} from '@tabler/icons-react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument, SourceEditorSelection } from '../source-editor/model'
import { useI18n } from '../app/locale'
import {
  lspPositionToSourceOffset,
  groupSidebarLabels,
  mergeSidebarSourceItems,
  normalizeDocumentLabels,
  normalizeDocumentOutline,
  normalizeDocumentSymbols,
  normalizeWorkspaceSymbols,
  normalizeWorkspaceLabelLocations,
  type SidebarSourceItem
} from './sidebar-tools-model'

type SidebarTool = 'outline' | 'symbols' | 'labels'

export interface WorkspaceSidebarTooling {
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  onNavigate: (filePath: string, selection: SourceEditorSelection) => void
}

export function WorkspaceSidebarTools({ tooling }: {
  tooling: WorkspaceSidebarTooling
}): JSX.Element {
  const { t } = useI18n()
  const [activeTool, setActiveTool] = useState<SidebarTool | null>(null)
  const [items, setItems] = useState<SidebarSourceItem[]>([])
  const [expandedItems, setExpandedItems] = useState<Set<string>>(new Set())
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!activeTool || !tooling.session) {
      setItems([])
      setStatus('idle')
      return
    }
    let cancelled = false
    setStatus('loading')
    setError('')
    const request = activeTool === 'outline'
      ? tooling.session.requestSyncedDocumentSymbols({
          workspace: tooling.workspace,
          document: tooling.document
        }).then((result) => normalizeDocumentOutline(result, tooling.document.filePath))
      : activeTool === 'symbols'
        ? Promise.all([
          tooling.session.requestSyncedDocumentSymbols({
            workspace: tooling.workspace,
            document: tooling.document
          }),
          tooling.session.requestSyncedWorkspaceSymbols({
            workspace: tooling.workspace,
            document: tooling.document
          })
        ]).then(([documentResult, workspaceResult]) => mergeSidebarSourceItems(
          normalizeDocumentSymbols(documentResult, tooling.document.filePath),
          normalizeWorkspaceSymbols(workspaceResult, tooling.workspace)
        ))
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
        activeTool === 'outline'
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
    activeTool,
    tooling.session,
    tooling.workspace.rootPath,
    tooling.workspace.sourceRevision,
    tooling.document.uri
  ])

  return (
    <>
      {activeTool ? (
        <section className="workspaceSidebarToolPanel" aria-label={toolTitle(activeTool, t)}>
          <header>
            <span>{toolTitle(activeTool, t)}</span>
            <button type="button" aria-label={`${t('common.close')} ${toolTitle(activeTool, t)}`} onClick={() => setActiveTool(null)}>
              <IconX size={14} stroke={1.9} />
            </button>
          </header>
          <div className="workspaceSidebarToolContent">
            {status === 'loading' ? <p className="workspaceSidebarToolState">{t('tool.loading')}</p> : null}
            {status === 'failed' ? <p className="workspaceSidebarToolState isError">{error}</p> : null}
            {status === 'ready' && items.length === 0 ? (
              <p className="workspaceSidebarToolState">{t('tool.none', { name: toolTitle(activeTool, t) })}</p>
            ) : null}
            <div className="workspaceSidebarToolList" role="tree">
              <SidebarToolTree
                items={items}
                depth={0}
                expandedItems={expandedItems}
                onToggle={(itemId) => setExpandedItems((current) => toggleSetItem(current, itemId))}
                onNavigate={(item) => navigateToItem(tooling, item)}
              />
            </div>
          </div>
        </section>
      ) : null}
      <footer className="workspaceSidebarToolDock">
        <ToolButton tool="outline" activeTool={activeTool} icon={IconHierarchy3} onToggle={setActiveTool} />
        <ToolButton tool="symbols" activeTool={activeTool} icon={IconBraces} onToggle={setActiveTool} />
        <ToolButton tool="labels" activeTool={activeTool} icon={IconTags} onToggle={setActiveTool} />
      </footer>
    </>
  )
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
  tool: SidebarTool,
  t: ReturnType<typeof useI18n>['t']
): string {
  return t(tool === 'outline' ? 'tool.outline' : tool === 'symbols' ? 'tool.symbols' : 'tool.labels')
}
