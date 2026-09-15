import { createTylinaEditor, type EmbeddedWorkspace, type TylinaEditor } from '../../../../../packages/embed/src/index'

const editors: TylinaEditor[] = []
export const saves: EmbeddedWorkspace[][] = [[], []]
export const changes = [0, 0]
export const selections: Array<Array<Pick<EmbeddedWorkspace, 'mainFile' | 'activeFile'>>> = [[], []]
export const errors: string[] = []
export let agentOpens = 0
let failAgentOpen = false
export function rejectAgentOpen(value: boolean) { failAgentOpen = value }
let failSave = false
const revisions = ['opened-0', 'opened-1']
let versioned = false
export function rejectSaves(value: boolean) { failSave = value }

export async function mountEditors(useVersions = false, hostAgent = false) {
  versioned = useVersions
  for (const [index, id] of ['first', 'second'].entries()) {
    editors.push(await createTylinaEditor(document.getElementById(id)!, {
      editorUrl: new URL('/embed.html', location.href), locale: 'en', theme: index === 0 ? 'light' : 'dark',
      tools: index === 0,
      onOpenAgent: hostAgent && index === 0 ? async () => {
        if (failAgentOpen) throw new Error('The host conversation is unavailable')
        agentOpens++
      } : undefined,
      workspaceRevision: versioned ? revisions[index] : undefined,
      workspace: { name: `Notebook ${index + 1}`, mainFile: '中文 #? %25.typ',
        files: { '中文 #? %25.typ': index === 0 ? 'First workspace.' : 'Second workspace.' },
        resources: { 'data/ascii.txt': new TextEncoder().encode('Binary identity.') } },
      async onSave(workspace, { revision }) {
        if (failSave) throw new Error('Host storage is unavailable')
        if (versioned && revision !== revisions[index]) throw new Error('Host storage revision conflict')
        saves[index].push(workspace)
        if (versioned) { revisions[index] = crypto.randomUUID(); return { revision: revisions[index] } }
      },
      onChange: (selection) => {
        changes[index]++
        if (selection) selections[index].push(selection)
      },
      onError: (error) => errors.push(error.message)
    }))
  }
}
export async function main(index: number) {
  const workspace = await editors[index].getWorkspace()
  return workspace.files[workspace.mainFile!]
}
export async function bytes(index: number) {
  return [...(await editors[index].getWorkspace()).resources!['data/ascii.txt']]
}
export async function save(index: number) { return editors[index].save() }
export async function split(index: number) { await editors[index].setMode('split') }
export async function replace(index: number) {
  await editors[index].loadWorkspace({ name: 'Another workspace', mainFile: 'next.typ', files: { 'next.typ': 'Next workspace.' } })
}
export function dispose(index: number) { editors[index].dispose() }
export const listTools = (index: number) => editors[index].listTools()
export const callTool = (index: number, name: string, input: unknown) => editors[index].callTool(name, input)
export const snapshot = (index: number) => editors[index].getWorkspace()
export async function refresh(index: number, workspace: EmbeddedWorkspace) {
  const expectedRevision = revisions[index]
  revisions[index] = crypto.randomUUID()
  await editors[index].refreshWorkspace(workspace, { expectedRevision, revision: revisions[index] })
}
export function latestSelection(index: number) { return selections[index].at(-1) }
