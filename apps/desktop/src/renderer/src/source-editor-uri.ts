const UNTITLED_TRIPLE_SLASH_PREFIX = 'untitled:///'

export function createMonacoSourceEditorUriKey(uri: string): string {
  if (uri.startsWith(UNTITLED_TRIPLE_SLASH_PREFIX)) {
    return `untitled:/${uri.slice(UNTITLED_TRIPLE_SLASH_PREFIX.length)}`
  }

  return uri
}

export function isSameMonacoSourceEditorUri(leftUri: string, rightUri: string): boolean {
  return createMonacoSourceEditorUriKey(leftUri) === createMonacoSourceEditorUriKey(rightUri)
}
