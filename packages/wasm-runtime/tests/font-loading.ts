import { createBrowserCompiler } from '../src/index'
import type { WorkspaceState } from '@tylina/document-intelligence'

/** Independent real compilers on one origin, as used by preview and source tools. */
export async function compileSharedFont() {
  const clients = [createBrowserCompiler(), createBrowserCompiler()]
  const path = '/drafts/font-loading/main.typ'
  const workspace: WorkspaceState = {
    rootPath: '/drafts/font-loading', mainFilePath: path, rootAccess: 'memory',
    files: { [path]: { path, contents: '#set text(font: "IBM Plex Serif")\nShared font.' } },
    resources: {}, sourceRevision: 1, renderGeneration: 1
  }
  try {
    const pages = await Promise.all(clients.map((client) => client.compileToSvgPages({ workspace })))
    return pages.map((result) => result.length)
  } finally { clients.forEach((client) => client.dispose()) }
}
