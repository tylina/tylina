const DOCUMENT_LITERAL_METACHARACTERS = new Set([
  '*',
  '_',
  '`',
  '<',
  '@',
  '=',
  '-',
  '+',
  '/',
  '$',
  '\\',
  '#',
  '[',
  ']'
])

const DOCUMENT_MARKER_INPUT_KINDS = {
  '=': 'heading',
  '-': 'list',
  '+': 'enum',
  '/': 'term'
} as const

export type DocumentMarkerInputKind =
  (typeof DOCUMENT_MARKER_INPUT_KINDS)[keyof typeof DOCUMENT_MARKER_INPUT_KINDS]

/**
 * Encodes platform text as literal Typst markup without inspecting source context.
 *
 * Explicit Document marker flows may later promote a tracked range through the provider,
 * but every synchronous canonical snapshot remains independently parseable.
 */
export function encodeDocumentLiteralInput(text: string): string {
  let source = ''
  for (const character of text) {
    if (DOCUMENT_LITERAL_METACHARACTERS.has(character)) {
      source += '\\'
    }
    source += character
  }
  return source
}

export function documentMarkerInputKind(
  text: string
): DocumentMarkerInputKind | null {
  return DOCUMENT_MARKER_INPUT_KINDS[
    text as keyof typeof DOCUMENT_MARKER_INPUT_KINDS
  ] ?? null
}
