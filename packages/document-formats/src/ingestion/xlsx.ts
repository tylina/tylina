import { OfficeArchive } from './archive'
import {
  attribute,
  childrenNamed,
  descendantsNamed,
  firstChildNamed,
  readRelationships,
  readXml,
  relationshipKind,
  safeOfficeLinkTarget,
  type XmlElement
} from './xml'
import {
  escapeMarkdownInline,
  finalizeMarkdown,
  markdownInlineCode,
  markdownTable,
  normalizeInlineText,
  type MarkdownTableCell
} from './markdown'
import type { SourceIngestionWarning } from './index'

const WORKBOOK_PART = 'xl/workbook.xml'
const MAX_TABLE_COLUMNS = 256
const MAX_TABLE_ROWS = 10_000

export interface XlsxIngestion {
  markdown: string
  warnings: SourceIngestionWarning[]
  sheetCount: number
}

export function ingestXlsx(archive: OfficeArchive): XlsxIngestion {
  const workbook = readXml(archive, WORKBOOK_PART)
  const relationships = readRelationships(archive, WORKBOOK_PART)
  const sharedStringsRelationship = [...relationships.values()].find((relationship) =>
    relationshipKind(relationship.type) === 'sharedStrings')
  const sharedStrings = sharedStringsRelationship && archive.has(sharedStringsRelationship.target)
    ? readSharedStrings(archive, sharedStringsRelationship.target)
    : []
  const sheets = descendantsNamed(workbook, 'sheet')
  if (sheets.length === 0) throw new Error('The XLSX workbook has no worksheets')

  const blocks: string[] = []
  const warnings: SourceIngestionWarning[] = []
  sheets.forEach((sheet, sheetIndex) => {
    const name = normalizeInlineText(attribute(sheet, 'name') ?? `Sheet ${sheetIndex + 1}`)
    const id = attribute(sheet, 'id')
    const relationship = id ? relationships.get(id) : null
    if (!relationship || relationshipKind(relationship.type) !== 'worksheet') {
      warnings.push({
        code: 'xlsx-sheet-omitted',
        message: `Worksheet ${name} has no readable package relationship.`,
        label: name
      })
      return
    }
    const converted = worksheetMarkdown(archive, relationship.target, sharedStrings)
    blocks.push(`## ${escapeMarkdownInline(name)}`)
    if (converted.table) blocks.push(converted.table)
    if (converted.formulas.length > 0) {
      blocks.push(
        `### Formulas\n\n${converted.formulas.map((formula) =>
          `- ${markdownInlineCode(formula)}`).join('\n')}`
      )
    }
    warnings.push(...converted.warnings)
  })

  return {
    markdown: finalizeMarkdown(blocks),
    warnings,
    sheetCount: sheets.length
  }
}

function readSharedStrings(archive: OfficeArchive, partName: string): string[] {
  const document = readXml(archive, partName)
  return descendantsNamed(document, 'si').map((item) =>
    descendantsNamed(item, 't').map((text) => text.textContent ?? '').join(''))
}

function worksheetMarkdown(
  archive: OfficeArchive,
  partName: string,
  sharedStrings: readonly string[]
): { table: string; formulas: string[]; warnings: SourceIngestionWarning[] } {
  const document = readXml(archive, partName)
  const relationships = readRelationships(archive, partName)
  const hyperlinks = new Map<string, string>()
  for (const hyperlink of descendantsNamed(document, 'hyperlink')) {
    const reference = attribute(hyperlink, 'ref')
    const relationshipId = attribute(hyperlink, 'id')
    const relationship = relationshipId ? relationships.get(relationshipId) : null
    const href = safeOfficeLinkTarget(relationship?.target ?? null)
    if (reference && href && !reference.includes(':')) hyperlinks.set(reference, href)
  }
  const rows = descendantsNamed(document, 'row').slice(0, MAX_TABLE_ROWS)
  const sparseRows = new Map<number, Map<number, MarkdownTableCell>>()
  const formulas: string[] = []
  let maxColumn = -1
  const warnings: SourceIngestionWarning[] = []
  const drawingCount = [...relationships.values()].filter((relationship) =>
    ['drawing', 'vmlDrawing'].includes(relationshipKind(relationship.type))).length
  if (drawingCount > 0) {
    warnings.push({
      code: 'xlsx-drawing-omitted',
      message: `${drawingCount} worksheet drawing or chart part(s) were not copied into Markdown.`,
      part: partName,
      count: drawingCount
    })
  }
  const commentCount = [...relationships.values()].filter((relationship) =>
    ['comments', 'threadedComment'].includes(relationshipKind(relationship.type))).length
  if (commentCount > 0) {
    warnings.push({
      code: 'xlsx-comments-omitted',
      message: `${commentCount} worksheet comment part(s) were not copied into Markdown.`,
      part: partName,
      count: commentCount
    })
  }

  for (const row of rows) {
    const fallbackRow = sparseRows.size
    for (const cell of childrenNamed(row, 'c')) {
      const reference = attribute(cell, 'r')
      const position = reference ? cellPosition(reference) : null
      const rowIndex = position?.row ?? fallbackRow
      const columnIndex = position?.column ?? (sparseRows.get(rowIndex)?.size ?? 0)
      if (columnIndex >= MAX_TABLE_COLUMNS) continue
      const plainValue = cellValue(cell, sharedStrings)
      const href = reference ? hyperlinks.get(reference) : null
      const value: MarkdownTableCell = href ? { text: plainValue, href } : plainValue
      if (!sparseRows.has(rowIndex)) sparseRows.set(rowIndex, new Map())
      sparseRows.get(rowIndex)?.set(columnIndex, value)
      maxColumn = Math.max(maxColumn, columnIndex)
      const formula = firstChildNamed(cell, 'f')?.textContent
      if (formula && reference) formulas.push(`${reference} = ${normalizeInlineText(formula)}`)
    }
  }
  if (descendantsNamed(document, 'row').length > MAX_TABLE_ROWS) {
    warnings.push({
      code: 'xlsx-rows-truncated',
      message: `Worksheet data after ${MAX_TABLE_ROWS} rows was omitted.`,
      part: partName,
      limit: MAX_TABLE_ROWS
    })
  }
  if (descendantsNamed(document, 'c').some((cell) => {
    const reference = attribute(cell, 'r')
    return reference !== null && (cellPosition(reference)?.column ?? 0) >= MAX_TABLE_COLUMNS
  })) {
    warnings.push({
      code: 'xlsx-columns-truncated',
      message: `Worksheet data after ${MAX_TABLE_COLUMNS} columns was omitted.`,
      part: partName,
      limit: MAX_TABLE_COLUMNS
    })
  }

  const tableRows = [...sparseRows.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, cells]) => Array.from({ length: maxColumn + 1 }, (_, index) => cells.get(index) ?? ''))
  return { table: markdownTable(tableRows), formulas, warnings }
}

function cellValue(cell: XmlElement, sharedStrings: readonly string[]): string {
  const type = attribute(cell, 't')
  if (type === 'inlineStr') {
    return descendantsNamed(cell, 't').map((text) => text.textContent ?? '').join('')
  }
  const raw = firstChildNamed(cell, 'v')?.textContent ?? ''
  if (type === 's') {
    const index = Number(raw)
    return Number.isSafeInteger(index) && index >= 0 ? sharedStrings[index] ?? '' : ''
  }
  if (type === 'b') return raw === '1' ? 'true' : 'false'
  return raw
}

function cellPosition(reference: string): { row: number; column: number } | null {
  let cursor = 0
  let column = 0
  while (cursor < reference.length) {
    const code = reference.charCodeAt(cursor)
    if (code < 65 || code > 90) break
    column = column * 26 + code - 64
    cursor += 1
  }
  if (cursor === 0 || cursor === reference.length) return null
  const row = Number(reference.slice(cursor))
  if (!Number.isSafeInteger(row) || row < 1) return null
  return { row: row - 1, column: column - 1 }
}
