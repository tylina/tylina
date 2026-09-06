import { createTylinaEditor, type EmbeddedWorkspace, type TylinaEditor } from '../../../../../packages/embed/src/index'

const editors: TylinaEditor[] = []
export const saves: EmbeddedWorkspace[][] = [[], []]
export const changes = [0, 0]
export const errors: string[] = []
let failSave = false
export function rejectSaves(value: boolean) { failSave = value }

export async function mountEditors() {
  for (const [index, id] of ['first', 'second'].entries()) {
    editors.push(await createTylinaEditor(document.getElementById(id)!, {
      editorUrl: new URL('/embed.html', location.href), locale: 'en', theme: index === 0 ? 'light' : 'dark',
      tools: index === 0,
      workspace: { name: `Notebook ${index + 1}`, mainFile: '中文 #? %25.typ',
        files: { '中文 #? %25.typ': index === 0 ? 'First workspace.' : 'Second workspace.' },
        resources: { 'data/ascii.txt': new TextEncoder().encode('Binary identity.') } },
      async onSave(workspace) { if (failSave) throw new Error('Host storage is unavailable'); saves[index].push(workspace) },
      onChange: () => { changes[index]++ },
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
