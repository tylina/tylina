import type { TinymistClient } from '@tylina/document-intelligence/protocol'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import { encodeBase64, type ImportedFile } from './workspace/bytes'

/** Exercise the real font parser without modifying or compiling the user's document. */
export async function validateFontFiles(compiler: TinymistClient, files: ImportedFile[]): Promise<void> {
  const rootPath = '/font-validation'
  const mainFilePath = `${rootPath}/main.typ`
  const resources = Object.fromEntries(files.map((file) => {
    if (!['.otf', '.ttf', '.ttc'].some((extension) => file.path.toLowerCase().endsWith(extension))) {
      throw new Error(`Unsupported font file: ${file.path}`)
    }
    const path = createWorkspacePathChild({ rootPath, relativePath: file.path })
    return [path, { path, kind: 'font' as const, contentsBase64: encodeBase64(file.bytes) }]
  }))
  await compiler.validateWorkspace({ workspace: { rootPath, mainFilePath, rootAccess: 'memory',
    sourceRevision: 1, renderGeneration: 1, resources,
    files: { [mainFilePath]: { path: mainFilePath, contents: '' } }
  } })
}
