import type { CSSProperties, JSX } from 'react'

import type { WorkspaceSidebarModel } from './workspace-ui-model'

export function WorkspaceSidebar({
  model,
  onToggleCollapsed,
  onOpenSourceFile,
  onSwitchMainFile
}: {
  model: WorkspaceSidebarModel
  onToggleCollapsed: () => void
  onOpenSourceFile: (filePath: string) => void
  onSwitchMainFile: (filePath: string) => void
}): JSX.Element {
  return (
    <aside
      className="workspaceSidebar"
      data-testid="workspace-sidebar"
      data-collapsed={model.isCollapsed ? 'true' : 'false'}
      aria-label="Workspaces"
    >
      <button
        className="workspaceSidebarToggle"
        type="button"
        aria-label={model.isCollapsed ? 'Expand workspaces' : 'Collapse workspaces'}
        onClick={onToggleCollapsed}
      >
        <span
          className="workspaceSidebarToggleIcon"
          data-direction={model.isCollapsed ? 'right' : 'left'}
          aria-hidden="true"
        />
      </button>
      {model.isCollapsed ? null : (
        <div className="workspaceSidebarBody">
          {model.workspaces.map((workspace) => (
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
