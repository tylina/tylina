import { createEmbeddedEditor } from '../../../src/embedded-editor'
import type { EmbeddedWorkspace } from '@tylina/embed/types'
import '../../../src/web.css'

let editor: ReturnType<typeof createEmbeddedEditor> | undefined
let saved: EmbeddedWorkspace | undefined
let revision = 'draft-0'
const errors: string[] = []
let revisionCounter = 0
let rejectSaves = false
let agentOpens = 0
let holdSaves = false
let pendingSave = false
let saveAborted = false

export async function mount() {
  editor = createEmbeddedEditor({
    root: document.getElementById('root')!,
    toolbar: document.getElementById('web-toolbar')!,
    notice: document.getElementById('web-notice')!,
    keyboardTarget: window,
    carrier: {
      async onSave(workspace, { signal, revision: expected }) {
        signal.throwIfAborted()
        if (holdSaves) {
          pendingSave = true
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              saveAborted = true
              pendingSave = false
              reject(signal.reason)
            }, { once: true })
          })
        }
        if (rejectSaves || expected !== revision) throw new Error('Host storage revision conflict')
        saved = workspace
        revision = `draft-${++revisionCounter}`
        return { revision }
      },
      onOpenAgent() { agentOpens++ },
      onError(error) { errors.push(error.message) }
    }
  })
  await editor.initialize({
    runtime: 'wasm', locale: 'en', theme: 'light', agent: 'host',
    workspaceRevision: revision, workspace: { name: 'Synthetic direct editor',
      mainFile: 'main.typ', files: { 'main.typ': 'Direct document.' } }
  })
}
export const source = () => editor!.snapshot().files['main.typ']
export const savedSource = () => saved?.files['main.typ']
export const split = () => editor!.setMode('split')
export const save = () => editor!.flush()
export const setRejectSaves = (reject: boolean) => { rejectSaves = reject }
export const dispose = () => editor!.dispose()
export const getErrors = () => errors
export const getAgentOpens = () => agentOpens

export const setHoldSaves = () => { holdSaves = true }
export const saveState = () => ({ pendingSave, saveAborted })
