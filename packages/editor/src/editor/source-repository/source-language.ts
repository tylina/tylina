const SOURCE_LANGUAGE_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.c': 'cpp',
  '.cc': 'cpp',
  '.cpp': 'cpp',
  '.cs': 'csharp',
  '.css': 'css',
  '.cts': 'typescript',
  '.go': 'go',
  '.h': 'cpp',
  '.hpp': 'cpp',
  '.htm': 'html',
  '.html': 'html',
  '.ini': 'ini',
  '.java': 'java',
  '.js': 'javascript',
  '.json': 'json',
  '.jsonc': 'json',
  '.jsx': 'javascript',
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.mjs': 'javascript',
  '.mts': 'typescript',
  '.py': 'python',
  '.rs': 'rust',
  '.sh': 'shell',
  '.svg': 'xml',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.xml': 'xml',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.zsh': 'shell'
}

export function createWorkspaceSourceLanguageId(
  filePath: string,
  typstLanguageId = 'typst'
): string {
  const normalizedPath = filePath.toLowerCase()
  if (normalizedPath.endsWith('.typ')) return typstLanguageId
  if (normalizedPath.endsWith('/dockerfile')) return 'dockerfile'

  const extensionOffset = normalizedPath.lastIndexOf('.')
  const extension = extensionOffset >= 0 ? normalizedPath.slice(extensionOffset) : ''
  return SOURCE_LANGUAGE_BY_EXTENSION[extension] ?? 'plaintext'
}
