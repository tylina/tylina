const UNTITLED_PREFIX = 'untitled:'

export function createMonacoSourceEditorUriKey(uri: string): string {
  if (uri.startsWith(UNTITLED_PREFIX)) {
    const path = uri.slice(UNTITLED_PREFIX.length).replace(/^\/+/, '')
    return `${UNTITLED_PREFIX}/${path}`
  }

  return uri
}

export function isSameMonacoSourceEditorUri(leftUri: string, rightUri: string): boolean {
  return createMonacoSourceEditorUriKey(leftUri) === createMonacoSourceEditorUriKey(rightUri)
}
