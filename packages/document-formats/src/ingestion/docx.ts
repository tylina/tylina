import { OfficeArchive } from './archive'
import {
  attribute,
  childrenNamed,
  descendantsNamed,
  elementChildren,
  firstChildNamed,
  firstDescendantNamed,
  readRelationships,
  readXml,
  relationshipKind,
  safeOfficeLinkTarget,
  type PackageRelationship,
  type XmlElement
} from './xml'
import {
  escapeMarkdownInline,
  finalizeMarkdown,
  markdownTable,
  normalizeInlineText
} from './markdown'
import type { SourceIngestionWarning } from './index'

const DOCUMENT_PART = 'word/document.xml'

export interface DocxIngestion {
  markdown: string
  warnings: SourceIngestionWarning[]
}

export function ingestDocx(archive: OfficeArchive): DocxIngestion {
  const document = readXml(archive, DOCUMENT_PART)
  const body = firstDescendantNamed(document, 'body')
  if (!body) throw new Error('The DOCX document has no WordprocessingML body')
  const relationships = readRelationships(archive, DOCUMENT_PART)
  const outlineByStyle = readStyleOutlines(archive)
  const blocks: string[] = []

  for (const child of elementChildren(body)) {
    if (child.localName === 'p') {
      const paragraph = wordParagraph(child, relationships, outlineByStyle)
      if (paragraph) blocks.push(paragraph)
    } else if (child.localName === 'tbl') {
      const table = wordTable(child)
      if (table) blocks.push(table)
    }
  }

  const drawings = descendantsNamed(body, 'drawing').length +
    descendantsNamed(body, 'pict').length
  const warnings: SourceIngestionWarning[] = []
  if (drawings > 0) {
    warnings.push({
      code: 'docx-media-omitted',
      message: `${drawings} Word drawing or image object(s) were not copied into Markdown.`,
      part: DOCUMENT_PART,
      count: drawings
    })
  }
  const embeddedObjects = descendantsNamed(body, 'object').length
  if (embeddedObjects > 0) {
    warnings.push({
      code: 'docx-embedded-object-omitted',
      message: `${embeddedObjects} embedded Word object(s) were not executed or copied.`,
      part: DOCUMENT_PART,
      count: embeddedObjects
    })
  }
  const mathObjects = countMathObjects(body)
  if (mathObjects > 0) {
    warnings.push({
      code: 'docx-math-omitted',
      message: `${mathObjects} Word equation object(s) could not be represented losslessly in Markdown.`,
      part: DOCUMENT_PART,
      count: mathObjects
    })
  }
  const relatedContent = [...relationships.values()]
    .map((relationship) => relationshipKind(relationship.type))
    .filter((kind) => ['comments', 'endnotes', 'footer', 'footnotes', 'header'].includes(kind))
  if (relatedContent.length > 0) {
    warnings.push({
      code: 'docx-related-content-omitted',
      message: `${relatedContent.length} Word header, footer, note, or comment part(s) were outside the imported body.`,
      part: DOCUMENT_PART,
      count: relatedContent.length
    })
  }
  return { markdown: finalizeMarkdown(blocks), warnings }
}

function countMathObjects(container: XmlElement): number {
  const expressions = descendantsNamed(container, 'oMath').length
  const emptyParagraphs = descendantsNamed(container, 'oMathPara')
    .filter((paragraph) => descendantsNamed(paragraph, 'oMath').length === 0)
    .length
  return expressions + emptyParagraphs
}

function wordParagraph(
  paragraph: XmlElement,
  relationships: ReadonlyMap<string, PackageRelationship>,
  outlineByStyle: ReadonlyMap<string, number>
): string {
  const text = elementChildren(paragraph)
    .filter((child) => child.localName !== 'pPr')
    .map((child) => wordInline(child, relationships))
    .join('')
    .trim()
  if (!text) return ''
  const properties = firstChildNamed(paragraph, 'pPr')
  const outline = paragraphOutline(properties, outlineByStyle)
  if (outline !== null) return `${'#'.repeat(Math.min(6, outline + 1))} ${text}`
  if (properties && firstChildNamed(properties, 'numPr')) return `- ${text}`
  return text
}

function wordInline(
  node: XmlElement,
  relationships: ReadonlyMap<string, PackageRelationship>
): string {
  if (node.localName === 'hyperlink') {
    const label = elementChildren(node).map((child) => wordInline(child, relationships)).join('')
    const relationshipId = attribute(node, 'id')
    const anchor = attribute(node, 'anchor')
    const target = relationshipId ? relationships.get(relationshipId)?.target : null
    const href = safeOfficeLinkTarget(target ?? (anchor ? `#${anchor}` : null), true)
    return href && label ? `[${label}](${href})` : label
  }
  if (node.localName !== 'r' && node.localName !== 'smartTag' && node.localName !== 'sdt') {
    return elementChildren(node).map((child) => wordInline(child, relationships)).join('')
  }
  if (node.localName !== 'r') {
    return elementChildren(node).map((child) => wordInline(child, relationships)).join('')
  }
  let value = ''
  for (const child of elementChildren(node)) {
    if (child.localName === 't') {
      value += escapeMarkdownInline(child.textContent ?? '')
    } else if (child.localName === 'tab') {
      value += ' '
    } else if (child.localName === 'br' || child.localName === 'cr') {
      value += '  \n'
    }
  }
  if (!value) return ''
  const properties = firstChildNamed(node, 'rPr')
  if (properties && firstChildNamed(properties, 'i')) value = `*${value}*`
  if (properties && firstChildNamed(properties, 'b')) value = `**${value}**`
  return value
}

function wordTable(table: XmlElement): string {
  const rows = childrenNamed(table, 'tr').map((row) =>
    childrenNamed(row, 'tc').map((cell) =>
      childrenNamed(cell, 'p')
        .map((paragraph) => normalizeInlineText(visibleWordText(paragraph)))
        .filter(Boolean)
        .join(' / ')))
  return markdownTable(rows)
}

function visibleWordText(node: XmlElement): string {
  const localName = node.localName ?? ''
  if (['drawing', 'object', 'oMath', 'oMathPara', 'pict'].includes(localName)) return ''
  if (localName === 't') return node.textContent ?? ''
  return elementChildren(node).map(visibleWordText).join('')
}

function paragraphOutline(
  properties: XmlElement | null,
  outlineByStyle: ReadonlyMap<string, number>
): number | null {
  if (!properties) return null
  const direct = firstChildNamed(properties, 'outlineLvl')
  const directValue = direct ? boundedOutline(attribute(direct, 'val')) : null
  if (directValue !== null) return directValue
  const style = firstChildNamed(properties, 'pStyle')
  const styleId = style ? attribute(style, 'val') : null
  return styleId ? outlineByStyle.get(styleId) ?? null : null
}

function readStyleOutlines(archive: OfficeArchive): Map<string, number> {
  if (!archive.has('word/styles.xml')) return new Map()
  const document = readXml(archive, 'word/styles.xml')
  const styles = new Map<string, { outline: number | null; basedOn: string | null }>()
  for (const style of descendantsNamed(document, 'style')) {
    if (attribute(style, 'type') !== 'paragraph') continue
    const id = attribute(style, 'styleId')
    if (!id) continue
    const properties = firstChildNamed(style, 'pPr')
    const outlineElement = properties ? firstChildNamed(properties, 'outlineLvl') : null
    const basedOn = firstChildNamed(style, 'basedOn')
    styles.set(id, {
      outline: outlineElement ? boundedOutline(attribute(outlineElement, 'val')) : null,
      basedOn: basedOn ? attribute(basedOn, 'val') : null
    })
  }
  const resolved = new Map<string, number>()
  const resolve = (id: string, seen: Set<string>): number | null => {
    if (resolved.has(id)) return resolved.get(id) ?? null
    if (seen.has(id) || seen.size > 32) return null
    seen.add(id)
    const style = styles.get(id)
    const value = style?.outline ?? (style?.basedOn ? resolve(style.basedOn, seen) : null)
    if (value !== null && value !== undefined) resolved.set(id, value)
    return value ?? null
  }
  for (const id of styles.keys()) resolve(id, new Set())
  return resolved
}

function boundedOutline(value: string | null): number | null {
  if (value === null) return null
  const level = Number(value)
  return Number.isInteger(level) && level >= 0 && level <= 8 ? level : null
}
