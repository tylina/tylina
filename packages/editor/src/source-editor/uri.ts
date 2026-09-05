import { URI } from 'vscode-uri'

import { createWorkspaceFileUri } from '@tylina/editor-host/workspace-path'

const UNTITLED_SCHEME = 'untitled'

export function createSourceEditorFileUri(filePath: string): string {
  return createWorkspaceFileUri(filePath)
}

export function createSourceEditorUntitledUri(path: string): string {
  const resource = URI.from({
    scheme: UNTITLED_SCHEME,
    path: path.startsWith('/') ? path : `/${path}`
  }).toString()
  return `${UNTITLED_SCHEME}://${resource.slice(`${UNTITLED_SCHEME}:`.length)}`
}

export function createMonacoSourceEditorUriKey(uri: string): string {
  const parsed = URI.parse(uri)
  const resource = parsed.scheme === parsed.scheme.toLowerCase()
    ? parsed
    : parsed.with({ scheme: parsed.scheme.toLowerCase() })
  if (resource.scheme === UNTITLED_SCHEME && !resource.path.startsWith('/')) {
    return resource.with({ path: `/${resource.path}` }).toString()
  }

  return resource.toString()
}

export function isSameMonacoSourceEditorUri(leftUri: string, rightUri: string): boolean {
  return createMonacoSourceEditorUriKey(leftUri) === createMonacoSourceEditorUriKey(rightUri)
}
