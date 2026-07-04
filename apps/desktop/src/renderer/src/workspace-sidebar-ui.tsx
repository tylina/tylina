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
                {workspace.files.map((file) => (
                  <button
                    className="workspaceFileButton"
                    data-active={file.isActive ? 'true' : 'false'}
                    data-main={file.isMain ? 'true' : 'false'}
                    data-can-open-main={file.canOpenAsMain ? 'true' : 'false'}
                    key={file.path}
                    style={
                      {
                        '--workspace-file-indent': `${file.depth * 14}px`
                      } as CSSProperties
                    }
                    type="button"
                    title={file.relativePath}
                    onDoubleClick={() => {
                      if (file.canOpenAsMain) {
                        onSwitchMainFile(file.path)
                      }
                    }}
                  >
                    <span className="workspaceFileName">{file.name}</span>
                    {file.isMain ? <span className="workspaceFileMain">main</span> : null}
                  </button>
                ))}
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
