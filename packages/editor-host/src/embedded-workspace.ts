/** Only source and resource bytes. Paths are canonical, workspace-relative paths. */
export interface EmbeddedWorkspace {
  name: string
  mainFile: string | null
  activeFile?: string | null
  files: Record<string, string>
  resources?: Record<string, Uint8Array>
  folders?: string[]
}
