interface ReadToolResult {
  structuredContent?: {
    lines?: Array<{ number?: unknown; text?: unknown }>
  }
}

/** Reconstruct the logical text shown to an Agent; line terminators are presentation details. */
export function readToolText(result: ReadToolResult): string {
  const lines = result.structuredContent?.lines
  if (!Array.isArray(lines)) throw new Error('Expected a text read result')
  return lines.map((line, index) => {
    if (line.number !== index + 1 || typeof line.text !== 'string') {
      throw new Error('Invalid text read result')
    }
    return line.text
  }).join('\n')
}
