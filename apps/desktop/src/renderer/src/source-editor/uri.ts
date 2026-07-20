const UNTITLED_PREFIX = 'untitled:'

export function createSourceEditorFileUri(filePath: string): string {
  const normalizedPath = filePath.replace(/\\/g, '/')
  const encodedPath = encodeFilePathSegments(normalizedPath)

  if (normalizedPath.startsWith('//')) {
    return `file:${encodedPath}`
  }

  if (normalizedPath.startsWith('/')) {
    return `file://${encodedPath}`
  }

  return `file:///${encodedPath}`
}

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

function encodeFilePathSegments(path: string): string {
  const hasWindowsDrive = /^[A-Za-z]:($|\/)/u.test(path)
  return path
    .split('/')
    .map((segment, index) => hasWindowsDrive && index === 0
      ? segment
      : encodeURIComponent(segment))
    .join('/')
}
