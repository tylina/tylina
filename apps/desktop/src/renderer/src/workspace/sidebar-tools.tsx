import { useEffect, useState } from 'react'
import type { JSX } from 'react'
import {
  IconAt,
  IconBraces,
  IconListTree,
  IconMathSymbols,
  IconX
} from '@tabler/icons-react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument, SourceEditorSelection } from '../source-editor/model'
import { useI18n } from '../app/locale'
import {
  lspPositionToSourceOffset,
  normalizeDocumentOutline,
  normalizeWorkspaceLabels,
  type SidebarSourceItem
} from './sidebar-tools-model'

type SidebarTool = 'outline' | 'symbols' | 'labels'

export interface WorkspaceSidebarTooling {
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  onNavigate: (filePath: string, selection: SourceEditorSelection) => void
  onOpenSymbols: () => void
}

export function WorkspaceSidebarTools({ tooling }: {
  tooling: WorkspaceSidebarTooling
}): JSX.Element {
  const { t } = useI18n()
  const [activeTool, setActiveTool] = useState<SidebarTool | null>(null)
  const [items, setItems] = useState<SidebarSourceItem[]>([])
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!activeTool || activeTool === 'symbols' || !tooling.session) {
      setItems([])
      setStatus(activeTool === 'symbols' ? 'ready' : 'idle')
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
      : tooling.session.executeSyncedCommand({
          workspace: tooling.workspace,
          document: tooling.document,
          command: 'tinymist.getWorkspaceLabels',
          args: []
        }).then((result) => normalizeWorkspaceLabels(result, tooling.workspace))
    void request.then((nextItems) => {
      if (cancelled) return
      setItems(nextItems)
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
            {activeTool === 'symbols' ? (
              <div className="workspaceSidebarSymbolsCallout">
                <IconMathSymbols size={26} stroke={1.4} />
                <p>{t('tool.symbolDescription')}</p>
                <button type="button" onClick={tooling.onOpenSymbols}>{t('tool.openSymbols')}</button>
              </div>
            ) : null}
            {status === 'loading' ? <p className="workspaceSidebarToolState">{t('tool.loading')}</p> : null}
            {status === 'failed' ? <p className="workspaceSidebarToolState isError">{error}</p> : null}
            {status === 'ready' && activeTool !== 'symbols' && items.length === 0 ? (
              <p className="workspaceSidebarToolState">{t('tool.none', { name: toolTitle(activeTool, t) })}</p>
            ) : null}
            {activeTool !== 'symbols' ? (
              <div className="workspaceSidebarToolList">
                {items.map((item, index) => (
                  <button
                    type="button"
                    key={`${item.filePath}:${item.range.start.line}:${item.range.start.character}:${index}`}
                    style={{ paddingLeft: `${12 + item.depth * 14}px` }}
                    title={item.detail || item.name}
                    onClick={() => navigateToItem(tooling, item)}
                  >
                    {activeTool === 'labels'
                      ? <IconAt size={13} stroke={1.8} />
                      : <IconBraces size={13} stroke={1.8} />}
                    <span>{item.name}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
      <footer className="workspaceSidebarToolDock" data-active={activeTool ? 'true' : 'false'}>
        <ToolButton tool="outline" activeTool={activeTool} icon={IconListTree} onToggle={setActiveTool} />
        <ToolButton tool="symbols" activeTool={activeTool} icon={IconMathSymbols} onToggle={setActiveTool} />
        <ToolButton tool="labels" activeTool={activeTool} icon={IconAt} onToggle={setActiveTool} />
      </footer>
    </>
  )
}

function ToolButton({ tool, activeTool, icon: ToolIcon, onToggle }: {
  tool: SidebarTool
  activeTool: SidebarTool | null
  icon: typeof IconListTree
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
