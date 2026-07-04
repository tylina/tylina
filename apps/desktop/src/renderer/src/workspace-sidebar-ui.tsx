import type { CSSProperties, JSX } from 'react'

import type { WorkspaceSidebarModel } from './workspace-ui-model'

export function WorkspaceSidebar({
  model,
  onToggleCollapsed,
  onSwitchMainFile
}: {
  model: WorkspaceSidebarModel
  onToggleCollapsed: () => void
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
              key={workspace.id}
            >
              <div className="workspaceGroupHeader">
                <span className="workspaceGroupLabel">{workspace.label}</span>
                <span className="workspaceGroupKind">{workspace.kind}</span>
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
