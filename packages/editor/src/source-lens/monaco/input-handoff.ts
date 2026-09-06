import type * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'
import type { SourceLensHandoffInput } from '../input-handoff'

/** Use the mounted surface's existing native keybindings and local model history. */
export function acceptSourceHandoffInput(
  editor: monaco.editor.IStandaloneCodeEditor,
  input: SourceLensHandoffInput
): void {
  if (input.kind === 'text') {
    editor.trigger('document-input-handoff', 'type', { text: input.text })
    return
  }
  const target = editor.getDomNode()?.ownerDocument.activeElement
  if (target && editor.getDomNode()?.contains(target)) {
    target.dispatchEvent(new KeyboardEvent('keydown', {
      ...input.event, bubbles: true, cancelable: true
    }))
  }
}
