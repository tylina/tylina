import { useState } from 'react'
import type { CSSProperties, JSX } from 'react'
import {
  IconChevronLeft,
  IconFileText,
  IconFolder,
  IconHierarchy,
  IconHistory,
  IconListTree,
  IconPlus,
  IconSearch,
  IconX
} from '@tabler/icons-react'

import type {
  WorkspaceSidebarModel,
  WorkspaceSidebarRecentEntry
} from './workspace-ui-model'

type WorkspaceSidebarView = 'workspaces' | 'files' | 'outline'

export function WorkspaceSidebar({
  model,
  onRequestOpenFile,
  onRequestOpenFolder,
  onCreateDraft,
  onOpenRecentEntry,
  onDeleteRecentEntry,
  onOpenSourceFile,
  onSwitchMainFile
}: {
  model: WorkspaceSidebarModel
  onRequestOpenFile: () => void
  onRequestOpenFolder: () => void
  onCreateDraft: () => void
  onOpenRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onDeleteRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
}): JSX.Element {
  const activeWorkspaces = model.workspaces.filter((workspace) => workspace.isActive)
  const [workspaceSidebarView, setWorkspaceSidebarView] =
    useState<WorkspaceSidebarView>('workspaces')
  const [isWorkspaceSidebarChromeRevealed, setIsWorkspaceSidebarChromeRevealed] =
    useState(false)

  return (
    <aside
      className="workspaceSidebar"
      data-testid="workspace-sidebar"
      data-collapsed={model.isCollapsed ? 'true' : 'false'}
      data-chrome-revealed={isWorkspaceSidebarChromeRevealed ? 'true' : 'false'}
      aria-label="Workspaces"
      onPointerMove={(event) => {
        setIsWorkspaceSidebarChromeRevealed(
          isPointerNearWorkspaceSidebarChrome(event.currentTarget, event.clientX, event.clientY)
        )
      }}
      onPointerLeave={() => setIsWorkspaceSidebarChromeRevealed(false)}
    >
      {model.isCollapsed ? null : (
        <div className="workspaceSidebarBody">
          <div className="workspaceSidebarHeader">
            {workspaceSidebarView === 'workspaces' ? (
              <span
                className="workspaceSidebarChromeIcon"
                data-sidebar-icon="recent"
                aria-hidden="true"
              >
                <IconHistory size={16} stroke={1.8} />
              </span>
            ) : (
              <button
                className="workspaceSidebarBackButton workspaceSidebarChromeIcon"
                data-sidebar-icon="back"
                type="button"
                aria-label="Back to Workspaces"
                onClick={() => setWorkspaceSidebarView('workspaces')}
              >
                <IconChevronLeft size={17} stroke={1.9} />
              </button>
            )}
            <span className="workspaceSidebarTitle">
              {createWorkspaceSidebarTitle(workspaceSidebarView)}
            </span>
            <span
              className="workspaceSidebarChromeIcon"
              data-sidebar-icon="search"
              aria-hidden="true"
            >
              <IconSearch size={16} stroke={1.8} />
            </span>
          </div>
          {workspaceSidebarView === 'workspaces' ? (
            <section className="workspaceSidebarRecent" aria-label="Recent workspaces">
              <div className="workspaceRecentList">
                {model.recentEntries.map((entry) => (
                  <div
                    className="workspaceRecentItem"
                    key={entry.id}
                    data-active={entry.isActive ? 'true' : 'false'}
                  >
                    <button
                      className="workspaceRecentButton"
                      data-recent-kind={entry.kind}
                      data-active={entry.isActive ? 'true' : 'false'}
                      type="button"
                      title={entry.mainFilePath}
                      onClick={() => {
                        onOpenRecentEntry(entry)
                        setWorkspaceSidebarView(
                          entry.kind === 'workspace' ? 'files' : 'workspaces'
                        )
                      }}
                    >
                      <span className="workspaceRecentText">
                        <span className="workspaceRecentHeading">
                          <span className="workspaceRecentTitle">{entry.title}</span>
                          <span className="workspaceRecentKind">
                            {createRecentKindLabel(entry.kind)}
                          </span>
                        </span>
                        <span className="workspaceRecentPath">{entry.pathSummary}</span>
                        {entry.contentSummary ? (
                          <span className="workspaceRecentSummary">{entry.contentSummary}</span>
                        ) : null}
                      </span>
                    </button>
                    <button
                      className="workspaceRecentDeleteButton"
                      data-workspace-action="delete-recent"
                      type="button"
                      title={`Remove ${entry.title}`}
                      aria-label={`Remove ${entry.title}`}
                      onClick={() => onDeleteRecentEntry(entry)}
                    >
                      <IconX size={14} stroke={2} aria-hidden="true" />
                    </button>
                  </div>
                ))}
                <button
                  className="workspaceRecentButton workspaceRecentCreateButton"
                  data-workspace-action="new-draft-row"
                  type="button"
                  title="New untitled document"
                  onClick={onCreateDraft}
                >
                  <span className="workspaceRecentText">
                    <span className="workspaceRecentHeading">
                      <span className="workspaceRecentTitle">New Untitled</span>
                      <span className="workspaceRecentKind">Draft</span>
                    </span>
                    <span className="workspaceRecentPath">Create a local draft</span>
                  </span>
                </button>
              </div>
            </section>
          ) : workspaceSidebarView === 'files' ? (
            activeWorkspaces.map((workspace) => (
              <section
                className="workspaceGroup"
                data-workspace-kind={workspace.kind}
                data-active={workspace.isActive ? 'true' : 'false'}
                data-unsaved={workspace.hasUnsavedChanges ? 'true' : 'false'}
                key={workspace.id}
              >
                <div className="workspaceCurrentHeader workspaceGroupHeader">
                  <span className="workspaceGroupTitle">
                    <span className="workspaceCurrentTitle">{workspace.label}</span>
                    {workspace.hasUnsavedChanges ? (
                      <span className="workspaceUnsavedDot" aria-label="Unsaved changes" />
                    ) : null}
                  </span>
                  <span className="workspaceGroupKind">{workspace.kind}</span>
                </div>
                <div
                  className="workspaceGroupMeta"
                  aria-label={createWorkspaceGroupMetaLabel({
                    sourceFileCount: workspace.sourceFileCount,
                    resourceCount: workspace.resourceCount
                  })}
                >
                  <span>{workspace.sourceFileCount} typ</span>
                  <span className="workspaceGroupMetaDivider" aria-hidden="true">
                    /
                  </span>
                  <span>
                    {workspace.resourceCount} resource{workspace.resourceCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div className="workspaceFileTree">
                  {workspace.treeItems.map((item) =>
                    item.kind === 'folder' ? (
                      <div
                        className="workspaceFolderItem"
                        data-expanded={item.isExpanded ? 'true' : 'false'}
                        key={item.path}
                        style={
                          {
                            '--workspace-file-indent': `${item.depth * 14}px`
                          } as CSSProperties
                        }
                        title={item.relativePath}
                      >
                        <span className="workspaceFolderChevron" aria-hidden="true" />
                        <span className="workspaceFileName">{item.name}</span>
                      </div>
                    ) : (
                      <button
                        className="workspaceFileButton"
                        data-active={item.isActive ? 'true' : 'false'}
                        data-main={item.isMain ? 'true' : 'false'}
                        data-can-open-main={item.canOpenAsMain ? 'true' : 'false'}
                        key={item.path}
                        style={
                          {
                            '--workspace-file-indent': `${item.depth * 14}px`
                          } as CSSProperties
                        }
                        type="button"
                        title={item.relativePath}
                        onClick={() => {
                          if (item.canOpenAsMain) {
                            onOpenSourceFile(item.path)
                          }
                        }}
                        onDoubleClick={() => {
                          if (item.canOpenAsMain) {
                            onSwitchMainFile(item.path)
                          }
                        }}
                      >
                        <span className="workspaceFileName">{item.name}</span>
                        {item.isMain ? <span className="workspaceFileMain">main</span> : null}
                      </button>
                    )
                  )}
                </div>
                {workspace.resources.length > 0 ? (
                  <div className="workspaceResourceTree" aria-label={`${workspace.label} resources`}>
                    <div className="workspaceSubsectionLabel">Resources</div>
                    {workspace.resources.map((resource) => (
                      <div
                        className="workspaceResourceItem"
                        key={resource.path}
                        title={resource.relativePath}
                      >
                        <span>{resource.name}</span>
                        <span>{resource.kind}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ))
          ) : (
            <section className="workspaceSidebarOutline" aria-label="Document outline">
              <div className="workspaceOutlineEmpty">
                Tinymist documentSymbol outline will appear here.
              </div>
            </section>
          )}
          <div className="workspaceSidebarFooter">
            <button
              className="workspaceSidebarFooterButton workspaceActionButton"
              data-workspace-action="new-draft"
              type="button"
              title="New draft"
              aria-label="New draft"
              onClick={onCreateDraft}
            >
              <IconPlus className="workspaceActionIcon" size={17} stroke={1.9} aria-hidden="true" />
            </button>
            <span className="workspaceSidebarFooterLabel">Documents</span>
            <div className="workspaceSidebarActions" aria-label="Workspace actions">
              <button
                className="workspaceSidebarFooterButton workspaceActionButton"
                data-sidebar-view="files"
                data-active={workspaceSidebarView === 'files' ? 'true' : 'false'}
                type="button"
                title="Files"
                aria-label="Files"
                onClick={() => setWorkspaceSidebarView('files')}
              >
                <IconListTree
                  className="workspaceActionIcon"
                  size={17}
                  stroke={1.8}
                  aria-hidden="true"
                />
              </button>
              <button
                className="workspaceSidebarFooterButton workspaceActionButton"
                data-sidebar-view="outline"
                data-active={workspaceSidebarView === 'outline' ? 'true' : 'false'}
                type="button"
                title="Outline"
                aria-label="Outline"
                onClick={() => setWorkspaceSidebarView('outline')}
              >
                <IconHierarchy
                  className="workspaceActionIcon"
                  size={17}
                  stroke={1.8}
                  aria-hidden="true"
                />
              </button>
              <button
                className="workspaceSidebarFooterButton workspaceActionButton"
                data-workspace-action="open-file"
                type="button"
                title="Open Typst file"
                aria-label="Open Typst file"
                onClick={onRequestOpenFile}
              >
                <IconFileText
                  className="workspaceActionIcon"
                  size={17}
                  stroke={1.8}
                  aria-hidden="true"
                />
              </button>
              <button
                className="workspaceSidebarFooterButton workspaceActionButton"
                data-workspace-action="open-folder"
                type="button"
                title="Open folder"
                aria-label="Open folder"
                onClick={onRequestOpenFolder}
              >
                <IconFolder
                  className="workspaceActionIcon"
                  size={17}
                  stroke={1.8}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  )
}

function isPointerNearWorkspaceSidebarChrome(
  element: HTMLElement,
  clientX: number,
  clientY: number
): boolean {
  const rect = element.getBoundingClientRect()
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return false
  }

  return clientY - rect.top <= 84 || rect.bottom - clientY <= 84
}

function createWorkspaceSidebarTitle(view: WorkspaceSidebarView): string {
  if (view === 'files') {
    return 'Files'
  }

  if (view === 'outline') {
    return 'Outline'
  }

  return 'Workspaces'
}

function createWorkspaceGroupMetaLabel({
  sourceFileCount,
  resourceCount
}: {
  sourceFileCount: number
  resourceCount: number
}): string {
  return `${sourceFileCount} ${sourceFileCount === 1 ? 'Typst file' : 'Typst files'}, ${resourceCount} ${
    resourceCount === 1 ? 'workspace resource' : 'workspace resources'
  }`
}

function createRecentKindLabel(kind: WorkspaceSidebarRecentEntry['kind']): string {
  if (kind === 'workspace') {
    return 'Folder'
  }

  if (kind === 'file') {
    return 'File'
  }

  return 'Draft'
}
