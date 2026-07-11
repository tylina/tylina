export const EDITOR_COMMAND_CHANNELS = {
  undo: 'tylina:editor-command:undo',
  redo: 'tylina:editor-command:redo'
} as const

export interface EditorCommandsApi {
  onUndo(handler: () => void): () => void
  onRedo(handler: () => void): () => void
}
