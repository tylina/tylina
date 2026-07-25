const DEFAULT_MAX_LINES = 120
const DEFAULT_MAX_CHARACTERS = 12_000

export function formatElectronFailureOutput(
  output,
  {
    maxLines = DEFAULT_MAX_LINES,
    maxCharacters = DEFAULT_MAX_CHARACTERS
  } = {}
) {
  const normalized = String(output ?? '').trim()
  if (!normalized) return '(no Electron output)'

  const lines = normalized.split(/\r?\n/u)
  let tail = lines.slice(-maxLines).join('\n')
  let truncated = lines.length > maxLines

  if (tail.length > maxCharacters) {
    tail = tail.slice(-maxCharacters)
    truncated = true
  }

  return truncated
    ? `[earlier Electron output omitted; showing the final ${tail.length} characters]\n${tail}`
    : tail
}
