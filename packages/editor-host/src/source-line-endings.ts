/** A canonical editable file uses one line ending, chosen explicitly before model admission. */
export function detectSourceLineEnding(text: string): '\n' | '\r\n' {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

export function normalizeSourceLineEndings(text: string, lineEnding: string): string {
  return text.replace(/\r\n|\r|\n/g, lineEnding === '\r\n' ? '\r\n' : '\n')
}

export function normalizeSourceFileLineEndings(text: string): string {
  return normalizeSourceLineEndings(text, detectSourceLineEnding(text))
}
