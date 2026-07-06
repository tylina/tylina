import type { CSSProperties, JSX } from 'react'

import type {
  WorkspaceSidebarModel,
  WorkspaceSidebarRecentEntry
} from './workspace-ui-model'

export function WorkspaceSidebar({
  model,
  onRequestOpenFile,
  onRequestOpenFolder,
  onCreateDraft,
  onOpenRecentEntry,
  onOpenSourceFile,
  onSwitchMainFile
}: {
  model: WorkspaceSidebarModel
  onRequestOpenFile: () => void
  onRequestOpenFolder: () => void
  onCreateDraft: () => void
  onOpenRecentEntry: (entry: WorkspaceSidebarRecentEntry) => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
}): JSX.Element {
  const activeWorkspaces = model.workspaces.filter((workspace) => workspace.isActive)

  return (
    <aside
      className="workspaceSidebar"
      data-testid="workspace-sidebar"
      data-collapsed={model.isCollapsed ? 'true' : 'false'}
      aria-label="Workspaces"
    >
      {model.isCollapsed ? null : (
        <div className="workspaceSidebarBody">
          <section className="workspaceSidebarRecent" aria-label="Recent workspaces">
            <div className="workspaceSidebarSectionHeader">
              <span>Workspaces</span>
              <span>Recent</span>
            </div>
            <div className="workspaceSidebarActions">
              <button
                className="workspaceActionButton"
                data-workspace-action="open-file"
                type="button"
                onClick={onRequestOpenFile}
              >
                Open File
              </button>
              <button
                className="workspaceActionButton"
                data-workspace-action="open-folder"
                type="button"
                onClick={onRequestOpenFolder}
              >
                Open Folder
              </button>
              <button
                className="workspaceActionButton"
                data-workspace-action="new-draft"
                type="button"
                onClick={onCreateDraft}
              >
                New Draft
              </button>
            </div>
            <div className="workspaceRecentList">
              {model.recentEntries.map((entry) => (
                <button
                  className="workspaceRecentButton"
                  data-recent-kind={entry.kind}
                  data-active={entry.isActive ? 'true' : 'false'}
                  key={entry.id}
                  type="button"
                  title={entry.mainFilePath}
                  onClick={() => onOpenRecentEntry(entry)}
                >
                  <span className="workspaceRecentTitle">{entry.title}</span>
                  <span className="workspaceRecentPath">{entry.pathSummary}</span>
                  {entry.contentSummary ? (
                    <span className="workspaceRecentSummary">{entry.contentSummary}</span>
                  ) : null}
                </button>
              ))}
            </div>
          </section>
          {activeWorkspaces.map((workspace) => (
            <section
              className="workspaceGroup"
              data-workspace-kind={workspace.kind}
              data-active={workspace.isActive ? 'true' : 'false'}
              data-unsaved={workspace.hasUnsavedChanges ? 'true' : 'false'}
              key={workspace.id}
            >
              <div className="workspaceGroupHeader">
                <span className="workspaceGroupTitle">
                  <span className="workspaceGroupLabel">{workspace.label}</span>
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
          ))}
        </div>
      )}
    </aside>
  )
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
