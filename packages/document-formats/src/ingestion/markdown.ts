const MAX_MARKDOWN_BYTES = 8 * 1024 * 1024

export function escapeMarkdownInline(value: string): string {
  let escaped = value.replaceAll('\\', '\\\\')
  for (const character of ['`', '*', '_', '[', ']', '<', '>', '|']) {
    escaped = escaped.replaceAll(character, `\\${character}`)
  }
  return escaped
}

export function normalizeInlineText(value: string): string {
  return value
    .replaceAll('\r\n', '\n')
    .replaceAll('\r', '\n')
    .split('\n')
    .map((line) => line.replaceAll('\t', ' ').trim().split(/\s+/u).filter(Boolean).join(' '))
    .filter(Boolean)
    .join(' ')
}

export function markdownInlineCode(value: string): string {
  let longestRun = 0
  let currentRun = 0
  for (const character of value) {
    if (character === '`') {
      currentRun += 1
      longestRun = Math.max(longestRun, currentRun)
    } else {
      currentRun = 0
    }
  }
  const fence = '`'.repeat(longestRun + 1)
  return longestRun === 0
    ? `${fence}${value}${fence}`
    : `${fence} ${value} ${fence}`
}

export interface MarkdownTableLinkCell {
  text: string
  href: string
}

export interface MarkdownTableInlineMarkdownCell {
  /** Markdown assembled by an ingestion parser from already escaped inline parts. */
  inlineMarkdown: string
}

export type MarkdownTableCell = string | MarkdownTableLinkCell |
  MarkdownTableInlineMarkdownCell

export function markdownTable(rows: readonly (readonly MarkdownTableCell[])[]): string {
  if (rows.length === 0) return ''
  const width = Math.max(...rows.map((row) => row.length))
  if (width === 0) return ''
  const normalized = rows.map((row) => Array.from({ length: width }, (_, index) =>
    escapeTableCell(row[index] ?? '')))
  const header = normalized[0]
  const body = normalized.slice(1)
  return [
    `| ${header.join(' | ')} |`,
    `| ${header.map(() => '---').join(' | ')} |`,
    ...body.map((row) => `| ${row.join(' | ')} |`)
  ].join('\n')
}

function escapeTableCell(value: MarkdownTableCell): string {
  if (typeof value === 'string') return escapeMarkdownInline(normalizeInlineText(value))
  if ('inlineMarkdown' in value) return normalizeInlineText(value.inlineMarkdown)
  return `[${escapeMarkdownInline(normalizeInlineText(value.text))}](${value.href})`
}

export function finalizeMarkdown(blocks: readonly string[]): string {
  const content = blocks.map((block) => block.trim()).filter(Boolean).join('\n\n')
  const markdown = content ? `${content}\n` : ''
  if (new TextEncoder().encode(markdown).byteLength > MAX_MARKDOWN_BYTES) {
    throw new Error('Converted Markdown exceeds the 8 MB output budget')
  }
  return markdown
}
