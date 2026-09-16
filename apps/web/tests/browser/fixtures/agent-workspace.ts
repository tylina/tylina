import { createBrowserHost } from '../../../../../packages/browser-host/src'
import { openWorkspaceDatabase } from '../../../../../packages/browser-host/src/workspace/database'
import { mountEditorWindow } from '@tylina/editor'
import { mountToolbar } from '../../../src/toolbar'
import '../../../src/web.css'

let browser: Awaited<ReturnType<typeof createBrowserHost>>
let release: (() => void) | undefined
let held = false
let outcome: Promise<{ ok: boolean; error?: string }> | null = null
let hold = false
export const errors: string[] = []
export async function mount() {
  document.body.innerHTML = '<header id="web-toolbar"></header><div id="root"></div>'
  const database = await openWorkspaceDatabase()
  const transaction = database.transaction
  database.transaction = async (update) => {
    if (hold) { hold = false; await new Promise<void>((resolve) => { release = resolve; held = true }) }
    return transaction(update)
  }
  browser = await createBrowserHost({ database, onError: (error) => errors.push(error.message) })
  mountToolbar(document.getElementById('web-toolbar')!, browser, (error) => errors.push(String(error)))
  mountEditorWindow(document.getElementById('root')!, browser.host)
}
export const snapshot = () => browser.lifecycle.snapshot()
export const agent = () => browser.agent.api
const workspace = () => browser.agentWorkspace(browser.lifecycle.identity()!.rootPath)
export async function read(file = 'main.typ') { const value = await (await workspace()).read(file); return { text: value.text, version: value.version, bytes: [...value.bytes] } }
export async function write(contents: string, version: string | null, file = 'main.typ') {
  return (await workspace()).writeText(file, contents, version, new AbortController().signal)
}
export async function apply(changes: { file: string; expectedVersion: string | null; bytes: number[] | null }[]) {
  return (await workspace()).apply(changes.map((change) => ({ ...change, bytes: change.bytes && new Uint8Array(change.bytes) })), new AbortController().signal)
}
export function beginHeldWrite(contents: string, version: string) {
  hold = true
  outcome = write(contents, version).then(() => ({ ok: true }), (error: Error) => ({ ok: false, error: error.message }))
}
export function isHeld() { return held }
export async function finishHeldWrite() { held = false; release?.(); return outcome }
